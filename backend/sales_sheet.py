"""Sameer's dashboard: the Pipeline Grip sheet on the Zoho mirror (7 Dec 2026).

GET  /api/sales/sheet            layout + every sales manager's lead rows + targets + the sheet's own edits
POST /api/sales/sheet/lead       one lead cell: Pipeline disposition, week of closure, value (CRM), Zoho disposition
                                 (queued for Zoho: dry run until ZOHO_PUSH=live)
POST /api/sales/sheet/target     one monthly target of one sales manager
POST /api/sales/sheet/cell       any other cell of the sheet (a value or a formula)
Who: admin, or the Sales Head department (sunroof member "sales-head") to change; readers may look.
Sales managers are the sheet's tabs; each is matched to the Zoho owner of the same name.
"""
import json
import math
import re
import time
from datetime import date
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, text

from .models import state
from . import crm_bin, grip_sync, sales_changes as changes, sales_history, sales_ids, sales_openings, stage_form, zoho_push
from .sales_quote import config as quote_config
from .zoho_mirror import KEEP_ZOHO_STAGE
from .places import places as load_places

PLACES = load_places()

HERE = Path(__file__).resolve().parent
CFG = json.loads((HERE / 'sales_sheet.json').read_text(encoding='utf-8'))
CLOSURE = json.loads((HERE / 'closure_form.json').read_text(encoding='utf-8'))
MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
EDITORS = ('sales-head',)
SM_DEPARTMENT = 'sales-manager'  # a sales manager's own login: their tab only, no Pipeline disposition (8 Dec 2026)


@lru_cache(maxsize=1)
@lru_cache(maxsize=1)
def layout():
    """The Google Sheet's layout (backend/sheet/pipeline-grip.json). Read once; treat as read-only."""
    return json.loads((HERE / 'sheet' / 'pipeline-grip.json').read_text(encoding='utf-8'))


