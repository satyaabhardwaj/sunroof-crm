"""CRM → Zoho: the outbox and its batches (7 Dec 2026).

What is queued:
  * a stage change on an order that came from Zoho (has zohoId): Orders V2 Order_Status, mapped in zoho_push_map.json;
  * the order closure form, when Sales closes an order here (queue_closure): a new Orders V2 record, without the
    management discount (MAP closure.omit);
  * the bank amount, once an order's bank / management split is set (queue_order_amount);
  * a payment Accounts confirmed: its Payment Milestone's amount received and status (queue_payment), bank money only;
  * a lead's stage move with the answers Zoho's blueprint asks for (sales_sheet, stage_form), its note as a Note (queue_note);
  * a file added on a lead (payment receipt, where the sunroof goes) as an attachment on its Zoho deal (queue_file).
When it goes: in batches at the hours in zoho_push_map.json (every 3 hours, IST), so Zoho API use stays low. Several
changes to one record in a batch are merged into one update (the newest value wins).
Safety: unless the environment says ZOHO_PUSH=live, a batch is only marked "dry_run" with the exact request it would
have sent; nothing reaches Zoho. Abhishek's brief: nothing writes to Zoho without explicit approval.

    python -m backend.zoho_push status        what is queued, what each batch did or would do
    python -m backend.zoho_push run           send (or dry-run) the queue now
"""
import json
import os
import sys
import threading
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path

from sqlalchemy import text

from . import sunroof_rules as R

IMPORTED_RECEIPT = 'zoho-order-receipt-'  # receipts the Zoho import made from a Payment Milestone: id = this + milestone id
MAP = json.loads((Path(__file__).with_name('zoho_push_map.json')).read_text(encoding='utf-8'))
IST = timezone(timedelta(hours=5, minutes=30))


