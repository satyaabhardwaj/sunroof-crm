"""CRM → Zoho: the outbox and its batches (7 Dec 2026).

What is queued:
  * a stage change on an order that came from Zoho (has zohoId): Orders V2 Order_Status, mapped in zoho_push_map.json;
  * the order closure form, when Sales closes an order here (queue_closure): a new Orders V2 record, without the
    management discount (MAP closure.omit);
  * the bank amount, once an order's bank / management split is set (queue_order_amount);
  * a payment Accounts confirmed: its Payment Milestone's amount received and status (queue_payment), bank money only;
  * a lead's stage move with the answers Zoho's blueprint asks for (sales_sheet, stage_form), its note as a Note (queue_note);
  * a file added on a lead (payment receipt, where the sunroof goes) as an attachment on its Zoho deal (queue_file).
When it goes: in batches at the hours in zoho_push_map.json (every 3 hours, IST; ZOHO_PUSH_EVERY_HOURS=n overrides), so
Zoho API use stays low. Several changes to one record in a batch are merged into one update (the newest value wins).
Straight away (9 Dec 2026, owner): a deal's queued changes go as soon as all three hold together: the order is closed
(closure form saved), its amount approved (the Sales Head marked it Closed in Pipeline disposition) and its amount
finalised (the order's bank / management split is set). See ready() and kick(); ZOHO_PUSH_IMMEDIATE=0 turns it off.
Safe twice over (migration 0020): a run claims its rows and commits the claim before it calls Zoho, so the immediate
send and the scheduled batch never send one row twice; a failed update is retried with back-off, minus any field a newer
change already carries; a create whose answer was lost ('unknown') is first looked for in the mirror and never re-sent
blindly; a run that died mid-send leaves rows 'sending', which the next run takes back after STALE.
Safety: unless the environment says ZOHO_PUSH=live, a batch is only marked "dry_run" with the exact request it would
have sent; nothing reaches Zoho. Abhishek's brief: nothing writes to Zoho without explicit approval.

    python -m backend.zoho_push status        what is queued, what each batch did or would do
    python -m backend.zoho_push run           send (or dry-run) the queue now
    python -m backend.zoho_push check         the connection to Zoho, without writing: signs in, reads every module the
                                              CRM writes to, and shows what the next live batch would send
"""
import json
import os
import sys
import threading
import time
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

from sqlalchemy import text

from . import sunroof_rules as R

IMPORTED_RECEIPT = 'zoho-order-receipt-'  # receipts the Zoho import made from a Payment Milestone: id = this + milestone id
MAP = json.loads((Path(__file__).with_name('zoho_push_map.json')).read_text(encoding='utf-8'))
IST = timezone(timedelta(hours=5, minutes=30))


def live():
    return os.environ.get('ZOHO_PUSH', '').strip().lower() == 'live'


MAX_ATTEMPTS = 5
RETRY_AFTER = timedelta(minutes=15)  # then 30, 60, 120 minutes
STALE = timedelta(minutes=15)  # a row 'sending' this long belongs to a run that died


def batch_hours():
    """The batch hours (IST): ZOHO_PUSH_EVERY_HOURS=n gives every n hours from midnight; else zoho_push_map.json."""
    every = os.environ.get('ZOHO_PUSH_EVERY_HOURS', '').strip()
    if every.isdigit() and 1 <= int(every) <= 24:
        return list(range(0, 24, int(every)))
    return MAP['batch']['hours']


def enqueue(db, module, zoho_id, crm_ref, action, payload, reason):
    db.execute(text("""insert into zoho_outbox (module, zoho_id, crm_ref, action, payload, reason)
                       values (:m, :z, :c, :a, cast(:p as jsonb), :r)"""),
               {'m': module, 'z': zoho_id, 'c': crm_ref, 'a': action, 'p': json.dumps(payload), 'r': reason})


def queue_stage_changes(db, before_orders, after_orders, by=''):
    """Called inside the same transaction as the save: every Zoho order whose journey stage moved is queued."""
    before = {o['id']: o for o in before_orders}
    for o in after_orders:
        if not o.get('zohoId') or o['id'] not in before:
            continue
        old, new = R.journey(before[o['id']])['key'], R.journey(o)['key']
        if old == new:
            continue
        value = MAP['stages'].get(new)
        if value:
            enqueue(db, MAP['module'], str(o['zohoId']), o['id'], 'update', {MAP['field']: value},
                    'Stage %s → %s%s' % (old, new, (' by ' + by) if by else ''))


