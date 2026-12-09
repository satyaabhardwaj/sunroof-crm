"""SM monthly incentive (7 Dec 2026), from the sheet "SM Monthly Incentive Earning opportunity as of 1st Oct 2026".

GET /api/sales/incentive?month=YYYY-MM&count=sheet|zoho

Per sales manager and month:
  achieved   = value of the deals closed in that month (Sameer's "Closed" on the sheet, or Zoho's stage Closed)
  achieved % = achieved / the month's target (Target assignment on Sameer's dashboard)
  rate       = the slab for that % (50-59% 1.0%, 60-69% 1.5%, 70-79% 1.6%, 80-89% 1.7%, 90-99% 2.2%, 100%+ 2.5%)
  incentive  = achieved x rate (config incentive.base = "slab" pays the slab's floor x target instead, like the sheet's Amount column)
  collected  = money received on those closures / what they owe (Zoho Payment Milestones; the CRM's own receipts when higher)
  payable    = 100% of the incentive once everything is collected, 50% once half is, nothing before that.
All rules live in sales_sheet.json → incentive.
"""
import re
from datetime import date

from fastapi import HTTPException, Request
from sqlalchemy import select, text

from .models import state
from .crm_bin import HIDDEN_LEADS
from .sales_sheet import CFG, MONTHS, SLIM, deal_keys, first, sm_tabs

INC = CFG['incentive']
Z = CFG['zoho']


def rate_for(pct):
    """The slab for an achievement % (None below the first slab)."""
    hit = None
    for floor, rate in INC['slabs']:
        if pct >= floor:
            hit = (floor, rate)
    return hit


def payout_share(collected_pct):
    for floor, share in INC['payout']:
        if collected_pct >= floor:
            return share
    return 0


def week_month(week):
    """'FY26/27 Q3 Week 7 (November)' -> '2026-11'."""
    m = re.search(r'FY(\d\d)/\d\d.*\((\w+)\)', week or '')
    if not m or m.group(2) not in MONTHS:
        return None
    month = MONTHS.index(m.group(2)) + 1
    year = 2000 + int(m.group(1)) + (0 if month >= CFG['fyStartMonth'] else 1)
    return '%04d-%02d' % (year, month)