def fy_week(day, start=CFG['fyStartMonth']):
    """'FY26/27 Q3 Week 7 (November)': 4 weeks a month, 12 a quarter, the year from April (the sheet's own words)."""
    y, m, d = int(day[:4]), int(day[5:7]), int(day[8:10])
    fy = y if m >= start else y - 1
    k = (m - start) % 12
    return 'FY%02d/%02d Q%d Week %d (%s)' % (fy % 100, (fy + 1) % 100, k // 3 + 1, (k % 3) * 4 + min(4, (d - 1) // 7 + 1), MONTHS[m - 1])


def sheet_amount(text):
    """A Value typed on the sheet ('₹1,50,000') as rupees. "nan" and "inf" parse as floats, and stored they made the whole
    sheet fail to load for everyone, so only a finite amount from ₹0 up is taken."""
    try:
        v = float(re.sub(r'[₹,\s]', '', text))
    except ValueError:
        raise HTTPException(422, 'Type an amount.') from None
    if not math.isfinite(v) or v < 0 or v > 1e11:
        raise HTTPException(422, 'Type an amount of ₹0 or more.')
    return v


def public(d):
    """A config map without its own notes (keys starting with _)."""
    return {k: v for k, v in d.items() if not k.startswith('_')}


# A move to these Zoho stages opens that stage's own form instead of the questions: the lead qualification form with the
# quote (sales_quote.py, Zoho's Raw Quote), the payment plan (sales_quote.py) and the order closure form. Keyed by the
# Zoho stage, so the name the sales pages show (toZoho) can change freely.
OWN_FORMS = {'Raw Quote': 'quote', 'Payment Awaited': 'plan', 'Closed': 'closure'}


WEEK = re.compile(r'FY\d\d/\d\d Q\d Week \d+ \(\w+\)')


@lru_cache(maxsize=1)
def closure_weeks():
    """The Week of Closure choices, in the Google Sheet's own order (its dropdown on the lead rows' week column)."""
    col = next(c for c, name in CFG['dataColumns'].items() if name == 'Closure_Week')
    for tab in layout()['tabs']:
        for v in tab.get('validations') or []:
            if v['sqref'].startswith(col + str(CFG['dataFirstRow'])):
                return list(dict.fromkeys(WEEK.findall(v['list'].replace('"&"', ''))))
    return []


def sheet_row(deal, mark):
    """A lead's Value and Week of closure as the sheet shows them: the Sales Head's (or the sales manager's) own where
    set, else Zoho's amount and the week of its closing date."""
    z = CFG['zoho']['fields']
    closed_on = first(deal, z['Closure_Date'])
    return {'Value': float(mark.value) if mark and mark.value is not None else first(deal, z['Value']),
            'Closure_Week': mark.closure_week if mark and mark.closure_week else (fy_week(str(closed_on)[:10]) if closed_on else None)}


@lru_cache(maxsize=1)
def sheet_colours():
    """The Google Sheet's own colours for the Pipeline and Zoho disposition columns, read from its conditional formatting
    on a sales manager's tab ({'pipeline': {disposition: {bg, fg}}, 'zoho': {sheet label: {bg, fg}}}), so the sales pages
    look as the sheet does."""
    cols = {n: c for c, n in CFG['dataColumns'].items()}
    tab = next(t for t in layout()['tabs'] if t['name'] != CFG['masterTab'])
    dxfs = layout()['dxfs']

    def colour(col, value):
        for rule in tab.get('cf') or []:
            first_ref = rule['sqref'].split(':')[0]
            last_col = re.sub(r'\d', '', rule['sqref'].split(':')[-1])
            if not (first_ref[0] <= col <= last_col and first_ref[1:] == str(CFG['dataFirstRow'])):
                continue
            exact = re.fullmatch(r'\w+\d+="(.*)"', rule.get('f') or '')
            hit = (exact and exact.group(1) == value) or (rule['type'] == 'containsText' and rule['text'] and rule['text'].lower() in value.lower())
            if hit:
                d = dxfs[rule['dxf']]
                return {'bg': d.get('fill'), 'fg': (d.get('font') or {}).get('c')}
        return None
    labels, override = public(CFG['zohoSheetLabels']), public(CFG.get('colourOverrides') or {})
    return {'pipeline': {d: c for d in CFG['dispositions'] if (c := override.get(d) or colour(cols['Pipeline_Disposition'], d))},
            'zoho': {label: c for label in labels.values() if (c := override.get(label) or colour(cols['Zoho_Disposition'], label))}}


def disposition_of(page):
    """The Pipeline disposition a stage stands for (dispositionStages), or None."""
    return next((d for d, stages in public(CFG['dispositionStages']).items() if page in stages), None)


def follow_stage(db, deal_id, page, by):
    """The owner's flow (9 Dec 2026): whenever the Zoho disposition changes (a stage form in the CRM, or a change made in
    Zoho itself and pulled), the Pipeline disposition follows it, Closed included; a Pipeline disposition set by hand never
    moves the Zoho stage. page = the sales pages' stage name."""
    disp = disposition_of(page)
    if disp:
        old = db.execute(text('select pipeline_disposition from sales_marks where deal_id = :i'), {'i': deal_id}).scalar()
        changes.log(db, by, 'Pipeline disposition', disp, old, deal_id)
        db.execute(text("""insert into sales_marks (deal_id, pipeline_disposition, updated_by) values (:i, :d, :u)
                           on conflict (deal_id) do update set pipeline_disposition = excluded.pipeline_disposition,
                           updated_by = excluded.updated_by, updated_at = now()"""), {'i': deal_id, 'd': disp, 'u': by})


def stage_moved(db, deal_id, before_stage, page, by):
    """A Zoho disposition changed in the CRM (before_stage = Zoho's stage before it): kept in the recent changes, and the
    Pipeline disposition follows."""
    before = page_stage(before_stage) if before_stage else None
    if before == page:
        return  # the same stage saved again (a form revisited): a disposition set by hand stays
    changes.log(db, by, 'Zoho disposition', page, before, deal_id)
    follow_stage(db, deal_id, page, by)


def disposition_of_zoho(zoho_stage):
    """The Pipeline disposition a Zoho stage stands for (a stage changed in Zoho itself, seen by the pull)."""
    return disposition_of(page_stage(zoho_stage))


def page_stage(zoho_stage):
    """The stage the sales pages show: the Master Sheet's grouping, with Zoho's Raw Quote on its own as the Lead Qualification Form (pageStages)."""
    return public(CFG['pageStages']).get(zoho_stage) or CFG['zoho']['stages'].get(zoho_stage, zoho_stage)


def sheet_choices():
    """The Master Sheet's own stage dropdown: the stages its formulas count (the lead qualification form counts under Design Discussion)."""
    sheet = set(CFG['zoho']['stages'].values())
    return [k for k in public(CFG['toZoho']) if k in sheet]


def deal_keys():
    """The Deal fields the sheet and incentives read: every candidate in zoho.fields, plus Owner, Stage and the PSM field."""
    z = CFG['zoho']
    return sorted({k for keys in z['fields'].values() for k in keys} | {'Owner', 'Stage', z['psm']})


# Only those keys leave the database: a Deal has hundreds of fields, and fetching them whole made the sheet take ~4 s.
SLIM = "(select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(data) where key = any(:keys))"


BIDI = re.compile('[\u200e\u200f\u202a-\u202e\u2066-\u2069]')  # text-direction marks (phone numbers pasted from WhatsApp)


def clean(v):
    """A Zoho text as the pages show it: without invisible text-direction marks, which can reorder what is shown."""
    return BIDI.sub('', v).strip() if isinstance(v, str) else v


def first(data, keys):
    for k in keys:
        v = clean(data.get(k))
        if isinstance(v, dict):
            v = clean(v.get('name'))
        if v not in (None, '', []):
            return v
    return None


def fy_start(today=None):
    today = today or date.today()
    y = today.year if today.month >= CFG['fyStartMonth'] else today.year - 1
    return '%04d-%02d-01' % (y, CFG['fyStartMonth'])


def sm_tabs():
    return [t['name'] for t in layout()['tabs'] if t['name'] != CFG['masterTab']]


def register(app, engine, who, settings=None):
    Z = CFG['zoho']

    def viewer(request):
        """Who is looking: (user, can_edit, sm). sm is the sheet tab of a sales manager's own login (workspace member with
        department 'sales-manager' and staffId = their tab, e.g. 'Ankul Sama'); None for the Sales Head, admins and readers."""
        with engine.connect() as db:
            user = who(db, request)
            row = db.execute(select(state.c.payload).where(state.c.id == 1)).first()
        members = ((row[0] or {}).get('sunroof') or {}).get('members', []) if row else []
        member = next((m for m in members if m.get('userId') == user['id']), None) or {}
        dept = member.get('department')
        if user['role'] == 'admin' or dept in EDITORS:
            return user, True, None
        if dept == SM_DEPARTMENT and member.get('staffId') in sm_tabs():
            return user, False, member['staffId']
        if user['role'] == 'reader':
            return user, False, None
        raise HTTPException(403, "Sameer's dashboard belongs to the Sales Head.")

    def owns(sm, deal_id):
        """A sales manager's own lead: the deal's Zoho owner is them."""
        with engine.connect() as db:
            sm_id = team(db).get(sm)
            owner = db.execute(text("select data->'Owner'->>'id' from zoho_records where module = 'Deals' and id = :i"), {'i': deal_id}).scalar()
        return bool(sm_id) and owner == sm_id

    def access(request, change=False, deal=None, sm_may=False, own=False):
        """(user, can_edit). The Sales Head and admins do everything; readers look. A sales manager reaches only routes that
        name a deal, only for their own deals, and changes only where the route allows it (sm_may: adding a payment), or a
        route that answers with their own figures only (own: the route filters by user['sm']).
        user['sm'] carries the sales manager's tab (None for everyone else)."""
        user, can, sm = viewer(request)
        user = dict(user, sm=sm)
        if sm and own:
            return user, bool(change)  # the route itself keeps a sales manager to their own (user['sm'])
        if sm:
            if deal is None or (change and not sm_may):
                raise HTTPException(403, 'This belongs to the Sales Head.')
            if not owns(sm, deal):
                raise HTTPException(404, 'Unknown lead.')  # never confirm that someone else's lead exists
            return user, bool(change)
        if change and not can:
            raise HTTPException(403, "Sameer's dashboard belongs to the Sales Head.")
        return user, can

    team_cache = {'at': 0.0, 'value': None}

    def team(db):
        """Each sheet tab's sales manager: the Zoho owner of the same name (case and spaces ignored).
        Kept 5 minutes: owners change only after a Zoho pull, and finding them reads every Deal (~1 s)."""
        if team_cache['value'] is not None and time.time() - team_cache['at'] < 300:
            return dict(team_cache['value'])
        tabs = {re.sub(r'\s+', ' ', t).strip().lower(): t for t in sm_tabs()}
        out = {}
        for oid, name in db.execute(text("""select distinct data->'Owner'->>'id', data->'Owner'->>'name' from zoho_records
                                            where module = 'Deals' and data->'Owner'->>'id' is not null""")):
            tab = tabs.get(re.sub(r'\s+', ' ', name or '').strip().lower())
            if tab:
                out[tab] = oid
        team_cache.update(at=time.time(), value=dict(out))
        return out

    register_closure(app, engine, who, access)
    from .sales_incentive import register as register_incentive
    register_incentive(app, engine, who, access, team)
    from .sales_payments import register as register_payments
    register_payments(app, engine, who, access)
    from .zoho_journey import register as register_journey
    register_journey(app, engine, who, access)

    def deal_row(db, deal_id):
        """One lead's Zoho record from the mirror, or 404."""
        d = db.execute(text("select data from zoho_records where module = 'Deals' and id = :i"), {'i': deal_id}).scalar()
        if d is None:
            raise HTTPException(404, 'That lead is not in the Zoho mirror.')
        return d

    from .sales_quote import register as register_quote
    register_quote(app, engine, access, deal_row, page_stage)
    from .sales_calendar import register as register_calendar
    register_calendar(app, engine, access, team)
    crm_bin.register(app, engine, access)
    from .sales_columns import register as register_columns
    register_columns(app, engine, access, team, fy_start)
    changes.register(app, engine, access, team)
    sales_openings.start_clock(engine, team, CFG['openings'])
    grip = public(CFG['gripSync'])
    run_grip_pull = lambda: grip_sync.pull(engine, grip, CFG['fyStartMonth'], closure_weeks(), Z['fields'], first, fy_week)  # noqa: E731
    grip_sync.register(app, engine, access, run_grip_pull, lambda: grip_sync.push(engine, grip))
    grip_sync.start_clock(engine, run_grip_pull)
    # Hosted (Vercel), the clocks above are off and Vercel Cron runs the same rounds through /api/jobs/<name> (backend/jobs.py).
    from . import jobs
    jobs.register(app, {
        'zoho-pull': lambda: jobs.zoho_pull(engine),
        'grip-pull': run_grip_pull,
        'zoho-push': lambda: {'ran': bool(zoho_push.run_batch(engine))},
        'openings': lambda: {'captured': sales_openings.capture(engine, team, CFG['openings'])},
    })
    jobs.start_clock(engine)
    sales_history.register(app, engine, access)
    if settings is not None:  # a lead's files need the CRM's file storage
        from .sales_files import register as register_files
        register_files(app, engine, access, settings)

    @app.get('/api/sales/me')
    def sales_me(request: Request):
        """Which sales pages this login gets: the Sales Head's (sm null) or one sales manager's own (sm = their tab)."""
        user, can, me = viewer(request)
        return {'sm': me, 'canEdit': can, 'head': not me}

    @app.get('/api/sales/sheet/layout')
    def sheet_layout(request: Request, response: Response):
        """The Google Sheet's fixed layout (536 KB): fetched once and cached, never in the 30-second poll."""
        access(request)
        response.headers['Cache-Control'] = 'private, max-age=3600'
        return layout()

    @app.get('/api/sales/sheet')
    def sheet(request: Request):
        user, can, me = viewer(request)
        since = fy_start()
        with engine.connect() as db:
            sms = team(db)
            if me:  # a sales manager's own login: only their tab leaves the server
                sms = {me: sms[me]} if me in sms else {}
            owners = {v: k for k, v in sms.items()}
            marks = {r.deal_id: r for r in db.execute(text('select * from sales_marks'))}
            rows = {t: [] for t in (sm_tabs() if not me else [me])}
            for r in db.execute(text("""select id, """ + SLIM + """ as data from zoho_records where module = 'Deals' and data->'Owner'->>'id' = any(:ids)
                                        and id not in """ + crm_bin.HIDDEN_LEADS + """
                                        and (coalesce(data->>'Lead_Qualified_Date', left(data->>'Created_Time', 10)) >= :since
                                             or data->>'Source_CRM' = :sheet)
                                        order by coalesce(data->>'Lead_Qualified_Date', left(data->>'Created_Time', 10)), id"""),
                                   {'ids': list(owners), 'since': since, 'keys': deal_keys(), 'sheet': CFG['gripSync']['sheetLeads']['source']}):
                d = r.data
                tab = owners[d['Owner']['id']]
                m = marks.get(r.id)
                creator = str((d.get(Z['psm']) or {}).get('id', ''))
                rows[tab].append({
                    'dealId': r.id,
                    'Client_Name': first(d, Z['fields']['Client_Name']),
                    'Date_Given': str(first(d, Z['fields']['Date_Given']) or '')[:10] or None,
                    'Pipeline_Disposition': m.pipeline_disposition if m else None,
                    'Zoho_Disposition': Z['stages'].get(d.get('Stage'), d.get('Stage')),
                    'Zoho_Stage': d.get('Stage'),
                    **sheet_row(d, m),
                    # A lead only the pipeline sheet has (grip_sync): who qualified it is not known.
                    'Lead_Source': None if r.id.startswith('crm-g') else Z['sourceElse'] if creator in owners else Z['sourceIfPsm'],
                    'Mobile': first(d, Z['fields']['Mobile']), 'Area': first(d, Z['fields']['Area']),
                    # The sales pages' finer stage (the lead qualification form on its own), Zoho's own lead source, region and next follow-up.
                    'Stage': page_stage(d.get('Stage')),
                    'Source': first(d, Z['fields']['Source']), 'Region': first(d, Z['fields']['Region']),
                    'Follow_Up': first(d, Z['fields']['Follow_Up']), 'WS_Call': first(d, Z['fields']['WS_Call']),
                })
            targets = {}
            for t in db.execute(text('select sm_id, month, amount from sales_targets')):
                tab = owners.get(t.sm_id)
                if tab:
                    targets.setdefault(tab, {})[t.month] = float(t.amount)
            edits = {} if me else {r.tab + '!' + r.ref: r.value for r in db.execute(text('select tab, ref, value from sheet_edits'))}
            opening = sales_openings.openings(db, sms)  # each month's opening bucket, as registered (static)
            pending = [r[0] for r in db.execute(text("select distinct crm_ref from zoho_outbox where status = 'queued' and module = 'Deals'"))]
        # Achieved = the value of leads marked Closed in Pipeline disposition, in the month of their week of closure.
        from .sales_incentive import week_month
        achieved = {}
        for tab, leads in rows.items():
            for x in leads:
                month = week_month(x['Closure_Week']) if x['Pipeline_Disposition'] == 'Closed' else None
                if month:
                    achieved.setdefault(tab, {})[month] = achieved.get(tab, {}).get(month, 0) + float(x['Value'] or 0)
        config = {k: CFG[k] for k in ('masterTab', 'dataFirstRow', 'dataColumns', 'dateColumns', 'numberColumns', 'targets', 'fyStartMonth', 'dispositions', 'openStages', 'finalStages')}
        config.update(stageTones=public(CFG['stageTones']), dispositionTones=public(CFG['dispositionTones']), sources=[Z['sourceIfPsm'], Z['sourceElse']],
                      zohoColours=stage_form.colours(),  # Zoho's own colour per region, lead source, disposition
                      stageTools=public(CFG['stageTools']), dispositionStages=public(CFG['dispositionStages']),
                      zohoSheetLabels=public(CFG['zohoSheetLabels']), sheetColours=sheet_colours(), colourOverrides=public(CFG.get('colourOverrides') or {}), weeks=closure_weeks(),
                      openingRow=public(CFG['openings']['sheetRow']))
        out = {'config': config,
               'smIds': sms, 'rows': rows, 'targets': targets, 'openings': opening, 'achieved': achieved, 'me': me, 'edits': edits, 'canEdit': can, 'fyStart': since,
               'zohoChoices': sheet_choices(), 'stageChoices': CFG['stageChoices'],
               'pendingZoho': pending, 'pushMode': 'live' if zoho_push.live() else 'dry_run'}
        if not me:  # the whole sheet, as the Sales Head sees it: today's copy for the History button
            sales_history.record(engine, out, user['id'])
        return out

    class Lead(BaseModel):
        model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
        dealId: str = Field(min_length=1, max_length=40)
        column: str = Field(pattern='^(Pipeline_Disposition|Closure_Week|Value|Zoho_Disposition)$')
        value: str | None = Field(default=None, max_length=200)
        fields: dict | None = None  # answers to what Zoho's blueprint asks on a stage move (stage_form)
        stay: bool = False  # a stage's form revisited on a lead already past it: save the answers, keep the stage

    @app.get('/api/sales/stage-form')
    def stage_question(to: str, dealId: str, request: Request):
        """What a move of this lead to this stage asks, filled with what the deal already holds (as Zoho's own form does);
        a note always starts empty. kind: 'questions' (this form), or the stage's own form: 'quote' (Lead Qualification Form),
        'plan' (Payment Awaited), 'closure' (Closed)."""
        access(request, deal=dealId)
        stage = CFG['toZoho'].get(to) if to in public(CFG['toZoho']) else None
        if not stage:
            raise HTTPException(422, 'Choose one of: ' + ', '.join(public(CFG['toZoho'])))
        with engine.connect() as db:
            deal = db.execute(text("select data from zoho_records where module = 'Deals' and id = :i"), {'i': dealId}).scalar() or {}
        spec = stage_form.form(stage, deal)
        values = {f['api']: deal.get(f['api']) for f in spec['fields'] if stage_form.worth_prefilling(f, deal.get(f['api']))}
        return dict(spec, stage=stage, values=values, kind=OWN_FORMS.get(stage, 'questions'), tool=public(CFG['stageTools']).get(to))

    class Mark(BaseModel):
        model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
        dealId: str = Field(min_length=1, max_length=40)
        disposition: str | None = Field(default=None, max_length=40)
        value: float | None = None
        week: str | None = Field(default=None, max_length=60)

    @app.post('/api/sales/sheet/disposition')
    def disposition(body: Mark, request: Request):
        """Pipeline disposition from the sales pages (owner, 9 Dec 2026): the Sales Head or the lead's own sales manager,
        any choice, any time; it never moves the Zoho stage. A choice needs the lead's value and week of closure (they
        decide achieved and incentives); clearing it needs nothing."""
        user, _ = access(request, change=True, deal=body.dealId, sm_may=True)
        d = body.disposition or None
        if d and d not in CFG['dispositions']:
            raise HTTPException(422, 'Choose one of: ' + ', '.join(CFG['dispositions']))
        if not d:
            body.value = body.week = None  # clearing touches only the disposition
        else:
            if not body.week or body.week not in closure_weeks():
                raise HTTPException(422, 'Week of closure: choose one of the weeks.')
            body.value = sheet_amount(str(body.value)) if body.value is not None else None
            if not body.value:
                raise HTTPException(422, 'Value: the order value is needed.')
        with engine.begin() as db:
            deal = db.execute(text("select data from zoho_records where module = 'Deals' and id = :i"), {'i': body.dealId}).scalar()
            if deal is None:
                raise HTTPException(404, 'That lead is not in the Zoho mirror.')
            old = db.execute(text('select pipeline_disposition, value, closure_week from sales_marks where deal_id = :i'), {'i': body.dealId}).first()
            row_before = sheet_row(deal, old)
            if d:  # kept only where they differ from Zoho's own, so the row keeps following Zoho otherwise
                changes.log(db, user['id'], 'Value', body.value, row_before['Value'], body.dealId)
                changes.log(db, user['id'], 'Week of closure', body.week, row_before['Closure_Week'], body.dealId)
                z = CFG['zoho']['fields']
                zoho_value, closed_on = first(deal, z['Value']), first(deal, z['Closure_Date'])
                if zoho_value is not None and abs(float(zoho_value) - body.value) < 0.005:
                    body.value = None
                if closed_on and fy_week(str(closed_on)[:10]) == body.week:
                    body.week = None
            changes.log(db, user['id'], 'Pipeline disposition', d, old.pipeline_disposition if old else None, body.dealId)
            # A choice sets value and week (null = follow Zoho's); clearing keeps them.
            db.execute(text("""insert into sales_marks (deal_id, pipeline_disposition, value, closure_week, updated_by) values (:i, :d, :v, :w, :u)
                               on conflict (deal_id) do update set pipeline_disposition = excluded.pipeline_disposition,
                               value = case when excluded.pipeline_disposition is null then sales_marks.value else excluded.value end,
                               closure_week = case when excluded.pipeline_disposition is null then sales_marks.closure_week else excluded.closure_week end,
                               updated_by = excluded.updated_by, updated_at = now()"""),
                       {'i': body.dealId, 'd': d, 'v': body.value, 'w': body.week, 'u': user['id']})
        zoho_push.kick(engine, body.dealId)  # Closed approves the amount: the writeback may go now
        return {'ok': True}

    @app.post('/api/sales/sheet/lead')
    def lead(body: Lead, request: Request):
        # The Master Sheet's own cells. A sales manager may move their own leads along (the stage); their Pipeline
        # disposition, value and week go through /sheet/disposition, which asks for all three.
        user, _ = access(request, change=True, deal=body.dealId, sm_may=True)
        if user.get('sm') and body.column != 'Zoho_Disposition':
            raise HTTPException(403, 'Set it with the Pipeline disposition, with its value and week of closure.')
        v = body.value or None
        with engine.begin() as db:
            deal = db.execute(text("select data from zoho_records where module = 'Deals' and id = :i"), {'i': body.dealId}).first()
            if not deal:
                raise HTTPException(404, 'That lead is not in the Zoho mirror.')
            if body.column == 'Zoho_Disposition':
                if CFG['toZoho'].get(v) in OWN_FORMS:
                    raise HTTPException(422, '%s has its own form.' % v)  # lead qualification, payment plan, closure
                choices = list(public(CFG['toZoho']))  # the config's own notes (_about) are never a choice
                stage = CFG['toZoho'].get(v) if v in choices else None
                if not stage:
                    raise HTTPException(422, 'Choose one of: ' + ', '.join(choices))
                answers, note = stage_form.check(stage, body.fields, deal.data)  # Zoho's questions, the owner's rules
                change = dict(answers) if body.stay else dict(answers, Stage=stage)
                # The mirror shows the new stage and answers at once; Zoho gets them in the next batch (dry run until approved).
                db.execute(text("update zoho_records set data = data || cast(:p as jsonb) || " + KEEP_ZOHO_STAGE + " where module = 'Deals' and id = :i"),
                           {'p': json.dumps(change), 'i': body.dealId})
                why = ('%s revisited by %s' if body.stay else 'Zoho disposition on the sheet → %s by %s') % (v, user['id'])
                if not body.stay:
                    stage_moved(db, body.dealId, deal.data.get('Stage'), v, user['id'])
                if change:
                    zoho_push.enqueue(db, 'Deals', body.dealId, body.dealId, 'update', change, why)
                if note:
                    zoho_push.queue_note(db, body.dealId, note, why)
                return {'ok': True, 'queued': True}
            if body.column == 'Pipeline_Disposition' and v and v not in CFG['dispositions']:
                raise HTTPException(422, 'Choose one of: ' + ', '.join(CFG['dispositions']))
            if body.column == 'Value' and v is not None:
                v = sheet_amount(v)
            col = {'Pipeline_Disposition': 'pipeline_disposition', 'Closure_Week': 'closure_week', 'Value': 'value'}[body.column]
            old = db.execute(text('select pipeline_disposition, value, closure_week from sales_marks where deal_id = :i'), {'i': body.dealId}).first()
            shown = dict(sheet_row(deal.data, old), Pipeline_Disposition=old.pipeline_disposition if old else None)
            changes.log(db, user['id'], {'Pipeline_Disposition': 'Pipeline disposition', 'Closure_Week': 'Week of closure', 'Value': 'Value'}[body.column],
                        v, shown[body.column], body.dealId)
            db.execute(text(f"""insert into sales_marks (deal_id, {col}, updated_by) values (:i, :v, :u)
                                on conflict (deal_id) do update set {col} = excluded.{col}, updated_by = excluded.updated_by, updated_at = now()"""),
                       {'i': body.dealId, 'v': v, 'u': user['id']})
        if body.column == 'Pipeline_Disposition':
            zoho_push.kick(engine, body.dealId)  # the Sales Head's Closed approves the amount: the writeback may go now
        return {'ok': True}

    class Target(BaseModel):
        model_config = ConfigDict(extra='forbid')
        smId: str = Field(min_length=1, max_length=40)
        month: str = Field(pattern=r'^\d{4}-\d{2}$')
        amount: float | None = Field(default=None, ge=0, le=1e12)

    class NewLead(BaseModel):
        model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
        name: str = Field(min_length=2, max_length=160)
        sm: str = Field(min_length=1, max_length=80)
        mobile: str = Field(pattern=r'^[+\d][\d\s-]{6,19}$')  # owner, 8 Dec 2026: a new client needs name, mobile and city
        city: str = Field(min_length=2, max_length=120)
        value: float | None = Field(default=None, ge=0, le=1e11)

    @app.post('/api/sales/leads')
    def new_lead(body: NewLead, request: Request):
        """Sameer's own new client (8 Dec 2026): a CRM lead on that SM's tab, then the closure form. Kept in the mirror with a
        crm- id (a Zoho pull never touches it) and queued for Zoho as a new Deal (dry run until sending is live)."""
        import uuid
        from datetime import datetime, timezone
        user, _ = access(request, change=True)
        with engine.begin() as db:
            sm_id = team(db).get(body.sm)
            if not sm_id:
                raise HTTPException(422, 'Choose one of the sales managers on the sheet.')
            now = datetime.now(timezone.utc).astimezone().isoformat(timespec='seconds')
            deal_id = 'crm-' + uuid.uuid4().hex[:12]
            data = {'id': deal_id, 'Deal_Name': body.name, 'Mobile': body.mobile or None, 'Shipping_Address_City': body.city or None,
                    'Owner': {'id': sm_id, 'name': body.sm}, 'Created_By': {'id': sm_id, 'name': body.sm}, 'Stage': 'Qualified Lead',
                    'Lead_Qualified_Date': now[:10], 'Created_Time': now, 'Modified_Time': now, 'Amount': body.value, 'Source_CRM': 'Created by the Sales Head'}
            db.execute(text("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                               values ('Deals', :i, now(), now(), :o, :t, cast(:d as jsonb), now())"""),
                       {'i': deal_id, 'o': body.sm, 't': body.name, 'd': json.dumps(data)})
            zoho_push.enqueue(db, 'Deals', None, deal_id, 'create',
                              {k: v for k, v in {'Deal_Name': body.name, 'Mobile': body.mobile or None, 'Stage': 'Qualified Lead',
                                                 'Owner': {'id': sm_id}, 'Amount': body.value}.items() if v is not None},
                              'New client added by the Sales Head ' + user['id'])
        return {'dealId': deal_id}

    @app.post('/api/sales/sheet/target')
    def target(body: Target, request: Request):
        user, _ = access(request, change=True)
        with engine.begin() as db:
            old = db.execute(text('select amount from sales_targets where sm_id = :s and month = :m'), {'s': body.smId, 'm': body.month}).scalar()
            sm = next((n for n, i in team(db).items() if i == body.smId), body.smId)
            changes.log(db, user['id'], 'Target · %s · %s' % (sm, body.month), body.amount, float(old) if old is not None else None)
            if body.amount is None:
                db.execute(text('delete from sales_targets where sm_id = :s and month = :m'), {'s': body.smId, 'm': body.month})
            else:
                db.execute(text("""insert into sales_targets (sm_id, month, amount, updated_by) values (:s, :m, :a, :u)
                                   on conflict (sm_id, month) do update set amount = excluded.amount, updated_by = excluded.updated_by, updated_at = now()"""),
                           {'s': body.smId, 'm': body.month, 'a': body.amount, 'u': user['id']})
        return {'ok': True}

    class Cell(BaseModel):
        model_config = ConfigDict(extra='forbid')
        tab: str = Field(min_length=1, max_length=80)
        ref: str = Field(pattern=r'^[A-Z]{1,3}\d{1,5}$')
        value: str = Field(max_length=2000)

    @app.post('/api/sales/sheet/cell')
    def cell(body: Cell, request: Request):
        user, _ = access(request, change=True)
        if body.tab not in [t['name'] for t in layout()['tabs']]:
            raise HTTPException(404, 'No such tab.')
        with engine.begin() as db:
            old = db.execute(text('select value from sheet_edits where tab = :t and ref = :r'), {'t': body.tab, 'r': body.ref}).scalar()
            changes.log(db, user['id'], 'Cell %s!%s' % (body.tab, body.ref), body.value, old)
            if body.value == '':
                db.execute(text('delete from sheet_edits where tab = :t and ref = :r'), {'t': body.tab, 'r': body.ref})
            else:
                db.execute(text("""insert into sheet_edits (tab, ref, value, updated_by) values (:t, :r, :v, :u)
                                   on conflict (tab, ref) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()"""),
                           {'t': body.tab, 'r': body.ref, 'v': body.value, 'u': user['id']})
        return {'ok': True}


def closure_fields():
    return {f['key']: f for g in CLOSURE['groups'] for f in g['fields']}


def fit(f, v):
    """A deal's value made to fit the order form's field: true/false to its Yes/No, text without stray punctuation,
    a dropdown value only when it is in the list (else left for the person to choose)."""
    if v is None:
        return None
    if isinstance(v, bool):
        v = 'Yes' if v else 'No'
    if isinstance(v, str):
        v = re.sub(r'[\s,;.]+$', '', v.strip())
    if f.get('type') == 'pick' and f.get('options') and v not in f['options']:
        return None
    return v


def clean_closure(raw):
    """The closure form as Zoho would take it: required fields there, numbers as numbers, dates as YYYY-MM-DD,
    dropdowns from their own lists. Returns (fields, problems)."""
    out, problems = {}, []
    for key, f in closure_fields().items():
        v = raw.get(key)
        if isinstance(v, str):
            v = v.strip()
        if v in (None, '', []):
            if f.get('required'):
                problems.append(f['label'] + ' is needed')
            continue
        t = f['type']
        if t in ('money', 'number', 'percent'):
            try:
                v = float(re.sub(r'[₹,%\s]', '', str(v)))
            except ValueError:
                problems.append(f['label'] + ': type a number'); continue
            if not math.isfinite(v) or v < 0:
                problems.append(f['label'] + ': type a number of 0 or more'); continue
        elif t == 'date':
            if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(v)):
                problems.append(f['label'] + ': pick a date'); continue
        elif t == 'pick':
            if f.get('options') and v not in f['options']:
                problems.append(f['label'] + ': choose from the list'); continue
        elif t == 'multi':
            v = [x for x in (v if isinstance(v, list) else [v]) if x]
            if f.get('options') and any(x not in f['options'] for x in v):
                problems.append(f['label'] + ': choose from the list'); continue
        elif t == 'country':
            if v not in PLACES['countries']:
                problems.append(f['label'] + ': choose a country from the list'); continue
        elif t == 'state':
            country = raw.get(f['country']) or PLACES['default']
            if v not in PLACES['states'].get(country, []) and v not in PLACES['other']:
                problems.append(f['label'] + ': choose a state of ' + country); continue
        elif t == 'architect':
            if not re.fullmatch(r'\d{6,25}', str(v)):
                problems.append(f['label'] + ': choose from the list'); continue
        elif t == 'tel':
            if not re.fullmatch(r'[+\d][\d\s-]{6,19}', str(v)):
                problems.append(f['label'] + ': type a phone number'); continue
        else:
            v = str(v)[:500]
        out[key] = v
    return out, problems