def queue_note(db, deal_id, note, reason):
    """A note asked on a stage move (Zoho's blueprint) becomes a Note on the deal in Zoho."""
    enqueue(db, 'Notes', None, deal_id, 'create', {'Note_Content': note, 'Parent_Id': {'module': {'api_name': 'Deals'}, 'id': str(deal_id)}}, reason)


def closure_payload(fields):
    """The closure form as Zoho gets it: bank money only, so the fields in MAP closure.omit (the management discount)
    never leave the CRM."""
    return {k: v for k, v in fields.items() if k not in MAP['closure']['omit']}


def queue_closure(db, crm_ref, fields, deal_id=None):
    """The order closure form filled in the CRM becomes a new Orders V2 record in Zoho (fields = Zoho api names)."""
    payload = closure_payload(fields)
    if deal_id:
        payload.setdefault('Deal_Name', {'id': str(deal_id)})
    enqueue(db, 'Orders_V2', None, crm_ref, 'create', payload, 'Order closure form')


def queue_order_amount(db, order, by=''):
    """Once an order's bank / management split is set, Zoho's order amount is the bank part (with GST), never the
    management part. Only for orders Zoho already has (zohoId). Returns whether anything was queued."""
    s, zid = R.split(order), order.get('zohoId')
    if not s or not zid:
        return False
    cfg = MAP['orderAmount']
    enqueue(db, cfg['module'], str(zid), order['id'], 'update', {cfg['field']: s['bank'] / 100},
            'Bank amount set%s' % ((' by ' + by) if by else ''))
    return True


def queue_payment(db, order, receipt, by=''):
    """A payment Accounts confirmed updates the order's Zoho Payment Milestone for that share: amount received, status,
    date, reference, mode, confirmed. Bank money only: a management receipt is never sent. The mirror's milestone is
    updated in the same transaction, so two payments confirmed before one batch add up instead of overwriting.
    Returns the Zoho milestone id, or None when there is nothing to send (management money, no Zoho order or milestone)."""
    cfg = MAP['payments']
    if receipt.get('destination') != 'bank' or not order.get('zohoId'):
        return None
    rows = db.execute(text("select id, data from zoho_records where module = :m and data->:l->>'id' = :o order by id"),
                      {'m': cfg['module'], 'l': cfg['orderLookup'], 'o': str(order['zohoId'])}).fetchall()
    # A payment brought in from Zoho (scripts/sunrooof_zoho_import.py) names its own milestone, and Zoho already counts
    # its amount: confirming it only marks that milestone confirmed. A payment added in the CRM is found by its share.
    rid = str(receipt.get('id') or '')
    imported = rid.startswith(IMPORTED_RECEIPT)
    if imported:
        hit = next((r for r in rows if r.id == rid[len(IMPORTED_RECEIPT):]), None)
    else:
        names = [n.casefold() for n in cfg['shares'].get(receipt.get('milestone') or '', [])]
        hit = next((r for r in rows if (r.data.get(cfg['milestoneField']) or '').casefold().replace('_', ' ') in names), None)
    if not hit:
        return None
    f = cfg['fields']
    received = round(float(hit.data.get(f['received']) or 0) + (0 if imported else receipt['amount'] / 100), 2)
    owed = float(hit.data.get(cfg['owedField']) or 0)
    payload = {f['received']: received, f['status']: cfg['status']['full' if owed and received >= owed else 'part'], f['confirmed']: True}
    if receipt.get('date'):
        payload[f['date']] = receipt['date']
    if receipt.get('reference'):
        payload[f['reference']] = receipt['reference']
    if cfg['modes'].get(receipt.get('mode') or ''):
        payload[f['mode']] = cfg['modes'][receipt['mode']]
    db.execute(text("update zoho_records set data = data || cast(:p as jsonb) where module = :m and id = :i"),
               {'p': json.dumps(payload), 'm': cfg['module'], 'i': hit.id})
    enqueue(db, cfg['module'], hit.id, order['id'], 'update', payload,
            'Payment %s confirmed by Accounts%s' % (receipt.get('reference') or '', (' (' + by + ')') if by else ''))
    return hit.id


def due_slot(last_batch, now=None):
    """The newest batch hour that has passed since the last batch (None when nothing is due)."""
    now = (now or datetime.now(timezone.utc)).astimezone(IST)
    slots = [now.replace(hour=h, minute=0, second=0, microsecond=0) for h in batch_hours()]
    slots += [s - timedelta(days=1) for s in slots]
    passed = sorted(s for s in slots if s <= now)
    if not passed:
        return None
    slot = passed[-1]
    return slot if (last_batch is None or last_batch.astimezone(IST) < slot) else None