def live():
    return os.environ.get('ZOHO_PUSH', '').strip().lower() == 'live'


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
    slots = [now.replace(hour=h, minute=0, second=0, microsecond=0) for h in MAP['batch']['hours']]
    slots += [s - timedelta(days=1) for s in slots]
    passed = sorted(s for s in slots if s <= now)
    if not passed:
        return None
    slot = passed[-1]
    return slot if (last_batch is None or last_batch.astimezone(IST) < slot) else None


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
    """Zoho's JSON answer, or what went wrong. Any failure marks the request failed: Zoho may have it already, never resend."""
    import urllib.request
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as e:
        return {'error': e.code, 'body': e.read()[:2000].decode('utf-8', 'replace')}
    except Exception as e:  # noqa: BLE001 — timeout, network, bad JSON
        return {'error': type(e).__name__, 'body': str(e)[:500]}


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
    Returns {outbox id: (status, response)}."""
    from .zoho_mirror import Zoho
    import urllib.request
    z, results = Zoho(), {}
    for q in (q for q in requests if q['action'] == ATTACH):
        row = _attach(z, q)
        ok = isinstance(row, dict) and row.get('status') == 'success'
        for oid in q['ids']:
            results[oid] = ('sent' if ok else 'failed', row)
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
                ok = isinstance(row, dict) and row.get('status') == 'success'
                for oid in q['ids']:
                    results[oid] = ('sent' if ok else 'failed', row)
    return results


def created_id(response):
    """The new record's id in Zoho's answer to a create ({'status': 'success', 'details': {'id': ...}}), else None."""
    if isinstance(response, dict) and response.get('status') == 'success':
        return str((response.get('details') or {}).get('id') or '') or None
    return None


def link_order(db, crm_ref, zoho_id):
    """A closure's Orders V2 record now exists in Zoho: keep its id on the outbox rows, the closure and the CRM's own order
    (crm-deal-<deal id>), so later stage changes on that order are queued for the right Zoho record."""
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
    for table in ('sales_marks', 'sales_closures', 'sales_deal_forms', 'sales_events', 'sales_deal_files'):  # files keep their stored path
        db.execute(text('update %s set deal_id = :z where deal_id = :c' % table), p)
    db.execute(text("update zoho_outbox set zoho_id = :z where zoho_id = :c"), p)
    db.execute(text("update zoho_outbox set crm_ref = :z where crm_ref = :c"), p)
    for key in DEAL_LOOKUPS:  # what still waits names the deal by Zoho's id now
        db.execute(text("update zoho_outbox set payload = jsonb_set(payload, cast(:path as text[]), to_jsonb(cast(:z as text))) "
                        "where status = 'queued' and payload->:k->>'id' = :c"), dict(p, k=key, path='{%s,id}' % key))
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


def _send_and_link(db, requests):
    """Send live, keep each answer on its outbox rows, then link what Zoho created (CRM-made deals, closure orders)."""
    results = send(requests)
    for oid, (status, response) in results.items():
        db.execute(text("update zoho_outbox set status = :s, response = cast(:r as jsonb), batch_at = now() where id = :i"),
                   {'s': status, 'r': json.dumps(response), 'i': oid})
    linked = 0
    for q in requests:
        new_id = created_id(results.get(q['ids'][0], (None, None))[1]) if q['action'] == 'create' else None
        if not (new_id and q.get('crm_ref')):
            continue
        if q['module'] == 'Deals' and str(q['crm_ref']).startswith(CRM_DEAL):
            link_deal(db, q['crm_ref'], new_id)
            linked += 1
        elif q['module'] == 'Orders_V2':
            linked += link_order(db, q['crm_ref'], new_id)
    return linked


def _queued(db):
    return [dict(r._mapping) for r in db.execute(text(
        "select id, module, zoho_id, crm_ref, action, payload, reason from zoho_outbox where status = 'queued' order by id for update skip locked"))]


def run_batch(engine, force=False):
    """Send (or dry-run) everything queued. Without force, only when a batch hour has passed since the last batch.
    Live: new Deals go first, so what names a CRM-made deal is sent with Zoho's id in the same batch; whatever still
    names a deal Zoho has not made (its create failed) stays queued."""
    with engine.begin() as db:
        last = db.execute(text("select max(batch_at) from zoho_outbox where status <> 'queued'")).scalar()
        slot = due_slot(last)
        if not (force or slot):
            return None
        rows = _queued(db)
        if not rows:
            # Still mark the slot as done, so an empty slot is not retried every minute.
            db.execute(text("insert into zoho_outbox (module, crm_ref, action, payload, reason, batch_at, status) values ('-', '-', 'update', '{}'::jsonb, 'empty batch', now(), 'dry_run')"))
            return {'sent': 0, 'dry_run': True}
        if live():
            first = [q for q in merged(rows) if q['module'] == 'Deals' and q['action'] == 'create']
            linked = _send_and_link(db, first) if first else 0
            rest = [q for q in merged(_queued(db)) if not waits_for_deal(q)]
            linked += _send_and_link(db, rest) if rest else 0
            return {'sent': len(first) + len(rest), 'dry_run': False, 'linked': linked}
        requests = merged(rows)
        for q in requests:
            would = {'method': 'PUT' if q['action'] == 'update' else 'POST', 'module': q['module'],
                     'body': dict(q['payload'], **({'id': q['zoho_id']} if q['action'] == 'update' else {})), 'merged_rows': q['ids']}
            for oid in q['ids']:
                db.execute(text("update zoho_outbox set status = 'dry_run', response = cast(:r as jsonb), batch_at = now() where id = :i"),
                           {'r': json.dumps({'would_send': would}), 'i': oid})
        return {'sent': len(requests), 'dry_run': True}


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
        print('mode:', 'LIVE (writes to Zoho)' if live() else 'dry run (nothing is sent to Zoho)')


def main(argv=None):
    from sqlalchemy import create_engine
    from .zoho_mirror import database_url
    engine = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
    cmd = (argv or sys.argv[1:] or ['status'])[0]
    if cmd == 'run':
        print(run_batch(engine, force=True))
    status(engine)


if __name__ == '__main__':
    main()