ARCHITECT_LINKS = (('Deals', 'Architect_Commission_Percent'), ('Orders_V2', 'Architect_Commission'))  # where Zoho names an architect


def architects(db):
    """Zoho's architects: the contacts its deals and orders name as Architect_Refferal, each with the commission % last
    given to them there (newest first) and their phone from the Contacts mirror. Most used first."""
    seen = {}
    for module, pct in ARCHITECT_LINKS:
        for r in db.execute(text("""select data->'Architect_Refferal'->>'id' as id, data->'Architect_Refferal'->>'name' as name,
                                         data->>:pct as pct, modified_time from zoho_records
                                  where module = :m and data->'Architect_Refferal'->>'id' is not null"""), {'m': module, 'pct': pct}):
            a = seen.setdefault(r.id, {'id': r.id, 'name': r.name, 'commission': None, 'uses': 0, 'at': None})
            a['uses'] += 1
            if r.pct not in (None, '') and (a['at'] is None or (r.modified_time and r.modified_time > a['at'])):
                a.update(commission=float(r.pct), at=r.modified_time)
    phones = {r.id: r.phone for r in db.execute(text("""select id, coalesce(data->>'Mobile', data->>'Phone') as phone from zoho_records
                                                        where module = 'Contacts' and id = any(:ids)"""), {'ids': list(seen)})}
    out = [{'id': a['id'], 'name': (a['name'] or '').strip(), 'commission': a['commission'], 'phone': phones.get(a['id'])} for a in seen.values()]
    return sorted(out, key=lambda a: (-seen[a['id']]['uses'], a['name'].casefold()))