def next_slot(now=None):
    """When the next scheduled batch goes."""
    now = (now or datetime.now(timezone.utc)).astimezone(IST)
    days = [now.replace(hour=h, minute=0, second=0, microsecond=0) + timedelta(days=d) for d in (0, 1) for h in batch_hours()]
    return min(s for s in days if s > now)


def merged(rows):
    """One request per record: updates to the same Zoho id are merged in order; creates stay one each."""
    out, by_key = [], {}
    for r in rows:
        key = (r['module'], r['action'], r['zoho_id'] if r['action'] == 'update' else 'new:%s' % r['id'])
        if key in by_key:
            by_key[key]['payload'].update(r['payload'])
            by_key[key]['ids'].append(r['id'])
        else:
            by_key[key] = {'module': r['module'], 'action': r['action'], 'zoho_id': r['zoho_id'], 'crm_ref': r.get('crm_ref'),
                           'payload': dict(r['payload']), 'ids': [r['id']]}
            out.append(by_key[key])
    return out


ATTACH = 'attach'  # a file on a lead (backend/sales_files.py) as an attachment on its Zoho record
_file_reader = None


def set_file_reader(read):
    """read(file id) → (name, content type, bytes) or None: how a batch gets a lead's file from the CRM's storage."""
    global _file_reader
    _file_reader = read


def queue_file(db, deal_id, file_id, name, kind, by):
    """A file added on a lead goes to Zoho as an attachment on the deal (Zoho's closure asks for the payment receipt)."""
    enqueue(db, 'Deals', deal_id, deal_id, ATTACH, {'file': file_id, 'name': name, 'kind': kind}, 'File (%s) added by %s' % (kind, by))


def _call(req):
    """Zoho's JSON answer, or what went wrong. lost=True when no answer came back (timeout, network, unreadable): Zoho may
    have done it, so a create is never sent again before the mirror is checked (outcome())."""
    import urllib.request
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as e:
        return {'error': e.code, 'body': e.read()[:2000].decode('utf-8', 'replace'), 'lost': e.code >= 500}
    except Exception as e:  # noqa: BLE001 — timeout, network, bad JSON
        return {'error': type(e).__name__, 'body': str(e)[:500], 'lost': True}


RETRYABLE = {'INTERNAL_ERROR', 'RATE_LIMIT_EXCEEDED', 'TOO_MANY_REQUESTS', 'LIMIT_EXCEEDED', 'INVALID_TOKEN'}


def outcome(action, row):
    """What Zoho's answer for one record means: 'sent'; 'retry' (Zoho said no for a passing reason, or an update's answer
    was lost: sending the same values again is harmless); 'unknown' (a create's answer was lost); 'failed' (Zoho refused
    the data: a person must look)."""
    if isinstance(row, dict) and row.get('status') == 'success':
        return 'sent'
    row = row if isinstance(row, dict) else {}
    if row.get('lost'):
        return 'retry' if action == 'update' else 'unknown'
    if row.get('error') in (429, 401) or str(row.get('code') or '') in RETRYABLE:
        return 'retry'
    return 'failed'


def _attach(z, q):
    """One file to a Zoho record's Attachments (multipart upload)."""
    import urllib.request
    import uuid
    found = _file_reader(q['payload']['file']) if _file_reader else None
    if not found:
        return {'error': 'missing', 'body': 'The file is no longer in the CRM.'}
    name, ctype, data = found
    edge = uuid.uuid4().hex
    body = (('--%s\r\nContent-Disposition: form-data; name="file"; filename="%s"\r\nContent-Type: %s\r\n\r\n'
             % (edge, name.replace('"', ''), ctype)).encode() + data + ('\r\n--%s--\r\n' % edge).encode())
    req = urllib.request.Request('%s%s/%s/Attachments' % (z.base, q['module'], q['zoho_id']), data=body, method='POST',
                                 headers={'Authorization': 'Zoho-oauthtoken ' + z.c.access_token(z.config),
                                          'Content-Type': 'multipart/form-data; boundary=' + edge})
    answer = _call(req)
    rows = answer.get('data') or [answer]
    return rows[0]


