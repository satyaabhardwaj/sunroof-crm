"""The sales managers' own pipeline sheet, both ways (owner, 9 Dec 2026: "pull all the data from here and push all the
data here"; asked whether the sheet or the CRM decides: "Yes, sheet wins").

The sheet (sales_sheet.json → gripSync.sheetId) has one tab per sales manager, named by first name ("Faize"), with a row
per opportunity from firstRow: client (often with Zoho's Opportunity Number: "Hemant Jain 4298" = SUN-4298), order value,
the week of its 12 Week Year, Probability (Received / 100% Confirmed / Maybe / Dead), 12 Week Year, FY and month.

Pull (every GRIP_SYNC_MINUTES, or POST /api/sales/grip-sync/pull, or `python -m backend.grip_sync pull`): the sheet is read
(its export link, read only), each row matched to a Zoho Deal: by the Opportunity Number in the name, else by the client
name among that sales manager's deals, else by a name only one deal has. The sheet wins: the matched lead's Pipeline
disposition, value and week of closure become the sheet's (Received = Closed, 100% Confirmed = Confirmed, Maybe, Dead =
Lost). Several rows for one deal (a second order, a scope increase): the most advanced Probability decides, its rows'
values are added, the latest week is kept. A row with no Probability changes nothing. Every change is kept in Recent
changes as "Google Sheet". Nothing goes to Zoho from a pull (Closed still asks for the closure form before any writeback).
A row that matches no Zoho deal becomes a CRM-only lead (owner, 9 Dec 2026: "leave zoho out first, migrate all of the latest
grip sheet data into our CRM"; gripSync.sheetLeads): `crm-g<hash of tab and client>`, on its sales manager's tab, never
queued for Zoho, and removed by the pull that first matches its row to a Zoho deal (unless the CRM has work on it).

Push (POST /api/sales/grip-sync/push, `python -m backend.grip_sync push`): what people changed in the CRM since the last
pull, on leads that have a row, is written back to that row (Probability, value, week, 12 Week Year, month). Leads marked
in the CRM with no row yet are added at the end of their sales manager's tab. Shown as a preview only, until both
GRIP_PUSH=live and GRIP_SHEET_CREDENTIALS (a Google service account's JSON key file, given edit access to the sheet) are
set; nothing is ever written to Google otherwise.
"""
import base64
import hashlib
import io
import json
import os
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone

from fastapi import HTTPException, Request
from sqlalchemy import text

from . import sales_changes as changes

BY = changes.SHEET
M = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
# Words that say what kind of row it is, not who the client is ("… scope increase", "second order", "Ar Akanksha").
NOISE = {'mr', 'mrs', 'ms', 'dr', 'ar', 'ar.', 'scope', 'increase', 'second', 'third', 'order', 'new', 'pvt', 'ltd', 'llp',
         'private', 'limited', 'the', 'and'}
_lock = threading.Lock()


# ---------------------------------------------------------------------------------------------------------------- reading

def fetch(sheet_id):
    """The whole sheet as an .xlsx, through its export link (the sheet is shared by link; read only)."""
    url = 'https://docs.google.com/spreadsheets/d/%s/export?format=xlsx' % urllib.parse.quote(sheet_id, safe='')
    with urllib.request.urlopen(url, timeout=120) as r:  # noqa: S310 — a fixed https address
        return r.read()


def col_n(c):
    n = 0
    for ch in c:
        n = n * 26 + ord(ch) - 64
    return n