def money_flow(fields):
    """The closure's price breakdown worked out from its own answers, the same sums as src/lib/closure-money.ts (the form
    shows them live; these are what is saved and sent): final price = the order value, discount = offer − final, GST on
    the bank part (order value − management discount), and the bank part shared over the payment plan."""
    num = lambda k: float(re.sub(r'[^\d.]', '', str(fields.get(k) or '')) or 0)
    value = num('Order_Amount')
    offer = num('Details_Offer_Price') or value
    bank_base = value - min(num('Management_Discount'), value)
    gst = round(bank_base * CLOSURE['taxRates'].get(fields.get('Tax_Type') or '', 0) / 100, 2)
    bank = bank_base + gst
    shares = [int(x) for x in re.findall(r'\d+', str(fields.get('Selected_Milestone') or ''))]
    by_share = [round(bank * x / 100, 2) for x in shares]
    return {'Details_Final_Price': value, 'Details_Discount': round(max(0.0, offer - value), 2), 'Details_GST': gst,
            'Details_Prod_Payment': by_share[1] if len(by_share) > 1 else 0, 'Details_Reqd_Dispatch': round(sum(by_share[2:]), 2)}


def earlier_values(deal, quote=None, plan=None, mark=None):
    """The closure form filled from everything already entered on the lead (closure_form.json _earlier): the deal's own
    fields (stage forms and the lead qualification form write there), the qualification form's rooms and sums, the value
    the Sales Head set on the sheet, then the Payment Awaited plan, the latest word on the money."""
    fields = closure_fields()
    values = {k: fit(fields[k], first(deal, src)) for k, src in CLOSURE['prefill'].items() if k in fields}
    ref = deal.get('Architect_Refferal')
    if isinstance(ref, dict) and ref.get('id'):  # Zoho's architect lookup: the dropdown keeps the id
        values.update(Architect_Refferal=str(ref['id']), Architect_Involved='Yes')
    totals = (quote or {}).get('totals') or {}
    rooms = (quote or {}).get('rooms') or []
    products = [p for prefix, p in CLOSURE.get('productOfStyle', {}).items() if any(r.get('style', '').startswith(prefix) for r in rooms)]
    if products and not values.get('Product_Names'):
        values['Product_Names'] = fit(fields['Product_Names'], products)
    value = next((v for v in ((plan or {}).get('value'), mark, totals.get('afterDiscount')) if v not in (None, '')), None)
    if value is not None:
        values['Order_Amount'] = float(value)
    if totals:  # the quote's price before any discount, and its freight; the rest of the breakdown is money_flow
        values.update(Details_Offer_Price=totals.get('beforeTax'), Freight=totals.get('transport'))
    if plan:
        values.update({k: v for k, v in (('Selected_Milestone', plan.get('plan')), ('Management_Discount', plan.get('managementDiscount')),
                                         ('Accessories', plan.get('accessoriesPct'))) if v not in (None, '')})
    if values.get('Order_Amount'):
        values.update(money_flow(values))
    return {k: v for k, v in values.items() if v not in (None, '', [])}