def send(requests):
    """Live only: PUT updates / POST creates to Zoho, 100 records a call; files one by one to the record's Attachments.
    Returns {outbox id: (outcome, response)} (outcome(): sent, retry, unknown, failed)."""
    from .zoho_mirror import Zoho
    import urllib.request
    z, results = Zoho(), {}
    for q in (q for q in requests if q['action'] == ATTACH):
        row = _attach(z, q)
        for oid in q['ids']:
            results[oid] = (outcome('create', row), row)  # an upload is a create: a lost answer is never re-sent blindly
    for (module, action) in sorted({(q['module'], q['action']) for q in requests if q['action'] != ATTACH}):
        group = [q for q in requests if q['module'] == module and q['action'] == action]
        for i in range(0, len(group), 100):
            part = group[i:i + 100]
            body = {'data': [dict(q['payload'], **({'id': q['zoho_id']} if action == 'update' else {})) for q in part]}
            req = urllib.request.Request(z.base + module, data=json.dumps(body).encode(), method='PUT' if action == 'update' else 'POST',
                                         headers={'Authorization': 'Zoho-oauthtoken ' + z.c.access_token(z.config), 'Content-Type': 'application/json'})
            answer = _call(req)
            rows = answer.get('data') or []
            rows = rows + [answer] * (len(part) - len(rows))  # a short answer leaves no row queued for a second send
            for q, row in zip(part, rows):
                for oid in q['ids']:
                    results[oid] = (outcome(action, row), row)
    return results


def created_id(response):
    """The new record's id in Zoho's answer to a create ({'status': 'success', 'details': {'id': ...}}), else None."""
    if isinstance(response, dict) and response.get('status') == 'success':
        return str((response.get('details') or {}).get('id') or '') or None
    return None


def link_order(db, crm_ref, zoho_id):
    """A closure's Orders V2 record now exists in Zoho: keep its id on the outbox rows, the closure and the CRM's own order
    (crm-deal-<deal id>), so later stage changes on that order are queued for the right Zoho record."""
    # What still waits for this order now goes to the record Zoho made: a create queued meanwhile (a corrected closure form)
    # becomes an update of it, never a second order.
    db.execute(text("""update zoho_outbox set zoho_id = :z, action = case when status in ('queued', 'failed') then 'update' else action end
                       where module = 'Orders_V2' and crm_ref = :r and zoho_id is null and status in ('queued', 'failed')"""), {'z': zoho_id, 'r': crm_ref})
    db.execute(text("update zoho_outbox set zoho_id = :z where module = 'Orders_V2' and crm_ref = :r and zoho_id is null"), {'z': zoho_id, 'r': crm_ref})
    db.execute(text("update sales_closures set zoho_order_id = :z, linked_at = now() where deal_id = :r"), {'z': zoho_id, 'r': crm_ref})
    from .models import state
    from sqlalchemy import select
    row = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1).with_for_update()).first()
    if not row:
        return False
    rev, payload = row
    data = payload.get('sunroof') or {}
    o = next((x for x in data.get('orders') or [] if x.get('id') == 'crm-deal-' + crm_ref or (x.get('dealId') == crm_ref and not x.get('parentId'))), None)
    if not o or o.get('zohoId'):
        return False  # never re-point an order that already has its Zoho record
    o['zohoId'] = zoho_id
    o.setdefault('history', []).append({'at': datetime.now(timezone.utc).isoformat(), 'by': 'zoho-sync',
                                        'text': 'Created in Zoho as Orders V2 record ' + zoho_id + '; stage changes now go to it'})
    queue_order_amount(db, o, 'zoho-sync')  # a split set before Zoho had the order: its bank amount goes now
    o['rev'] = rev + 1
    db.execute(state.update().where(state.c.id == 1).values(rev=rev + 1, payload=payload))
    return True


CRM_DEAL = 'crm-'  # a client added in the CRM (POST /api/sales/leads) is kept under this id until Zoho has made its Deal
DEAL_LOOKUPS = ('Deal_Name', 'Parent_Id', 'Opportunity')  # how a queued order, note or quote room names its deal


def waits_for_deal(q):
    """A request that names a CRM-made deal Zoho has not created yet (an update to it, or an order whose Deal_Name is it)
    stays queued until that deal is linked: sent now, Zoho would refuse the id."""
    named = [q['payload'].get(k) for k in DEAL_LOOKUPS]
    return str(q.get('zoho_id') or '').startswith(CRM_DEAL) or any(isinstance(d, dict) and str(d.get('id') or '').startswith(CRM_DEAL) for d in named)


