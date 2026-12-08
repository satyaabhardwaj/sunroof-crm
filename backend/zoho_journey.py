"""The whole Zoho journey of one qualified lead (Deal), for the sales pages (8 Dec 2026).

GET /api/sales/journey/{deal_id}
  deal       title, owner, stage, value, created, closing (from the mirror)
  history    every stage the deal went through, oldest first: stage, when, who, days spent there  (Zoho: Stage_History)
  blueprint  the stage it is in now and the moves Zoho's "Deal Stage Wise" blueprint allows from there  (Zoho: actions/blueprint)
  map        every stage of the blueprint in order, marked visited / current
  activity   the last 20 calls and tasks on the deal (mirror)
  payments   its payment milestones (mirror)
  order      its Orders V2 record (mirror)
Two GETs to Zoho per deal, kept 10 minutes. Read only: nothing is written to Zoho.
"""
import json
import re
import time
from datetime import datetime
from pathlib import Path

from fastapi import HTTPException, Request
from sqlalchemy import text

HERE = Path(__file__).resolve().parent
BLUEPRINT_FILE = HERE / 'zoho_blueprints' / 'deals.json'  # Zoho's Deal Stage Wise blueprint, saved 26 Nov 2026 by the prototype's sync
SHEET = json.loads((HERE / 'sales_sheet.json').read_text(encoding='utf-8'))
GROUPS = SHEET['zoho']['stages']  # Zoho stage -> the sheet's disposition (New, Design Discussion, …)
PAGE = {k: v for k, v in SHEET['pageStages'].items() if not k.startswith('_')}


def group(stage):
    """The sales pages' stage for a Zoho stage (Raw Quote on its own), as the leads table shows it: its colour and place."""
    return PAGE.get(stage) or GROUPS.get(stage, stage)
_cache = {}
TTL = 600


def blueprint_transitions():
    """Zoho's Deal Stage Wise blueprint as from -> action -> to (saved from Zoho; refresh with the prototype's sync)."""
    try:
        return json.loads(BLUEPRINT_FILE.read_text(encoding='utf-8')).get('transitions', [])
    except (OSError, ValueError):
        return []


def stage_map(transitions, visited, current):
    """Every stage of the blueprint in a sensible order: starting stages first, then breadth-first along the moves."""
    nexts, incoming, order = {}, set(), []
    for t in transitions:
        nexts.setdefault(t['from'], []).append(t['to'])
        incoming.add(t['to'])
        for s in (t['from'], t['to']):
            if s not in order:
                order.append(s)
    queue = [s for s in order if s not in incoming] or order[:1]
    seen = []
    while queue:
        s = queue.pop(0)
        if s in seen:
            continue
        seen.append(s)
        queue += [n for n in nexts.get(s, []) if n not in seen]
    seen += [s for s in order if s not in seen]
    for s in visited:  # stages the deal passed through that the saved blueprint does not know
        if s not in seen:
            seen.append(s)
    return [{'stage': s, 'group': group(s), 'visited': s in visited, 'current': s == current} for s in seen]


def _when(v):
    try:
        return datetime.fromisoformat(str(v))
    except (TypeError, ValueError):
        return None


def shape_history(rows, now=None):
    """Zoho's Stage_History (newest first) as oldest first, with the days spent in each stage."""
    out = []
    for r in sorted(rows or [], key=lambda r: str(r.get('Modified_Time') or r.get('Last_Modified_Time') or '')):
        at = r.get('Modified_Time') or r.get('Last_Modified_Time')
        out.append({'stage': r.get('Stage'), 'group': group(r.get('Stage')), 'at': at,
                    'by': (r.get('Modified_By') or {}).get('name'), 'closing': r.get('Closing_Date')})
    for i, h in enumerate(out):
        start = _when(h['at'])
        end = _when(out[i + 1]['at']) if i + 1 < len(out) else (now or (datetime.now(start.tzinfo) if start else None))
        h['days'] = round((end - start).total_seconds() / 86400, 1) if start and end else None
    if out:
        out[-1]['now'] = True
    return out


def shape_blueprint(payload):
    bp = (payload or {}).get('blueprint') or {}
    info = bp.get('process_info') or {}
    moves = []
    for t in bp.get('transitions') or []:
        fields = [f.get('display_label') or f.get('api_name') or f.get('data_type') for f in t.get('fields') or []]
        moves.append({'name': t.get('name'), 'to': t.get('next_field_value'), 'group': group(t.get('next_field_value')),
                      'fields': [f for f in fields if f], 'needs': [f.get('data_type') for f in t.get('fields') or [] if f.get('data_type') in ('kiosk', 'widget')]})
    return {'name': info.get('name'), 'current': info.get('field_value'), 'transitions': moves}