def n_col(n):
    s = ''
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def read_book(data):
    """{tab: {'A15': value}} from an .xlsx: values as Google last worked them out (numbers as float, text as str)."""
    z = zipfile.ZipFile(io.BytesIO(data))
    names = z.namelist()
    shared = []
    if 'xl/sharedStrings.xml' in names:
        shared = [''.join(t.text or '' for t in si.iter(M + 't')) for si in ET.fromstring(z.read('xl/sharedStrings.xml')).iter(M + 'si')]
    rels = {r.get('Id'): r.get('Target') for r in ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
    book = {}
    for sheet in ET.fromstring(z.read('xl/workbook.xml')).iter(M + 'sheet'):
        target = rels[sheet.get(REL + 'id')].lstrip('/')
        target = target if target.startswith('xl/') else 'xl/' + target
        cells = {}
        for c in ET.fromstring(z.read(target)).iter(M + 'c'):
            kind, v = c.get('t'), c.find(M + 'v')
            if kind == 'inlineStr':
                val = ''.join(t.text or '' for t in c.iter(M + 't'))
            elif v is None or v.text is None:
                continue
            elif kind == 's':
                val = shared[int(v.text)]
            elif kind in ('str', 'e', 'b'):
                val = v.text
            else:
                try:
                    val = float(v.text)
                except ValueError:
                    val = v.text
            cells[c.get('r')] = val
        book[sheet.get('name')] = cells
    return book


def clean(v):
    return re.sub(r'\s+', ' ', str(v)).strip() if v is not None else ''


def fy_label(fy):
    """'FY 26-27' → 'FY26/27'."""
    m = re.search(r'(\d\d)\s*[-/]\s*(\d\d)', fy or '')
    return 'FY%s/%s' % m.groups() if m else None


def week_of(cfg_start, fy, quarter, week, month):
    """The CRM's week of closure ('FY26/27 Q3 Week 11 (December)') from the sheet's FY, 12 Week Year, week and month: the
    sheet counts 4 weeks a month and 12 a quarter from April, as the CRM does. A week that does not fall in the row's month
    (or no week) takes the month's first week; no month and no week = no week."""
    f = fy_label(fy)
    q = re.search(r'(\d)\s*$', quarter or '')  # the 12 Week Year's own number: '12 Week Year 3' = Q3
    if not f or not q:
        return None
    q = int(q.group(1))
    if not 1 <= q <= 4:
        return None
    month = clean(month).capitalize()
    try:
        n = int(float(week))
    except (TypeError, ValueError):
        n = None
    def name(n):
        return MONTHS[(cfg_start - 1 + (q - 1) * 3 + (n - 1) // 4) % 12]
    if n is not None and 1 <= n <= 12 and (not month or name(n) == month):
        return '%s Q%d Week %d (%s)' % (f, q, n, name(n))
    if month in MONTHS:
        k = (MONTHS.index(month) - (cfg_start - 1)) % 12
        if k // 3 == q - 1:
            n = (k % 3) * 4 + 1
            return '%s Q%d Week %d (%s)' % (f, q, n, month)
    return None


def sheet_rows(book, cfg, fy_start):
    """Every opportunity row of every sales manager's tab: {tab, row, name, value, probability, week, number}."""
    col, out = cfg['columns'], []
    for tab, cells in book.items():
        if tab in cfg['skipTabs']:
            continue
        last = max((int(re.sub(r'^[A-Z]+', '', k)) for k in cells), default=0)
        for r in range(cfg['firstRow'], last + 1):
            name = clean(cells.get('%s%d' % (col['name'], r)))
            if not name:
                continue
            value = cells.get('%s%d' % (col['value'], r))
            num = re.search(r'(?<!\d)(\d{4})(?!\d)', name)
            out.append({
                'tab': tab, 'row': r, 'name': name,
                'value': value if isinstance(value, float) and 0 <= value < 1e11 else None,
                'probability': clean(cells.get('%s%d' % (col['probability'], r))) or None,
                'week': week_of(fy_start, clean(cells.get('%s%d' % (col['fy'], r))), clean(cells.get('%s%d' % (col['quarter'], r))),
                                cells.get('%s%d' % (col['week'], r)), cells.get('%s%d' % (col['month'], r))),
                'number': cfg['opportunityPattern'].format(n=num.group(1)) if num else None,
            })
    return out


def sheet_opening(book, cfg):
    """The sheet's own opening row ("Opening Confirmed Bucket as of 1st Dec 2026"): ('2026-12', {tab: value}), salespeople
    named by first name in the nearest row above that names sheet tabs; None when the sheet has no such row."""
    o = cfg.get('opening')
    cells = book.get(o['tab']) if o else None
    if not cells:
        return None
    pat = re.compile(o['pattern'], re.I)
    for ref, v in cells.items():
        m = pat.search(v) if isinstance(v, str) else None
        if not m or m.group(1)[:3].capitalize() not in [x[:3] for x in MONTHS]:
            continue
        col, r = re.match(r'([A-Z]+)(\d+)', ref).groups()
        r, c0 = int(r), col_n(col)
        month = '%s-%02d' % (m.group(2), [x[:3] for x in MONTHS].index(m.group(1)[:3].capitalize()) + 1)
        for up in range(r - 1, max(0, r - 8), -1):
            names = {c: clean(cells.get('%s%d' % (n_col(c), up))) for c in range(c0 + 1, c0 + 60)}
            names = {c: n for c, n in names.items() if n in book}
            if len(names) >= 2:
                return month, {n: float(cells.get('%s%d' % (n_col(c), r)) or 0) for c, n in names.items()
                               if isinstance(cells.get('%s%d' % (n_col(c), r)) or 0, (int, float))}
    return None


def save_opening(db, found, cfg, owners):
    """The sheet's opening as that month's opening for each salesperson (the sheet wins over the CRM's own capture)."""
    if not found:
        return 0
    month, values = found
    n = 0
    for tab, value in values.items():
        owner = owner_of_tab(tab, cfg, owners)
        if not owner:
            continue
        db.execute(text("""insert into sales_openings (sm_id, month, value, leads, deals, late) values (:s, :m, :v, 0, '[]'::jsonb, false)
                           on conflict (sm_id, month) do update set value = excluded.value, captured_at = now()
                           where sales_openings.value is distinct from excluded.value"""), {'s': owner, 'm': month, 'v': value})
        n += 1
    return n


# --------------------------------------------------------------------------------------------------------------- matching

def key(name):
    """A client name for matching: lower case, letters only, the row-kind words and numbers dropped."""
    words = [w for w in re.findall(r'[a-z]+', (name or '').lower()) if w not in NOISE]
    return ' '.join(words)


def deal_index(db):
    """Every Deal in the mirror (but the sheet's own leads): by Opportunity Number, by owner and client name, by client name
    alone, the owners' names, and per owner each deal's words (its name, contact and account) for the loose match."""
    by_number, by_owner, by_name, owners, words = {}, {}, {}, {}, {}
    for r in db.execute(text("""select id, data->>'Deal_Name' as name, data->>'Opportunity_Number' as num,
                                       data->'Owner'->>'id' as owner, data->'Owner'->>'name' as owner_name,
                                       data->'Contact_Name'->>'name' as contact, data->'Account_Name'->>'name' as account
                                from zoho_records where module = 'Deals' and not (data ? 'Grip_Tab')
                                  and id not in (select ref from crm_bin where kind = 'lead' and restored_at is null)""")):
        if r.num:
            by_number[r.num.strip().upper()] = r.id
        k = key(r.name)
        if k:
            by_owner.setdefault((r.owner, k), set()).add(r.id)
            by_name.setdefault(k, set()).add(r.id)
        if r.owner and r.owner_name:
            owners[r.owner] = r.owner_name
        words.setdefault(r.owner, []).append((r.id, [set(key(n).split()) for n in (r.name, r.contact, r.account)]))
    return by_number, by_owner, by_name, owners, words


def loose(name, deals):
    """The one deal of a sales manager's whose name, contact or account holds every word of the row's client, tried on the
    whole name, then without its brackets, then the bracketed part, then each name of "A / B" (owner, 9 Dec 2026: "match
    everything with Zoho"). "Onkar" finds "Onkar Chaudhari", "Binoy Shah(Phi Design)" "Phi Design - Binoy Shah". Two or
    more such deals: no match. Only that sales manager's own deals (another's gave wrong answers)."""
    base = re.sub(r'\(.*?\)', ' ', name)
    for v in [name, base] + re.findall(r'\((.*?)\)', name) + re.split(r'[/,&+]|\band\b', base):
        w = set(key(v).split())
        if not w:
            continue
        for field in range(3):
            hits = {i for i, names in deals if w <= names[field]}
            if len(hits) == 1:
                return next(iter(hits))
    return None


def owner_of_tab(tab, cfg, owners):
    """The Zoho owner a tab stands for: the configured full name, else the one owner whose first name is the tab's."""
    full = (cfg['tabs'].get(tab) or '').lower()
    hits = [oid for oid, name in owners.items() if (name.lower() == full if full else name.lower().split()[0] == tab.lower())]
    return hits[0] if len(hits) == 1 else None


def match(rows, index, cfg):
    """Each row's deal and how it was found: number, name (that sales manager's deals), only-one (any deal) or loose (that
    sales manager's deals, every word of the client found in one deal's name, contact or account)."""
    by_number, by_owner, by_name, owners = index[:4]
    words = index[4] if len(index) > 4 else {}
    tabs = {}
    for row in rows:
        if row['tab'] not in tabs:
            tabs[row['tab']] = owner_of_tab(row['tab'], cfg, owners)
        owner, k = tabs[row['tab']], key(row['name'])
        deal, how = None, None
        if row['number'] and row['number'].upper() in by_number:
            deal, how = by_number[row['number'].upper()], 'number'
        elif k and len(by_owner.get((owner, k), ())) == 1:
            deal, how = next(iter(by_owner[(owner, k)])), 'name'
        elif k and len(by_name.get(k, ())) == 1:
            deal, how = next(iter(by_name[k])), 'only-one'
        elif owner and (hit := loose(row['name'], words.get(owner, ()))):
            deal, how = hit, 'loose'
        row.update(deal=deal, matched=how)
    return rows


def sheet_lead_id(tab, name):
    """A CRM-only lead's id: the same client on the same tab is the same lead on every pull."""
    k = key(name) or ' '.join(name.lower().split())
    return 'crm-g' + hashlib.sha1(('%s|%s' % (tab, k)).encode()).hexdigest()[:11]


def give_sheet_leads(db, rows, cfg):
    """Rows no Zoho deal matched get their CRM-only lead (one per client per tab); a lead in the bin stays there."""
    binned = {r[0] for r in db.execute(text("select ref from crm_bin where kind = 'lead' and restored_at is null"))}
    for row in rows:
        if not row['deal']:
            lead = sheet_lead_id(row['tab'], row['name'])
            if lead not in binned:
                row.update(deal=lead, matched='sheet')
    return rows


# Work the CRM may hold on a lead: a sheet lead with any of it is kept even when its row no longer needs it.
KEEP_IF = ('sales_closures', 'sales_deal_forms', 'sales_deal_files', 'sales_events')


def save_sheet_leads(db, rows, want, cfg, owners, tabs):
    """Write the CRM-only leads into the mirror (as Deals with a crm- id, which no Zoho pull touches); drop the ones no row
    needs any more. Their stage starts at New (Zoho has nothing yet) and is never changed by a pull: the sales manager moves
    it in the CRM (the closure form for Closed), which is what goes to Zoho. Returns (made or changed, removed)."""
    sl = cfg['sheetLeads']
    leads = {}
    for row in rows:
        if row['matched'] == 'sheet':
            leads.setdefault(row['deal'], row)
    made = 0
    for lead, row in leads.items():
        owner = owner_of_tab(row['tab'], cfg, owners)
        w = want.get(lead) or {}
        data = {'id': lead, 'Deal_Name': row['name'], 'Owner': {'id': owner or 'sheet-' + row['tab'], 'name': owners.get(owner) or row['tab']},
                'Stage': sl['stage'], 'Amount': w.get('value'),
                'Source_CRM': sl['source'], 'Grip_Tab': row['tab'], 'Grip_Rows': ['%s!%d' % r for r in w.get('rows') or [(row['tab'], row['row'])]]}
        made += db.execute(text("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                                   values ('Deals', :i, now(), now(), :o, :t, cast(:d as jsonb), now())
                                   on conflict (module, id) do update set data = zoho_records.data || (excluded.data - 'Stage'),
                                   title = excluded.title, owner_name = excluded.owner_name, modified_time = now()
                                   where zoho_records.data->>'Source_CRM' = :s and (zoho_records.data->>'Deal_Name', zoho_records.data->'Owner',
                                         zoho_records.data->'Amount', zoho_records.data->'Grip_Rows')
                                         is distinct from (excluded.data->>'Deal_Name', excluded.data->'Owner',
                                         excluded.data->'Amount', excluded.data->'Grip_Rows')"""),
                           {'i': lead, 'o': data['Owner']['name'], 't': row['name'], 'd': json.dumps(data), 's': sl['source']}).rowcount
    # Only on the tabs this sheet has: a tab that is gone (or a different sheet) leaves its leads alone.
    stale = [r[0] for r in db.execute(text("""select id from zoho_records where module = 'Deals' and data->>'Source_CRM' = :s
                                              and data->>'Grip_Tab' = any(:tabs) and not (id = any(:ids))"""),
                                      {'s': sl['source'], 'tabs': tabs, 'ids': list(leads)})]
    for t in KEEP_IF:
        if stale:
            busy = {r[0] for r in db.execute(text('select deal_id from %s where deal_id = any(:ids)' % t), {'ids': stale})}
            stale = [x for x in stale if x not in busy]
    if stale:
        db.execute(text('delete from sales_marks where deal_id = any(:ids)'), {'ids': stale})
        db.execute(text("delete from zoho_records where module = 'Deals' and id = any(:ids)"), {'ids': stale})
    return made, len(stale)


def plan(rows, cfg, weeks):
    """What the sheet says per deal: {deal: {disposition, value, week, rows}} (the most advanced Probability decides)."""
    rank = {d: i for i, d in enumerate(cfg['rank'])}
    order = {w: i for i, w in enumerate(weeks)}
    by_deal = {}
    for row in rows:
        d = cfg['probability'].get(row['probability'] or '')
        if row['deal'] and d:
            by_deal.setdefault(row['deal'], []).append(dict(row, disposition=d))
    out = {}
    for deal, rs in by_deal.items():
        best = min(rank.get(r['disposition'], 99) for r in rs)
        top = [r for r in rs if rank.get(r['disposition'], 99) == best]
        values = [r['value'] for r in top if r['value'] is not None]
        ws = [r['week'] for r in top if r['week'] in order]
        out[deal] = {'disposition': top[0]['disposition'], 'value': sum(values) if values else None,
                     'week': max(ws, key=order.get) if ws else None, 'rows': [(r['tab'], r['row']) for r in rs]}
    return out


# ------------------------------------------------------------------------------------------------------------------- pull

def pull(engine, cfg, fy_start, weeks, zoho_fields, first, fy_week, data=None):
    """Read the sheet and let it set the matched leads' Pipeline disposition, value and week. Returns the report."""
    if not _lock.acquire(blocking=False):
        return {'busy': True}
    try:
        book = read_book(data if data is not None else fetch(cfg['sheetId']))
        rows = sheet_rows(book, cfg, fy_start)
        with engine.begin() as db:
            if db.execute(text('select pg_try_advisory_xact_lock(7342019)')).scalar() is False:
                return {'busy': True}
            index = deal_index(db)
            match(rows, index, cfg)
            give_sheet_leads(db, rows, cfg)
            openings = save_opening(db, sheet_opening(book, cfg), cfg, index[3])
            want = plan(rows, cfg, weeks)
            made, removed = save_sheet_leads(db, rows, want, cfg, index[3], [t for t in book if t not in cfg['skipTabs']])
            changed = 0
            marks = {r.deal_id: r for r in db.execute(text('select deal_id, pipeline_disposition, value, closure_week from sales_marks where deal_id = any(:ids)'),
                                                        {'ids': list(want)})}
            deals = {r.id: r.data for r in db.execute(text("select id, data from zoho_records where module = 'Deals' and id = any(:ids)"),
                                                         {'ids': list(want)})}
            for deal_id, w in want.items():
                data, old = deals.get(deal_id) or {}, marks.get(deal_id)
                zoho_value, closed_on = first(data, zoho_fields['Value']), first(data, zoho_fields['Closure_Date'])
                zoho_week = fy_week(str(closed_on)[:10]) if closed_on else None
                shown_value = float(old.value) if old and old.value is not None else zoho_value
                shown_week = old.closure_week if old and old.closure_week else zoho_week
                value = w['value'] if w['value'] is not None else shown_value
                week = w['week'] or shown_week
                if (old.pipeline_disposition if old else None) == w['disposition'] and value == shown_value and week == shown_week:
                    continue
                changes.log(db, BY, 'Pipeline disposition', w['disposition'], old.pipeline_disposition if old else None, deal_id)
                changes.log(db, BY, 'Value', value, shown_value, deal_id)
                changes.log(db, BY, 'Week of closure', week, shown_week, deal_id)
                # Kept only where they differ from Zoho's own, as the sales pages keep them.
                keep_value = None if value is None or (zoho_value is not None and abs(float(zoho_value) - value) < 0.005) else value
                keep_week = None if week == zoho_week else week
                db.execute(text("""insert into sales_marks (deal_id, pipeline_disposition, value, closure_week, updated_by)
                                   values (:i, :d, :v, :w, :u)
                                   on conflict (deal_id) do update set pipeline_disposition = excluded.pipeline_disposition,
                                   value = excluded.value, closure_week = excluded.closure_week,
                                   updated_by = excluded.updated_by, updated_at = now()"""),
                           {'i': deal_id, 'd': w['disposition'], 'v': keep_value, 'w': keep_week, 'u': BY})
                changed += 1
            db.execute(text('delete from grip_sheet_rows'))
            for r in rows:
                db.execute(text("""insert into grip_sheet_rows (tab, row, name, probability, value, week, deal_id, matched)
                                   values (:tab, :row, :name, :probability, :value, :week, :deal, :matched)"""),
                           {k: r[k] for k in ('tab', 'row', 'name', 'probability', 'value', 'week', 'deal', 'matched')})
            report = {'rows': len(rows), 'matched': sum(1 for r in rows if r['matched'] in ('number', 'name', 'only-one', 'loose')),
                      'loose': sum(1 for r in rows if r['matched'] == 'loose'),
                      'sheetLeads': len({r['deal'] for r in rows if r['matched'] == 'sheet'}), 'sheetLeadsSaved': made, 'sheetLeadsRemoved': removed,
                      'byNumber': sum(1 for r in rows if r['matched'] == 'number'), 'byName': sum(1 for r in rows if r['matched'] in ('name', 'only-one')),
                      'leads': len(want), 'changed': changed, 'openings': openings, 'at': datetime.now(timezone.utc).isoformat()}
            db.execute(text("""insert into grip_sheet_sync (id, pulled_at, report) values (1, now(), cast(:r as jsonb))
                               on conflict (id) do update set pulled_at = now(), report = excluded.report"""), {'r': json.dumps(report)})
        return report
    finally:
        _lock.release()


# ------------------------------------------------------------------------------------------------------------------- push

def push_plan(db, cfg):
    """The cells the CRM would write back: rows of leads people changed in the CRM since the last pull, and new rows for
    leads marked in the CRM that have no row. [{tab, row (None = add), cells: {column: value}, dealId}]"""
    col, back = cfg['columns'], cfg['pushAs']
    since = db.execute(text('select pulled_at from grip_sheet_sync where id = 1')).scalar()
    if since is None:
        return []  # nothing to compare with before the first pull
    touched = {r.deal_id for r in db.execute(text("""select distinct deal_id from sales_changes where at > :t and by <> :b
                                                    and by <> :z and deal_id is not null"""), {'t': since, 'b': BY, 'z': changes.PULL})}
    if not touched:
        return []
    rows = {}
    for r in db.execute(text('select tab, row, deal_id from grip_sheet_rows where deal_id = any(:ids) order by tab, row'), {'ids': list(touched)}):
        rows.setdefault(r.deal_id, []).append((r.tab, r.row))
    first_names = {v: k for k, v in cfg['tabs'].items()}
    sheet_tabs = {r.tab for r in db.execute(text('select distinct tab from grip_sheet_rows'))}
    out = []
    for m in db.execute(text("""select s.deal_id, s.pipeline_disposition, s.value, s.closure_week, d.data->>'Deal_Name' as name,
                                       d.data->>'Opportunity_Number' as num, d.data->'Owner'->>'name' as owner
                                from sales_marks s join zoho_records d on d.module = 'Deals' and d.id = s.deal_id
                                where s.deal_id = any(:ids)"""), {'ids': list(touched)}):
        prob = back.get(m.pipeline_disposition or '')
        if not prob:
            continue
        cells = {col['probability']: prob}
        if m.value is not None:
            cells[col['value']] = float(m.value)
        w = re.match(r'FY(\d\d)/(\d\d) Q(\d) Week (\d+) \((\w+)\)', m.closure_week or '')
        if w:
            cells.update({col['fy']: 'FY %s-%s' % (w.group(1), w.group(2)), col['quarter']: '12 Week Year %s' % w.group(3),
                          col['week']: int(w.group(4)), col['month']: w.group(5)})
        if m.deal_id in rows:
            for tab, row in rows[m.deal_id]:
                out.append({'tab': tab, 'row': row, 'cells': cells, 'dealId': m.deal_id})
        else:
            owner = m.owner or ''
            tab = first_names.get(owner) or (owner.split()[0] if owner else None)
            if tab and tab in sheet_tabs:
                num = (m.num or '').split('-')[-1]
                cells[col['name']] = ('%s %s' % (m.name or '', num)).strip()
                out.append({'tab': tab, 'row': None, 'cells': cells, 'dealId': m.deal_id})
    return out


def _token(key_file):
    """An access token for the Sheets API from a service account's JSON key (JWT signed RS256)."""
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    info = json.loads(open(key_file, encoding='utf-8').read())
    now = int(time.time())
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=')  # noqa: E731
    head = b64(json.dumps({'alg': 'RS256', 'typ': 'JWT'}).encode())
    claim = b64(json.dumps({'iss': info['client_email'], 'scope': 'https://www.googleapis.com/auth/spreadsheets',
                            'aud': info['token_uri'], 'iat': now, 'exp': now + 3000}).encode())
    k = serialization.load_pem_private_key(info['private_key'].encode(), password=None)
    sig = b64(k.sign(head + b'.' + claim, padding.PKCS1v15(), hashes.SHA256()))
    body = urllib.parse.urlencode({'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion': (head + b'.' + claim + b'.' + sig).decode()}).encode()
    with urllib.request.urlopen(urllib.request.Request(info['token_uri'], data=body), timeout=60) as r:  # noqa: S310
        return json.loads(r.read())['access_token']


def send(sheet_id, items, key_file, call=None):
    """Write the planned cells to Google (values:batchUpdate for rows that exist, values:append for new rows)."""
    def api(path, body, token):
        req = urllib.request.Request('https://sheets.googleapis.com/v4/spreadsheets/%s%s' % (sheet_id, path), data=json.dumps(body).encode(),
                                     headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(req, timeout=120) as r:  # noqa: S310
            return json.loads(r.read())
    call = call or api
    token = _token(key_file) if call is api else 'test'
    data = [{'range': "'%s'!%s%d" % (i['tab'].replace("'", "''"), c, i['row']), 'values': [[v]]}
            for i in items if i['row'] for c, v in i['cells'].items()]
    if data:
        call('/values:batchUpdate', {'valueInputOption': 'USER_ENTERED', 'data': data}, token)
    for i in items:
        if not i['row']:
            cols = sorted(i['cells'], key=col_n)
            line = [''] * col_n(cols[-1])
            for c in cols:
                line[col_n(c) - 1] = i['cells'][c]
            call("/values/%s:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS" % urllib.parse.quote("'%s'!A1" % i['tab'].replace("'", "''")),
                 {'values': [line]}, token)
    return len(data), sum(1 for i in items if not i['row'])


def live():
    """Writing to Google needs both GRIP_PUSH=live and a key file; anything else is a preview."""
    key_file = os.environ.get('GRIP_SHEET_CREDENTIALS')
    return os.environ.get('GRIP_PUSH') == 'live' and key_file and os.path.isfile(key_file), key_file


def push(engine, cfg, call=None):
    with engine.begin() as db:
        items = push_plan(db, cfg)
        is_live, key_file = live()
        if not items or not (is_live or call):
            return {'live': False, 'items': items}
        cells, added = send(cfg['sheetId'], items, key_file, call)
        db.execute(text('update grip_sheet_sync set pushed_at = now() where id = 1'))
        return {'live': True, 'cells': cells, 'added': added, 'items': items}


# ------------------------------------------------------------------------------------------------------- clock and routes

def start_clock(engine, run):
    """Pull every GRIP_SYNC_MINUTES (unset or 0 = never on its own); never under the tests."""
    minutes = float(os.environ.get('GRIP_SYNC_MINUTES') or 0)
    if minutes <= 0 or 'pytest' in sys.modules:
        return

    def loop():
        while True:
            try:
                run()
            except Exception as e:  # noqa: BLE001 — the clock must never take the server down; the next round retries
                print('grip sheet pull:', type(e).__name__, e, file=sys.stderr)
            time.sleep(minutes * 60)
    threading.Thread(target=loop, name='grip-sheet-pull', daemon=True).start()


def register(app, engine, access, run_pull, run_push):
    @app.get('/api/sales/grip-sync')
    def status(request: Request):
        access(request)
        with engine.connect() as db:
            s = db.execute(text('select pulled_at, pushed_at, report from grip_sheet_sync where id = 1')).first()
            missing = db.execute(text("""select tab, row, name, probability, value from grip_sheet_rows
                                         where deal_id is null and probability is not null order by tab, row""")).all()
        return {'pulledAt': s.pulled_at.isoformat() if s and s.pulled_at else None, 'pushedAt': s.pushed_at.isoformat() if s and s.pushed_at else None,
                'report': s.report if s else None, 'pushLive': bool(live()[0]),
                'unmatched': [dict(r._mapping, value=float(r.value) if r.value is not None else None) for r in missing]}

    @app.post('/api/sales/grip-sync/pull')
    def pull_now(request: Request):
        access(request, change=True)
        try:
            return run_pull()
        except OSError as e:
            raise HTTPException(502, 'The sheet could not be read: %s' % e) from None

    @app.post('/api/sales/grip-sync/push')
    def push_now(request: Request):
        access(request, change=True)
        return run_push()


def main(argv):
    """python -m backend.grip_sync pull | push   (push is a preview unless GRIP_PUSH=live and GRIP_SHEET_CREDENTIALS)."""
    from . import sales_sheet as S
    from sqlalchemy import create_engine
    from .zoho_mirror import database_url
    engine = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
    cfg = S.public(S.CFG['gripSync'])
    if argv[:1] == ['pull']:
        print(json.dumps(pull(engine, cfg, S.CFG['fyStartMonth'], S.closure_weeks(), S.CFG['zoho']['fields'], S.first, S.fy_week), indent=1))
    elif argv[:1] == ['push']:
        r = push(engine, cfg)
        print(json.dumps({k: v for k, v in r.items() if k != 'items'} | {'items': len(r['items'])}, indent=1))
        for i in r['items'][:20]:
            print(i['tab'], i['row'] or 'new row', i['cells'])
    else:
        print(main.__doc__)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