def link_deal(db, crm_id, zoho_id):
    """Zoho made the Deal for a client added in the CRM: from now on the CRM knows it by Zoho's id, everywhere it was
    kept (the mirror, the Sales Head's marks, the closure, the CRM order, and what is still queued), so the next pull
    updates the same row instead of adding a second one."""
    p = {'c': crm_id, 'z': zoho_id}
    if db.execute(text("select 1 from zoho_records where module = 'Deals' and id = :z"), p).first():
        db.execute(text("delete from zoho_records where module = 'Deals' and id = :c"), p)  # a pull got there first
    else:
        db.execute(text("""update zoho_records set id = :z, data = jsonb_set(data, '{id}', to_jsonb(cast(:z as text)))
                           where module = 'Deals' and id = :c"""), p)
    for table in ('sales_marks', 'sales_closures', 'sales_deal_forms', 'sales_events', 'sales_deal_files', 'crm_projects', 'sales_changes'):  # files keep their stored path
        db.execute(text('update %s set deal_id = :z where deal_id = :c' % table), p)
    db.execute(text("update zoho_outbox set zoho_id = :z where zoho_id = :c"), p)
    db.execute(text("update zoho_outbox set crm_ref = :z where crm_ref = :c"), p)
    for key in DEAL_LOOKUPS:  # what still waits names the deal by Zoho's id now
        db.execute(text("update zoho_outbox set payload = jsonb_set(payload, cast(:path as text[]), to_jsonb(cast(:z as text))) "
                        "where status in ('queued', 'sending', 'failed') and payload->:k->>'id' = :c"), dict(p, k=key, path='{%s,id}' % key))
    from .models import state
    from sqlalchemy import select
    row = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1).with_for_update()).first()
    if not row:
        return
    rev, payload = row
    orders = [o for o in (payload.get('sunroof') or {}).get('orders') or [] if o.get('dealId') == crm_id]
    for o in orders:
        o['dealId'] = zoho_id
        o.setdefault('history', []).append({'at': datetime.now(timezone.utc).isoformat(), 'by': 'zoho-sync',
                                            'text': 'Client created in Zoho as Deal ' + zoho_id})
        o['rev'] = rev + 1
    if orders:
        db.execute(state.update().where(state.c.id == 1).values(rev=rev + 1, payload=payload))


CLOSED = 'Closed'  # the Sales Head's Pipeline disposition that approves a closure and its amount


def deal_refs(db, deal_id):
    """Every crm_ref a deal's queued changes carry: the deal, its CRM order (crm-deal-<deal>) and any order made for it."""
    from .models import state
    from sqlalchemy import select
    refs = {str(deal_id), 'crm-deal-' + str(deal_id)}
    payload = db.execute(select(state.c.payload).where(state.c.id == 1)).scalar() or {}
    refs |= {o['id'] for o in (payload.get('sunroof') or {}).get('orders') or [] if o.get('dealId') == deal_id}
    return sorted(refs)


def deal_order(db, deal_id):
    from .models import state
    from sqlalchemy import select
    payload = db.execute(select(state.c.payload).where(state.c.id == 1)).scalar() or {}
    orders = (payload.get('sunroof') or {}).get('orders') or []
    return next((o for o in orders if o.get('id') == 'crm-deal-' + str(deal_id)), None) or next(
        (o for o in orders if o.get('dealId') == deal_id and not o.get('parentId')), None)


def qualifies(closed, disposition, order):
    """The three conditions for an immediate writeback, all at once: the order is closed (its closure form saved), the
    amount approved (the Sales Head marked it Closed in Pipeline disposition) and the amount finalised (the order's
    bank / management split is set, so the bank amount Zoho gets is known)."""
    return bool(closed) and disposition == CLOSED and bool(order and R.split(order))


def ready(db, deal_id):
    closed = db.execute(text('select 1 from sales_closures where deal_id = :d'), {'d': deal_id}).first()
    disposition = db.execute(text('select pipeline_disposition from sales_marks where deal_id = :d'), {'d': deal_id}).scalar()
    return qualifies(closed, disposition, deal_order(db, deal_id))


def take_back_stale(db):
    """Rows a run claimed and never answered for (the server stopped mid-send): an update is tried again (same values,
    harmless), a create becomes 'unknown' (Zoho may have made it)."""
    db.execute(text("""update zoho_outbox set status = case when action = 'update' then 'queued' else 'unknown' end, claim_id = null
                       where status = 'sending' and claimed_at < now() - make_interval(secs => :s)"""), {'s': STALE.total_seconds()})