def register_closure(app, engine, who, access):
    @app.get('/api/sales/places')
    def place_list(request: Request, response: Response):
        """Countries and their states for the address fields (Zoho's names); fixed, so kept by the browser for a day."""
        access(request, own=True)
        response.headers['Cache-Control'] = 'private, max-age=86400'
        return {k: PLACES[k] for k in ('default', 'countries', 'states', 'other')}

    @app.get('/api/sales/architects')
    def architect_list(request: Request):
        """For the closure form's architect dropdown (picking one fills their phone and commission)."""
        access(request, own=True)
        with engine.connect() as db:
            return {'architects': architects(db)}

    @app.get('/api/sales/closure/{deal_id}')
    def closure_form(deal_id: str, request: Request):
        access(request, deal=deal_id)
        with engine.connect() as db:
            deal = db.execute(text("select title, data from zoho_records where module = 'Deals' and id = :i"), {'i': deal_id}).first()
            if not deal:
                raise HTTPException(404, 'That lead is not in the Zoho mirror.')
            saved = db.execute(text('select fields, closed_by, closed_at, zoho_order_id from sales_closures where deal_id = :i'), {'i': deal_id}).first()
            forms = dict(db.execute(text("select form, data from sales_deal_forms where deal_id = :i and form in ('quote', 'plan')"), {'i': deal_id}).all())
            mark = db.execute(text('select value from sales_marks where deal_id = :i'), {'i': deal_id}).scalar()
        values = earlier_values(deal.data, forms.get('quote'), forms.get('plan'), mark)
        if saved:  # a closure saved before keeps its own answers; only its gaps come from what was entered since
            values.update({k: v for k, v in saved.fields.items() if v not in (None, '', [])})
        for f in closure_fields().values():  # India unless the deal says otherwise
            if f['type'] == 'country' and not values.get(f['key']):
                values[f['key']] = PLACES['default']
        return {'dealId': deal_id, 'title': deal.title, 'owner': (deal.data.get('Owner') or {}).get('name'), 'groups': CLOSURE['groups'],
                'values': {k: v for k, v in values.items() if v not in (None, '')}, 'closedAt': saved.closed_at.isoformat() if saved else None,
                'zohoOrderId': saved.zoho_order_id if saved else None, 'colours': stage_form.colours(), 'sameAsBilling': CLOSURE['sameAsBilling'],
                'taxRates': CLOSURE['taxRates'], 'milestones': quote_config()['milestones']}

    class Closure(BaseModel):
        model_config = ConfigDict(extra='forbid')
        dealId: str = Field(min_length=1, max_length=40)
        fields: dict

    @app.get('/api/sales/closure/{deal_id}/files')
    def closure_files(deal_id: str, request: Request, fresh: bool = False):
        access(request, deal=deal_id)
        if deal_id.startswith('crm-'):
            return {'dealId': deal_id, 'files': []}  # a client added in the CRM has no Zoho files yet
        if not re.fullmatch(r'\d{6,25}', deal_id):
            raise HTTPException(404, 'Unknown deal.')
        from measurement.backend.mapping import ZohoError
        try:
            return {'dealId': deal_id, 'files': deal_files(deal_id, fresh)}
        except ZohoError as error:
            raise HTTPException(502, str(error)) from None

    @app.get('/api/sales/closure/{deal_id}/files/{kind}/{file_id}')
    def closure_file(deal_id: str, kind: str, file_id: str, request: Request):
        """One closure file, streamed from Zoho. Only a file listed on that deal may be fetched."""
        from fastapi.responses import Response
        from urllib.parse import quote
        from measurement.backend.mapping import ZohoError
        from .zoho_mirror import Zoho
        access(request, deal=deal_id)
        if not re.fullmatch(r'\d{6,25}', deal_id) or kind not in ('field', 'attachment'):
            raise HTTPException(404, 'Unknown deal.')
        try:
            f = next((x for x in deal_files(deal_id) if x['kind'] == kind and x['id'] == file_id), None)
            if not f:
                raise HTTPException(404, 'That file is not on this deal.')
            z = Zoho()
            ctype, body = z.download('files', {'id': file_id}) if kind == 'field' else z.download('Deals/' + deal_id + '/Attachments/' + file_id)
        except ZohoError as error:
            raise HTTPException(502, str(error)) from None
        name = f['name'] or 'closure-form'
        # Only PDFs and pictures open in the browser; anything else (HTML, office files) downloads, so no file runs as a page here.
        ctype = ctype.split(';')[0].strip().lower()
        safe = ctype == 'application/pdf' or ctype in ('image/png', 'image/jpeg', 'image/webp', 'image/gif')
        if not safe:
            ctype = 'application/octet-stream'
        return Response(body, media_type=ctype, headers={'Content-Disposition': ('inline' if safe else 'attachment') + "; filename*=UTF-8''" + quote(name),
                                                         'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=600'})

    def has_closure_file(deal_id):
        """Zoho's closure needs the order closure form: uploaded here, or already on the deal in Zoho."""
        with engine.connect() as db:
            if db.execute(text("select 1 from sales_deal_files where deal_id = :d and kind = 'closure'"), {'d': deal_id}).first():
                return True
        if deal_id.startswith('crm-') or not re.fullmatch(r'\d{6,25}', deal_id):
            return False
        from measurement.backend.mapping import ZohoError
        try:
            return any(f['closure'] for f in deal_files(deal_id))
        except ZohoError:
            return True  # Zoho cannot be asked right now: do not block the closure on it

    @app.post('/api/sales/closure')
    def close(body: Closure, request: Request):
        user, _ = access(request, change=True, deal=body.dealId, sm_may=True)  # a sales manager closes their own deals
        raw = dict(body.fields)
        if raw.get('Same_as_Billing_Address') == 'Yes':  # "Same as billing address": the shipping address is the billing one
            raw.update({ship: raw.get(bill) for ship, bill in CLOSURE['sameAsBilling'].items()})
        else:
            raw['Same_as_Billing_Address'] = 'No'
        fields, problems = clean_closure(raw)  # Zoho's closure needs the whole shipping address either way
        if fields.get('Order_Amount'):  # the price breakdown follows the order's own money, never typed
            fields.update({k: v for k, v in money_flow(fields).items() if k in closure_fields()})
        if problems:
            raise HTTPException(422, '; '.join(problems[:4]) + ('…' if len(problems) > 4 else ''))
        ret = CLOSURE['retention']
        if fields.get(ret['percent']):
            if fields[ret['percent']] > ret['max']:
                raise HTTPException(422, 'Retention: at most %d%%.' % ret['max'])
            if not fields.get(ret['note']):
                raise HTTPException(422, 'Retention: the retention note is needed.')
        if not has_closure_file(body.dealId):
            raise HTTPException(422, 'Order closure form: upload it (Zoho has none on this deal).')
        b = CLOSURE['booking']
        receipts = []
        if fields.get(b['amount']):
            if not all(fields.get(b[k]) for k in ('date', 'mode', 'reference')):
                raise HTTPException(422, 'Booking amount: the payment date, mode and reference number are needed.')
            with engine.connect() as db:  # Zoho's closure asks for the payment receipt with the money
                receipts = [str(r[0]) for r in db.execute(text("select id from sales_deal_files where deal_id = :d and kind = :k order by uploaded_at"),
                                                           {'d': body.dealId, 'k': b['files']})]
            if not receipts:
                raise HTTPException(422, 'Booking amount: attach the payment receipt.')
        # Where each answer goes in Zoho: the Deal keeps the client's billing and delivery answers, the Orders V2 record the rest;
        # the booking money stays in the CRM (it becomes the order's first payment).
        deal_part = {k: (v == 'Yes') if k == 'Same_as_Billing_Address' else v for k, v in fields.items() if k in CLOSURE['dealFields']}
        order_part = {k: v for k, v in fields.items() if k not in CLOSURE['dealFields'] and k not in CLOSURE['crmOnly']}
        with engine.begin() as db:
            deal = db.execute(text("select data from zoho_records where module = 'Deals' and id = :i"), {'i': body.dealId}).first()
            if not deal:
                raise HTTPException(404, 'That lead is not in the Zoho mirror.')
            again = db.execute(text('select zoho_order_id from sales_closures where deal_id = :i'), {'i': body.dealId}).first()
            in_zoho = again.zoho_order_id if again else None
            if not in_zoho:
                # A deal Zoho already holds an order for (closed there before the CRM): update that order, never create a second one.
                in_zoho = db.execute(text("""select id from zoho_records where module = 'Orders_V2' and data->'Opportunity'->>'id' = :i
                                              order by modified_time desc nulls last limit 1"""), {'i': body.dealId}).scalar()
            db.execute(text("""insert into sales_closures (deal_id, fields, closed_by) values (:i, cast(:f as jsonb), :u)
                               on conflict (deal_id) do update set fields = excluded.fields, closed_by = excluded.closed_by, closed_at = now()"""),
                       {'i': body.dealId, 'f': json.dumps(fields), 'u': user['id']})
            if in_zoho:
                db.execute(text('update sales_closures set zoho_order_id = :z, linked_at = coalesce(linked_at, now()) where deal_id = :i and zoho_order_id is null'),
                           {'z': in_zoho, 'i': body.dealId})
            db.execute(text("""update zoho_records set data = jsonb_set(data, '{Stage}', to_jsonb(cast(:s as text))) || """ + KEEP_ZOHO_STAGE + """ where module = 'Deals' and id = :i"""),
                       {'s': CLOSURE['dealStage'], 'i': body.dealId})
            owner = (deal.data.get('Owner') or {}).get('id')
            lookups = {k: {'id': v} for k, v in order_part.items() if closure_fields()[k]['type'] == 'architect'}  # Zoho lookups take {id}
            order = dict(order_part, **lookups, **{CLOSURE['dealLookup']: {'id': body.dealId}}, **({'Owner': {'id': owner}} if owner else {}))
            if again:
                # A corrected form: the order queued before (if still unsent) is replaced, never sent twice.
                db.execute(text("delete from zoho_outbox where status = 'queued' and module = 'Orders_V2' and action = 'create' and crm_ref = :r"), {'r': body.dealId})
            db.execute(text("update zoho_records set data = data || cast(:p as jsonb) where module = 'Deals' and id = :i"), {'p': json.dumps(deal_part), 'i': body.dealId})
            zoho_push.enqueue(db, 'Deals', body.dealId, body.dealId, 'update', dict(deal_part, Stage=CLOSURE['dealStage']), 'Closed on the sheet with the closure form by ' + user['id'])
            if in_zoho:
                # Zoho already has this order (a live batch created it): the corrected form updates that record, never a second one.
                zoho_push.enqueue(db, 'Orders_V2', in_zoho, body.dealId, 'update', zoho_push.closure_payload(order), 'Closure form corrected by ' + user['id'])
            else:
                zoho_push.queue_closure(db, body.dealId, order)
            ref = open_order(db, body.dealId, deal.data, fields, user['id'], receipts)
            stage_moved(db, body.dealId, deal.data.get('Stage'), CLOSURE['dealStage'], user['id'])
        zoho_push.kick(engine, body.dealId)  # closed now: if the amount is approved and finalised too, Zoho gets it at once
        return {'ok': True, 'pushMode': 'live' if zoho_push.live() else 'dry_run', 'order': ref, 'zohoOrderId': in_zoho}