def shape_activity(rows):
    out = []
    for module, d in rows:
        if module == 'Calls':
            out.append({'kind': 'call', 'at': d.get('Call_Start_Time') or d.get('Created_Time'), 'title': d.get('Subject'),
                        'detail': ' · '.join(str(x) for x in (d.get('Call_Type'), d.get('Outgoing_Call_Status') or d.get('Call_Status'), d.get('Call_Duration'), d.get('Call_Result')) if x),
                        'by': (d.get('Owner') or {}).get('name')})
        else:
            out.append({'kind': 'task', 'at': d.get('Due_Date') or d.get('Created_Time'), 'title': d.get('Subject'),
                        'detail': ' · '.join(str(x) for x in (d.get('Status'), ('due ' + d['Due_Date']) if d.get('Due_Date') else None) if x),
                        'by': (d.get('Owner') or {}).get('name')})
    out.sort(key=lambda a: str(a['at'] or ''), reverse=True)
    return out[:20]


def shape_payments(rows):
    items, owed, got = [], 0.0, 0.0
    for d in sorted(rows, key=lambda d: (d.get('Serial_Number') or 0, d.get('Name') or '')):
        amount = float(d.get('New_Final_Amount') or d.get('Final_Amount') or 0)
        received = float(d.get('Amount_Received') or 0)
        owed += amount
        got += received
        items.append({'name': d.get('Milestone_Number') or d.get('Name'), 'percent': d.get('Percentage'), 'amount': amount, 'received': received,
                      'status': d.get('Payment_Status'), 'receivedOn': d.get('Amount_Received_Date'), 'accounts': d.get('Accounts_Approval_Status')})
    return {'items': items, 'owed': owed, 'received': got}


def shape_order(d):
    if not d:
        return None
    return {k: v for k, v in {'id': d.get('id'), 'name': d.get('Name'), 'status': d.get('Order_Status') or d.get('Order_Stage_Main'),
                              'amount': d.get('Order_Amount'), 'received': d.get('Total_Amount_Received'), 'type': d.get('Order_Type'),
                              'designer': d.get('Aligned_Person1'), 'dispatch': d.get('Expected_Dispatch_Date')}.items() if v not in (None, '')}


def _zoho(path, params=None):
    hit = _cache.get(path)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    from .zoho_mirror import Zoho
    status, payload = Zoho().get(path, params)
    if status not in (200, 204):
        from measurement.backend.mapping import ZohoError
        raise ZohoError('Zoho would not answer (' + str(status) + ').')
    payload = payload if status == 200 else {}
    _cache[path] = (time.time(), payload)
    return payload


def register(app, engine, who, access):
    @app.get('/api/sales/journey/{deal_id}')
    def journey(deal_id: str, request: Request):
        access(request, deal=deal_id)
        if not re.fullmatch(r'\d{6,25}', deal_id):
            raise HTTPException(404, 'Unknown lead.')
        with engine.connect() as db:
            deal = db.execute(text("select title, data from zoho_records where module = 'Deals' and id = :i"), {'i': deal_id}).first()
            if not deal:
                raise HTTPException(404, 'That lead is not in the Zoho mirror.')
            acts = [(r.module, r.data) for r in db.execute(text(
                "select module, data from zoho_records where module in ('Calls', 'Tasks') and data->'What_Id'->>'id' = :i"), {'i': deal_id})]
            pays = [r.data for r in db.execute(text(
                "select data from zoho_records where module = 'Payment_Milestones' and data->'Opportunity_Name'->>'id' = :i"), {'i': deal_id})]
            order = db.execute(text("select data from zoho_records where module = 'Orders_V2' and data->'Opportunity'->>'id' = :i order by modified_time desc limit 1"),
                               {'i': deal_id}).scalar()
        from measurement.backend.mapping import ZohoError
        try:
            hist = _zoho('Deals/%s/Stage_History' % deal_id, {'fields': 'Stage,Amount,Closing_Date,Modified_Time,Modified_By'})
            bp = _zoho('Deals/%s/actions/blueprint' % deal_id)
        except ZohoError as error:
            raise HTTPException(502, str(error)) from None
        d = deal.data
        history = shape_history(hist.get('data'))
        blueprint = shape_blueprint(bp)
        current = blueprint['current'] or d.get('Stage')
        return {
            'deal': {'id': deal_id, 'title': deal.title, 'owner': (d.get('Owner') or {}).get('name'), 'stage': current, 'group': group(current),
                     'value': d.get('Net_Sales') or d.get('Amount'), 'created': d.get('Created_Time'),
                     'closing': d.get('Actual_Deal_Closure_Date') or d.get('Closing_Date'), 'city': d.get('Shipping_Address_City') or d.get('Mailing_City')},
            'history': history,
            'blueprint': blueprint,
            'map': stage_map(blueprint_transitions(), {h['stage'] for h in history}, current),
            'activity': shape_activity(acts),
            'payments': shape_payments(pays),
            'order': shape_order(order),
        }