def compute(db, sms, month, count):
    owners = {v: k for k, v in sms.items()}
    marks = {r.deal_id: r for r in db.execute(text('select deal_id, pipeline_disposition, closure_week, value from sales_marks'))}
    targets = {(t.sm_id, t.month): float(t.amount) for t in db.execute(text('select sm_id, month, amount from sales_targets where month = :m'), {'m': month})}
    closed_stages = [k for k, v in Z['stages'].items() if v == 'Closed']
    deals = {}
    for r in db.execute(text("""select id, """ + SLIM + """ as data from zoho_records where module = 'Deals' and data->'Owner'->>'id' = any(:ids)
                                and id not in """ + HIDDEN_LEADS),
                        {'ids': list(owners), 'keys': deal_keys()}):
        d, m = r.data, marks.get(r.id)
        if count == 'sheet':
            if not m or m.pipeline_disposition != 'Closed':
                continue
        elif d.get('Stage') not in closed_stages:
            continue
        closed_on = first(d, Z['fields']['Closure_Date'])
        when = week_month(m.closure_week) if m and m.closure_week else (str(closed_on)[:7] if closed_on else None)
        if when != month:
            continue
        value = float(m.value) if m and m.value is not None else float(first(d, Z['fields']['Value']) or 0)
        deals[r.id] = {'dealId': r.id, 'client': first(d, Z['fields']['Client_Name']), 'value': value, 'tab': owners[d['Owner']['id']],
                       'closedOn': str(closed_on)[:10] if closed_on else None, 'owed': 0.0, 'received': 0.0, 'source': None}
    if deals:
        for p in db.execute(text("""select data from zoho_records where module = 'Payment_Milestones' and data->'Opportunity_Name'->>'id' = any(:ids)"""),
                            {'ids': list(deals)}):
            d = p.data
            x = deals[d['Opportunity_Name']['id']]
            owed = float(d.get('New_Final_Amount') or d.get('Final_Amount') or 0)
            x['owed'] += owed
            if d.get('Payment_Status') in INC['paidStatuses']:
                x['received'] += float(d.get('Amount_Received') or 0)
            elif d.get('Payment_Status') in INC['settledStatuses']:
                x['received'] += owed
            x['source'] = 'Zoho payment milestones'
        row = db.execute(select(state.c.payload).where(state.c.id == 1)).first()
        crm = {}  # a deal's CRM orders together: the project's root order and every room added to it
        for o in (((row[0] or {}).get('sunroof') or {}).get('orders') or []) if row else []:
            if o.get('dealId') in deals and o.get('value'):
                owed, got = crm.get(o['dealId'], (0, 0))
                crm[o['dealId']] = (owed + o['value'] / 100, got + ((o.get('receivedBeforeDesign') or 0)
                                                                    + sum(r['amount'] for r in o.get('receipts', []) if r['status'] == 'confirmed')) / 100)
        for deal_id, (owed, got) in crm.items():
            x = deals[deal_id]
            if not x['owed'] or got / owed > x['received'] / x['owed']:
                x.update(owed=owed, received=got, source='CRM receipts')
    for x in deals.values():
        x['owed'] = x['owed'] or x['value']
        x['collectedPct'] = round(min(100.0, 100 * x['received'] / x['owed']), 1) if x['owed'] else 0.0

    out = []
    for tab in sm_tabs():
        sm_id = sms.get(tab)
        mine = sorted((x for x in deals.values() if x['tab'] == tab), key=lambda x: x['closedOn'] or '')
        target = targets.get((sm_id, month)) if sm_id else None
        achieved = sum(x['value'] for x in mine)
        pct = round(100 * achieved / target, 1) if target else None
        slab = rate_for(pct) if pct is not None else None
        incentive = 0.0
        if slab:
            incentive = (target * slab[0] / 100 if INC['base'] == 'slab' else achieved) * slab[1] / 100
        owed, received = sum(x['owed'] for x in mine), sum(x['received'] for x in mine)
        collected = round(min(100.0, 100 * received / owed), 1) if owed else 0.0
        share = payout_share(collected) if incentive else 0
        nxt = next(((f, r) for f, r in INC['slabs'] if pct is None or f > pct), None)
        out.append({'sm': tab, 'smId': sm_id, 'target': target, 'achieved': achieved, 'achievedPct': pct,
                    'slab': {'from': slab[0], 'rate': slab[1]} if slab else None, 'incentive': round(incentive),
                    'owed': owed, 'received': received, 'collectedPct': collected, 'payoutShare': share,
                    'payable': round(incentive * share / 100), 'held': round(incentive * (100 - share) / 100),
                    'next': {'from': nxt[0], 'rate': nxt[1], 'short': round(target * nxt[0] / 100 - achieved)} if nxt and target else None,
                    'deals': mine})
    return out


def register(app, engine, who, access, team):
    @app.get('/api/sales/incentive')
    def incentive(request: Request, month: str = '', count: str = '', sm: str = ''):
        """sm = one sales manager's tab (their page's incentive card); a sales manager's own login always gets only theirs."""
        user, _ = access(request, own=True)
        sm = user['sm'] or sm
        month = month or date.today().strftime('%Y-%m')
        if not re.fullmatch(r'20\d\d-(0[1-9]|1[0-2])', month):
            raise HTTPException(422, 'Month must look like 2026-11.')
        with engine.connect() as db:
            marked = db.execute(text("select count(*) from sales_marks where pipeline_disposition = 'Closed'")).scalar()
            if count not in ('sheet', 'zoho'):
                count = 'sheet' if marked else 'zoho'
            rows = compute(db, team(db), month, count)
        if sm:
            rows = [r for r in rows if r['sm'] == sm]
        return {'month': month, 'count': count, 'sheetMarks': marked, 'rules': {k: INC[k] for k in ('asOf', 'slabs', 'base', 'payout')},
                'rows': rows, 'totals': {k: sum(r[k] for r in rows) for k in ('achieved', 'incentive', 'payable', 'held')}}