CLOSURE_FILE_FIELD = 'Upload_Order_Closure_Form'  # on Deals; Orders V2's own Order_Closure_Form was empty on all 1,448 orders (7 Dec 2026)
_files_cache = {}


def deal_files(deal_id, fresh=False):
    """The closure form files of one Zoho deal: its 'Upload Order Closure Form' field and its attachments
    (an attachment counts as the closure form when its name says so). Two GETs, kept for 10 minutes."""
    import time
    from .zoho_mirror import Zoho
    hit = _files_cache.get(deal_id)
    if hit and not fresh and time.time() - hit[0] < 600:
        return hit[1]
    z = Zoho()
    out = []
    status, payload = z.get('Deals/' + deal_id, {'fields': 'id,' + CLOSURE_FILE_FIELD})
    if status == 200:
        for f in ((payload.get('data') or [{}])[0].get(CLOSURE_FILE_FIELD) or []):
            out.append({'kind': 'field', 'id': f.get('File_Id__s'), 'name': f.get('File_Name__s'), 'size': f.get('Size__s'),
                        'at': f.get('Created_Time__s'), 'by': (f.get('Created_By__s') or {}).get('name'), 'closure': True})
    status, payload = z.get('Deals/' + deal_id + '/Attachments', {'fields': 'id,File_Name,Size,Created_Time,Created_By'})
    if status == 200:
        for a in payload.get('data') or []:
            name = a.get('File_Name') or ''
            out.append({'kind': 'attachment', 'id': a.get('id'), 'name': name, 'size': int(a.get('Size') or 0) or None, 'at': a.get('Created_Time'),
                        'by': (a.get('Created_By') or {}).get('name'), 'closure': bool(re.search(r'closure|\bocf\b', name, re.I))})
    out = [f for f in out if f['id']]
    out.sort(key=lambda f: (not f['closure'], f['kind'] != 'field', -(int(re.sub(r'\D', '', f['at'] or '') or 0))))
    _files_cache[deal_id] = (time.time(), out)
    while len(_files_cache) > 500:  # bounded: oldest first
        _files_cache.pop(min(_files_cache, key=lambda k: _files_cache[k][0]))
    return out