def reconcile_unknown(db):
    """A closure order whose create answer was lost: when the mirror shows the Orders V2 record Zoho made for that deal,
    it counts as sent and is linked. Anything else 'unknown' waits for a person: never created twice."""
    rows = db.execute(text("select id, crm_ref from zoho_outbox where status = 'unknown' and module = 'Orders_V2' and action = 'create'")).all()
    for r in rows:
        zid = db.execute(text("""select id from zoho_records where module = 'Orders_V2'
                                 and (data->'Opportunity'->>'id' = :d or data->'Deal_Name'->>'id' = :d)
                                 order by modified_time desc nulls last limit 1"""), {'d': r.crm_ref}).scalar()
        if zid:
            db.execute(text("update zoho_outbox set status = 'sent', response = cast(:r as jsonb), batch_at = now() where id = :i"),
                       {'r': json.dumps({'matched_in_mirror': zid}), 'i': r.id})
            link_order(db, r.crm_ref, zid)


def claim(engine, refs=None):
    """Take what is due (queued, or failed and due again), optionally only these crm_refs, and commit the claim before
    anything is sent: a second run (the immediate send, another server's clock) skips claimed rows. A retried update
    drops the fields a newer change to the same record carries, so an old value never lands after a new one."""
    cid = uuid.uuid4().hex
    with engine.begin() as db:
        take_back_stale(db)
        reconcile_unknown(db)
        where, params = "(status = 'queued' or (status = 'failed' and next_try_at <= now()))", {}
        if refs is not None:
            where, params = where + ' and crm_ref = any(:refs)', {'refs': list(refs)}
        # A create waits while another create for the same thing is in flight, unanswered or done (a corrected closure form
        # sent before Zoho's id is known would make a second order); link_order turns it into an update of that record.
        where += """ and not (action = 'create' and exists (select 1 from zoho_outbox o where o.module = zoho_outbox.module
                     and o.crm_ref = zoho_outbox.crm_ref and o.action = 'create' and o.id <> zoho_outbox.id
                     and o.status in ('sending', 'unknown', 'sent')))"""
        rows = [dict(r._mapping) for r in db.execute(text(
            'select id, module, zoho_id, crm_ref, action, payload, reason, attempts from zoho_outbox where ' + where
            + ' order by id for update skip locked'), params)]
        keep = []
        for r in rows:
            if r['attempts'] and r['action'] == 'update':
                newer = db.execute(text("""select payload from zoho_outbox where module = :m and zoho_id = :z and id > :i
                                           and status in ('queued', 'sending', 'sent')"""), {'m': r['module'], 'z': r['zoho_id'], 'i': r['id']}).scalars().all()
                covered = set().union(*map(set, newer)) if newer else set()
                left = {k: v for k, v in r['payload'].items() if k not in covered}
                if not left:
                    db.execute(text("update zoho_outbox set status = 'superseded', next_try_at = null where id = :i"), {'i': r['id']})
                    continue
                if left != r['payload']:
                    db.execute(text('update zoho_outbox set payload = cast(:p as jsonb) where id = :i'), {'p': json.dumps(left), 'i': r['id']})
                    r['payload'] = left
            keep.append(r)
        if keep:
            db.execute(text("""update zoho_outbox set status = 'sending', claim_id = :c, claimed_at = now(), attempts = attempts + 1
                               where id = any(:ids)"""), {'c': cid, 'ids': [r['id'] for r in keep]})
            for r in keep:
                r['attempts'] += 1
    return cid, keep


def _record(engine, cid, requests, results, attempts):
    """Keep Zoho's answer on each claimed row (only rows this run still holds) and link what Zoho created."""
    linked = []
    with engine.begin() as db:
        for oid, (what, response) in results.items():
            n = attempts.get(oid, 1)
            status, retry_at = {'sent': ('sent', None), 'unknown': ('unknown', None), 'failed': ('failed', None)}.get(what, ('failed', 'later'))
            if retry_at and n >= MAX_ATTEMPTS:
                retry_at = None  # tried enough: a person looks
            db.execute(text("""update zoho_outbox set status = :s, response = cast(:r as jsonb), batch_at = now(), claim_id = null,
                               next_try_at = case when :later then now() + make_interval(secs => :wait) else null end
                               where id = :i and claim_id = :c"""),
                       {'s': status, 'r': json.dumps(response), 'i': oid, 'c': cid, 'later': bool(retry_at),
                        'wait': RETRY_AFTER.total_seconds() * 2 ** (n - 1)})
        for q in requests:
            new_id = created_id(results.get(q['ids'][0], (None, None))[1]) if q['action'] == 'create' else None
            if not (new_id and q.get('crm_ref')):
                continue
            if q['module'] == 'Deals' and str(q['crm_ref']).startswith(CRM_DEAL):
                link_deal(db, q['crm_ref'], new_id)
                linked.append(new_id)
            elif q['module'] == 'Orders_V2' and link_order(db, q['crm_ref'], new_id):
                linked.append(q['crm_ref'])
    return linked