def plan_dues(plan, value):
    """The closure's payment plan ('50 · 25 · 25' = booking · production · rafters [· consoles]) as the workspace's gate
    dues in paise: the booking share comes before design, the rest falls due at production, rafter and dispatch."""
    shares = [int(x) for x in re.findall(r'\d+', plan or '')]
    if not shares or sum(shares) != 100 or not value:
        return {}
    gates = ['production', 'rafter', 'dispatch']
    return {g: round(value * shares[i + 1] / 100) for i, g in enumerate(gates) if i + 1 < len(shares)}


def booking_receipt(fields, by, at, files=()):
    """The closure form's booking money as the order's first payment, waiting for the Sales Head then Accounts like any
    payment Sales adds. PDC and cash are management money; the rest goes to the bank."""
    from uuid import uuid4
    b = CLOSURE['booking']
    amount = fields.get(b['amount'])
    if not amount:
        return None
    mode = fields[b['mode']]
    return {'id': str(uuid4()), 'amount': round(float(amount) * 100), 'milestone': b['share'], 'reference': fields[b['reference']],
            'date': fields[b['date']], 'destination': 'management' if mode in b['cashModes'] else 'bank', 'mode': mode, 'note': 'From the closure form',
            'status': 'requested', 'submittedAt': at, 'submittedBy': by, 'source': 'closure', 'files': list(files)}