def _release(engine, cid, ids):
    """Claimed rows that must wait (they name a deal Zoho has not made yet): back to the queue, the try not counted."""
    if ids:
        with engine.begin() as db:
            db.execute(text("""update zoho_outbox set status = 'queued', claim_id = null, attempts = greatest(attempts - 1, 0)
                               where id = any(:ids) and claim_id = :c"""), {'ids': list(ids), 'c': cid})


def process(engine, cid, rows, _send=None):
    """Send (or dry-run) the claimed rows. Live: new Deals first, so what names a CRM-made deal goes with Zoho's id;
    whatever still names a deal Zoho has not made goes back to the queue."""
    if not rows:
        return {'sent': 0, 'dry_run': not live()}
    if not live() and _send is None:
        requests = merged(rows)
        with engine.begin() as db:
            for q in requests:
                would = {'method': 'PUT' if q['action'] == 'update' else 'POST', 'module': q['module'],
                         'body': dict(q['payload'], **({'id': q['zoho_id']} if q['action'] == 'update' else {})), 'merged_rows': q['ids']}
                db.execute(text("""update zoho_outbox set status = 'dry_run', response = cast(:r as jsonb), batch_at = now(), claim_id = null
                                   where id = any(:ids) and claim_id = :c"""), {'r': json.dumps({'would_send': would}), 'ids': q['ids'], 'c': cid})
        return {'sent': len(requests), 'dry_run': True}
    send_ = _send or send
    attempts = {r['id']: r['attempts'] for r in rows}
    first = [q for q in merged(rows) if q['module'] == 'Deals' and q['action'] == 'create']
    linked = _record(engine, cid, first, send_(first), attempts) if first else []
    done = {i for q in first for i in q['ids']}
    with engine.connect() as db:  # linking may have rewritten what the rest names (Zoho's deal id)
        rest_rows = [dict(r._mapping) for r in db.execute(text(
            "select id, module, zoho_id, crm_ref, action, payload, reason from zoho_outbox where claim_id = :c and status = 'sending' order by id"), {'c': cid})
            if r.id not in done]
    rest = merged(rest_rows)
    _release(engine, cid, [i for q in rest if waits_for_deal(q) for i in q['ids']])
    go = [q for q in rest if not waits_for_deal(q)]
    linked += _record(engine, cid, go, send_(go), attempts) if go else []
    return {'sent': len(first) + len(go), 'dry_run': False, 'linked': len(linked)}


def run_batch(engine, force=False, refs=None, _send=None):
    """The scheduled batch: everything due, once per slot. Without force, only when a batch hour has passed; the slot is
    taken by inserting it into zoho_push_runs, so two clocks never run the same slot."""
    slot = None
    if not force:
        with engine.connect() as db:
            slot = due_slot(db.execute(text('select max(slot) from zoho_push_runs')).scalar())
        if not slot:
            return None
        with engine.begin() as db:
            if not db.execute(text('insert into zoho_push_runs (slot) values (:s) on conflict do nothing returning slot'), {'s': slot}).first():
                return None
    cid, rows = claim(engine, refs)
    result = process(engine, cid, rows, _send)
    if slot:
        with engine.begin() as db:
            db.execute(text('update zoho_push_runs set result = cast(:r as jsonb) where slot = :s'), {'r': json.dumps(result), 's': slot})
    return result


def send_now(engine, deal_id, _send=None):
    """The immediate writeback: when the deal qualifies (ready()), its own queued changes go now; otherwise nothing.
    Returns the run's result, or None when the deal does not qualify or the immediate send is off."""
    if os.environ.get('ZOHO_PUSH_IMMEDIATE', '1') == '0' or not deal_id:
        return None
    with engine.connect() as db:
        if not ready(db, deal_id):
            return None
        refs = deal_refs(db, deal_id)
    cid, rows = claim(engine, refs)
    result = process(engine, cid, rows, _send)
    if result.get('linked'):  # Zoho made the order: what was queued for it while linking (its bank amount) goes too
        cid, rows = claim(engine, refs)
        process(engine, cid, rows, _send)
    return result


def kick(engine, deal_id):
    """Called after a save commits, by every path that can make a deal qualify (closure form, the Sales Head's mark,
    the money split, a history recover, a link from Zoho). Runs beside the request so the user never waits on Zoho."""
    def go():
        try:
            send_now(engine, deal_id)
        except Exception as e:  # noqa: BLE001 — the scheduled batch picks up whatever this could not send
            print('zoho_push immediate:', type(e).__name__, e, file=sys.stderr)
    if os.environ.get('ZOHO_PUSH_IMMEDIATE_SYNC') == '1':
        go()
    else:
        threading.Thread(target=go, name='zoho-push-now', daemon=True).start()


def deal_status(engine, deal_id):
    """What became of a deal's changes, for the screen: confirmed by Zoho only when Zoho answered success."""
    with engine.connect() as db:
        refs = deal_refs(db, deal_id)
        rows = db.execute(text("""select id, module, action, status, reason, queued_at, batch_at, next_try_at, attempts,
                                         response->>'code' as code, response->>'message' as message
                                  from zoho_outbox where crm_ref = any(:r) order by id desc limit 50"""), {'r': refs}).mappings().all()
        is_ready = ready(db, deal_id)
        nxt = next_slot()
    return {'mode': 'live' if live() else 'dry_run', 'ready': is_ready, 'nextBatch': nxt.isoformat() if nxt else None,
            'rows': [dict(r, queued_at=r['queued_at'].isoformat(), batch_at=r['batch_at'] and r['batch_at'].isoformat(),
                          next_try_at=r['next_try_at'] and r['next_try_at'].isoformat()) for r in rows]}


def start_clock(engine):
    """Local server: look once a minute whether a batch hour has passed. (A hosted server needs a scheduled call instead.)"""
    if os.environ.get('ZOHO_PUSH_CLOCK', '1') == '0':
        return

    def loop():
        while True:
            try:
                run_batch(engine)
            except Exception as e:  # the clock must never take the server down; the next minute retries
                print('zoho_push clock:', type(e).__name__, e, file=sys.stderr)
            time.sleep(60)
    threading.Thread(target=loop, name='zoho-push-clock', daemon=True).start()


def status(engine):
    with engine.connect() as db:
        for r in db.execute(text("""select status, count(*), min(queued_at), max(batch_at) from zoho_outbox
                                    where crm_ref <> '-' group by status order by status""")):
            print('%-8s %5d  first queued %s  last batch %s' % tuple(r))
        print('mode:', 'LIVE (writes to Zoho)' if live() else 'dry run (nothing is sent to Zoho)', '· batches at', batch_hours(), 'IST')


WRITES_TO = ('Deals', 'Notes', MAP['module'], MAP['orderAmount']['module'], MAP['payments']['module'])


def check(engine, out=print):
    """Proves the Zoho connection end to end with GETs only, and previews the next live batch (nothing is claimed,
    marked or sent). Returns True when every module the CRM writes to could be read."""
    from .zoho_mirror import Zoho
    z, ok = Zoho(), True
    for module in dict.fromkeys(WRITES_TO):
        status, payload = z.get(module, {'fields': 'id', 'per_page': 1})
        fine = status in (200, 204)
        ok &= fine
        out('%-20s %s' % (module, 'reachable' if fine else 'NOT reachable (%s: %s)' % (status, str(payload)[:120])))
    with engine.connect() as db:
        rows = [dict(r._mapping) for r in db.execute(text(
            "select id, module, zoho_id, crm_ref, action, payload, reason from zoho_outbox where status = 'queued' order by id"))]
    requests = merged(rows)
    out('')
    out('Next live batch: %d request(s) from %d queued change(s); %d wait for a deal Zoho has not made yet.'
        % (len(requests), len(rows), sum(1 for q in requests if waits_for_deal(q))))
    for q in requests[:20]:
        out('  %-6s %-18s %-22s %s' % ('PUT' if q['action'] == 'update' else 'POST', q['module'], q['zoho_id'] or '(new)', json.dumps(q['payload'], ensure_ascii=False)[:90]))
    out('')
    out('Mode: %s. Live writing needs ZOHO_PUSH=live and a Zoho key with write permission (ZohoCRM.modules.ALL);'
        ' the reads above do not prove write permission.' % ('LIVE' if live() else 'dry run, nothing is sent'))
    return ok


def main(argv=None):
    from sqlalchemy import create_engine
    from .zoho_mirror import database_url
    engine = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
    cmd = (argv or sys.argv[1:] or ['status'])[0]
    if cmd == 'check':
        sys.exit(0 if check(engine) else 1)
    if cmd == 'run':
        print(run_batch(engine, force=True))
    status(engine)


if __name__ == '__main__':
    main()