def open_order(db, deal_id, deal, fields, by, receipt_files=()):
    """A closed deal becomes the CRM's own Sunrooof order (Design Head → measurement → design → Accounts → factory).
    Once per deal; a corrected closure form updates the order while nobody has started on it yet."""
    from uuid import uuid4
    from datetime import datetime, timezone
    row = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1)).first()
    if not row:
        return None
    rev, payload = row
    data = payload.setdefault('sunroof', {})
    orders, notes = data.setdefault('orders', []), data.setdefault('notifications', [])
    oid, at = 'crm-deal-' + deal_id, datetime.now(timezone.utc).isoformat()
    value = round(float(fields.get('Order_Amount') or 0) * 100)
    city = fields.get('Shipping_Address_City') or ''
    o = next((x for x in orders if x['id'] == oid), None)
    imported = next((x for x in orders if x.get('dealId') == deal_id and x['id'] != oid and not x.get('parentId')), None)
    if imported and not o:
        return imported.get('reference')  # the deal already has an order (brought in from Zoho): no second one for the Design Head
    base = {'client': fields.get('Name') or deal.get('Deal_Name') or 'Unnamed', 'phone': fields.get('Mobile') or '', 'email': fields.get('Email') or '',
            'city': city, 'location': city, 'state': fields.get('Shipping_Address_State_Province') or '', 'country': 'India',
            'shippingAddress': ', '.join(str(fields[k]) for k in ('Shipping_Address_Flat_House_No_Building_Apartment', 'Shipping_Address_Street_Address', 'Shipping_Address_City', 'Shipping_Address_Zip_Postal_Code') if fields.get(k)),
            'architect': fields.get('Architect') or '', 'value': value, 'dues': plan_dues(fields.get('Selected_Milestone'), value),
            'site': {k: v for k, v in (('floor', fields.get('Shipping_Floor')), ('map', fields.get('Google_Map_Location')), ('inChargePhone', fields.get('Site_in_charge_Phone'))) if v},
            'dates': {k: v for k, v in (('requiredDispatch', fields.get('Expected_Dispatch_Date')),) if v}}
    booking = booking_receipt(fields, by, at, receipt_files)
    if o:
        if o.get('stage') != 'assignment':
            return o.get('reference')
        o.update(base)
        # A corrected form replaces its own booking payment while nobody has approved it yet.
        o['receipts'] = [r for r in o.get('receipts', []) if not (r.get('source') == 'closure' and r.get('status') == 'requested' and r.get('smApproved') is None)]
        if booking and not any(r.get('source') == 'closure' for r in o['receipts']):
            o['receipts'].append(booking)
        o.setdefault('history', []).append({'at': at, 'by': by, 'text': 'Closure form corrected on the sales sheet'})
    else:
        n = 1 + sum(1 for x in orders if str(x.get('id', '')).startswith('crm-deal-'))
        o = dict(base, id=oid, source='crm-closure', dealId=deal_id, zohoId=None, reference='SR-%04d' % n, stage='assignment', designerId='',
                 models=[{'code': p, 'quantity': 1} for p in (fields.get('Product_Names') or [])] or [{'code': 'Sunrooof', 'quantity': 1}],
                 plan='SM', receipts=[booking] if booking else [], receivedBeforeDesign=0, clientType='normal', projectType='residential', createdAt=at,
                 history=[{'at': at, 'by': by, 'text': 'Order closed on the sales sheet (closure form); waiting for the Design Head to assign a designer'}])
        orders.append(o)
        notes.append({'id': str(uuid4()), 'to': 'dept:design-head', 'orderId': oid, 'reference': o['reference'],
                      'text': 'New order closed by Sales: %s (%s). Assign a designer' % (o['client'], city or 'city not given'), 'at': at, 'read': False})
        del notes[:-1000]
    sales_ids.apply_codes(o, orders, *sales_ids.codes_for(db, deal_id, deal), rev=rev + 1)  # customer → project → order
    o['rev'] = rev + 1
    data['sharedRev'] = data.get('sharedRev', rev)
    moved = db.execute(state.update().where(state.c.id == 1, state.c.rev == rev).values(rev=rev + 1, payload=payload))
    if moved.rowcount != 1:
        raise HTTPException(409, 'Another team saved at the same moment. Save the closure form again.')
    return o['reference']
