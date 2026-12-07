"""Bring real Sunrooof staff and a test set of real orders from Zoho CRM into the Sunrooof workspace (owner, 17 Nov 2026).

  .venv/bin/python scripts/sunrooof_zoho_import.py --target hosted                            look only: what would come in
  .venv/bin/python scripts/sunrooof_zoho_import.py --target hosted --add --confirm-hosted     bring it in
  .venv/bin/python scripts/sunrooof_zoho_import.py --target hosted --remove --confirm-hosted  take the imported orders out again
  --sqlite PATH instead of --target tests against a throwaway SQLite copy.

Zoho is only read (GET), never written. Keys come from .local/zoho.env (git-ignored) and never leave this Mac.
What comes in:
  * people: active Zoho "Designers", "Installation Managers", and the measurement people named in the Zoho visit
    picklist who are not installation managers (they come in as measurement executives);
  * orders: up to --per-designer orders for each designer, spread over as many stages as Zoho has for them, plus
    orders still at measurement (with their visit person and date) and orders with no designer yet;
  * money: each order's Zoho payment milestones become the gate dues and receipts Accounts sees. Paid and confirmed
    by Accounts in Zoho = confirmed here; paid but not confirmed = waiting for Accounts to verify.
Everything imported is marked: order ids start with "zoho-order-", "source": "zoho", history by "zoho-import".
--remove takes out only those orders (people stay, logins may be linked to them). Sample orders are removed when
real ones come in, so the two never mix. On hold, cancelled and refunded orders are left out.
"""
import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from sqlalchemy import create_engine, select, update  # noqa: E402
from backend.models import state  # noqa: E402
from scripts.sunrooof_sample_orders import database_url, is_sample  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
MARK = 'zoho-order-'
BY = 'zoho-import'
SKIP = {'on hold', 'cancelled', 'refund', 'site not ready'}

# Zoho "Order Stage Main" (or "Post Sheet Stage") -> Sunrooof stage plan. Unknown text is left out and reported.
STAGE = {
    'pre to post pending': 'assignment', 'pending from sm': 'assignment',
    'designer assigned': 'book_visit',
    'align measurement': 'visit',
    'measurement done': 'measured', 'planning stage': 'measured',
    'production drawing in process': 'designing', 'production drawing discussion': 'designing', 'production drawing revision': 'designing',
    'production drawing': 'designing',
    'pending production payment': 'approved_unpaid', 'payment confirmed': 'approved_paid',
    'handover to factory': 'handover', 'handover to production': 'accepted',
    'production started': 'production', 'full production': 'production', 'production': 'production',
    'final qc': 'qc',
    'produced': 'packing',
    'pending rafter payment': 'rafter_due', 'rafter payment confirmed': 'rafter_paid', 'request rafter dispatch': 'rafter_requested',
    'request for rafter e-way bill': 'rafter_requested', 'uploaded rafter e-way bill': 'rafter_ready',
    'rafter dispatched': 'rafter_out', 'rafters-dispatched': 'rafter_out', 'rafter received': 'rafter_out',
    'rafter installation started': 'rafter_out', 'rafter installation in-progress': 'rafter_out', 'rafter installed': 'rafter_out',
    'rafters installed': 'rafter_out', 'rafters installaed': 'rafter_out', 'rafters-installed': 'rafter_out',
    'request console dispatch': 'console_requested', 'request for console e-way bill': 'console_requested',
    'console payment confirmed': 'console_requested',
    'console dispatched': 'done', 'consoles dispatched': 'done', 'consoles-dispatched': 'done', 'consoles received': 'done',
    'console installation in-progress': 'done', 'consoles installed': 'done', 'consoles-installed': 'done',
    'installation in progress': 'done', 'remote handover': 'done', 'handover': 'done', 'testimonial recieved': 'done',
    'received site images': 'done',
}
STEPS = ('assignment', 'book_visit', 'visit', 'measured', 'designing', 'approved_unpaid', 'approved_paid', 'handover', 'accepted', 'production',
         'qc', 'packing', 'rafter_due', 'rafter_paid', 'rafter_requested', 'rafter_ready', 'rafter_out', 'console_requested', 'done')
SLOTS = {'9-12': (9, 12), '1-3': (13, 15), '4-6': (16, 18)}


# ---------------------------------------------------------------- Zoho (read only)

def zoho_env():
    env = {}
    for line in (ROOT / '.local/zoho.env').read_text(encoding='utf-8').splitlines():
        if '=' in line and not line.strip().startswith('#'):
            k, v = line.split('=', 1); env[k.strip()] = v.strip().strip('"').strip("'")
    for k in ('ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN'):
        if not env.get(k): raise SystemExit(f'{k} is missing in .local/zoho.env.')
    return env


class Zoho:
    def __init__(self):
        self.env, self.token, self.expires = zoho_env(), '', 0.0

    def access(self):
        if time.time() < self.expires - 60: return self.token
        body = urllib.parse.urlencode({'refresh_token': self.env['ZOHO_REFRESH_TOKEN'], 'client_id': self.env['ZOHO_CLIENT_ID'],
                                       'client_secret': self.env['ZOHO_CLIENT_SECRET'], 'grant_type': 'refresh_token'}).encode()
        reply = json.load(urllib.request.urlopen(self.env.get('ZOHO_ACCOUNTS_URL', 'https://accounts.zoho.in') + '/oauth/v2/token', body, timeout=60))
        if 'access_token' not in reply: raise SystemExit('Zoho refused the keys in .local/zoho.env (' + str(reply.get('error', 'no token')) + ').')
        self.token, self.expires = reply['access_token'], time.time() + reply.get('expires_in', 3600)
        return self.token

    def get(self, path, **params):
        url = self.env.get('ZOHO_API_DOMAIN', 'https://www.zohoapis.in') + path + '?' + urllib.parse.urlencode(params)
        request = urllib.request.Request(url, headers={'Authorization': 'Zoho-oauthtoken ' + self.access()})  # GET only
        try:
            with urllib.request.urlopen(request, timeout=60) as reply:
                raw = reply.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as problem:
            raise SystemExit(f'Zoho said {problem.code} for {path}: {problem.read().decode()[:200]}') from None

    def records(self, module, fields):
        out, token, page = [], None, 1
        while True:
            params = {'fields': ','.join(fields), 'per_page': 200, **({'page_token': token} if token else {'page': page})}
            reply = self.get('/crm/v8/' + module, **params)
            out += reply.get('data', [])
            info = reply.get('info', {})
            if not info.get('more_records'): return out
            token, page = info.get('next_page_token'), page + 1

    def users(self):
        out, page = [], 1
        while page <= 20:
            reply = self.get('/crm/v8/users', type='AllUsers', per_page=200, page=page)
            out += reply.get('users', [])
            if not (reply.get('info') or {}).get('more_records'): return out
            page += 1
        return out


ORDER_FIELDS = ('Name', 'OID', 'UID', 'Designer', 'Installation_Manager', 'Order_Stage_Main', 'Post_Sheet_Stage', 'Order_Status1',
                'Aligned_Person1', 'Measurement_Date', 'Measurement_Status', 'Date_Of_Visit', 'Slot', 'Order_Amount',
                'Grand_Total_Incl_of_taxes', 'Expected_Dispatch_Date', 'Aligned_Dispatch_Date', 'Expected_Handover_Date',
                'Mailing_City', 'Mailing_State', 'Region', 'Total_Quantity', 'Designer_Assigned_Date', 'Created_Time', 'Contact_Name',
                'Mobile', 'Email', 'Shipping_Address', 'Shipping_Address_City', 'Shipping_Address_State_Province', 'Site_Measurements',
                'Floor', 'Number_of_Unique_Areas', 'Product_Names', 'Architect', 'Google_Map_Location', 'Site_in_charge_Phone',
                'Opportunity', 'Magppie_SM_Name', 'Handover_to_factory_date', 'Tentative_Dispatch_Date_Designer', 'Modified_Time')
MILESTONE_FIELDS = ('Order_Name', 'Milestone_Number', 'Serial_Number', 'Amount_To_Be_Paid', 'Amount_Received', 'Payment_Status',
                    'Confirmed_By_Accounts', 'Amount_Received_Date', 'Mode_of_Payment', 'Reference_No', 'Accounts_Approval_Status')


# ---------------------------------------------------------------- mapping

def name_of(value): return (value or {}).get('name', '') if isinstance(value, dict) else (value or '')
def id_of(value): return str((value or {}).get('id', '')) if isinstance(value, dict) else ''
def paise(rupees):
    try: return max(0, round(float(rupees or 0) * 100))
    except (TypeError, ValueError): return 0
def first(name): return (name or '').split()[0].casefold().replace('giridhar', 'girdhar')
def plan_of(z): return STAGE.get((z.get('Order_Stage_Main') or z.get('Post_Sheet_Stage') or '').strip().casefold())
def stage_text(z): return (z.get('Order_Stage_Main') or z.get('Post_Sheet_Stage') or '').strip()


def people(users, orders):
    """Designers, installation managers and measurement executives, with the same ids sunroof_zoho.merge uses."""
    role = lambda u: (u.get('role') or {}).get('name', '')  # noqa: E731
    active = [u for u in users if u.get('status') == 'active']
    on_orders = {id_of(o.get('Designer')) for o in orders if o.get('Designer')}
    designers = [{'id': 'zoho-' + str(u['id']), 'name': u.get('full_name') or u.get('first_name') or 'Unnamed',
                  'location': ', '.join(x for x in (u.get('city'), u.get('state')) if x), 'payGrade': '', 'source': 'zoho'}
                 for u in users if (role(u) == 'Designers' and u.get('status') == 'active') or str(u['id']) in on_orders]
    managers = [{'id': 'zoho-' + str(u['id']), 'name': u.get('full_name') or u.get('first_name') or 'Unnamed',
                 'location': ', '.join(x for x in (u.get('city'), u.get('state')) if x), 'kind': 'installation_manager', 'source': 'zoho'}
                for u in active if role(u) == 'Installation Managers']
    taken = {first(m['name']) for m in managers}
    visit_names = sorted({o['Aligned_Person1'] for o in orders if o.get('Aligned_Person1') and o['Aligned_Person1'] != 'By Other'})
    executives = [{'id': 'zoho-visit-' + n.casefold(), 'name': n, 'location': '', 'kind': 'executive', 'source': 'zoho'}
                  for n in visit_names if first(n) not in taken]
    head = next((u for u in active if (u.get('full_name') or '').casefold().startswith('shivang')), None)
    factory = [u.get('full_name') for u in active if role(u) == 'Factory Head']
    return designers, managers + executives, {'designHead': head and head.get('full_name'), 'factory': factory}


def worker_for(name, workers):
    if not name: return ''
    return next((w['id'] for w in workers if first(w['name']) == first(name)), '')


def money(z, milestones):
    """Gate dues and receipts from the order's Zoho payment milestones, in paise."""
    gate = lambda m: (  # noqa: E731
        'booking' if any(w in m for w in ('booking', 'milestone 1')) else
        'production' if any(w in m for w in ('production', 'milestone 2')) else
        'rafter' if any(w in m for w in ('rafter', 'milestone 3')) else 'dispatch')
    dues, before, receipts = defaultdict(int), 0, []
    for n, m in enumerate(sorted(milestones, key=lambda m: (m.get('Serial_Number') or 0, m.get('Milestone_Number') or ''))):
        g = gate((m.get('Milestone_Number') or '').casefold().replace('_', ' '))
        dues['production' if g == 'booking' else g] += paise(m.get('Amount_To_Be_Paid'))
        got, status = paise(m.get('Amount_Received')), m.get('Payment_Status') or ''
        if not got or status in ('Unpaid', 'Discounted'): continue
        confirmed = m.get('Confirmed_By_Accounts') or status in ('Paid/Confirmed', 'Partially Confirmed')
        if g == 'booking' and confirmed:
            before += got; continue
        receipts.append({'id': f"{MARK}receipt-{m['id']}", 'amount': got, 'milestone': 'production' if g == 'booking' else g,
                         'reference': m.get('Reference_No') or f'Zoho milestone {n + 1}', 'date': m.get('Amount_Received_Date'),
                         'destination': 'bank', 'mode': m.get('Mode_of_Payment') or None, 'status': 'confirmed' if confirmed else 'requested',
                         'submittedAt': m.get('Amount_Received_Date') or '', 'notes': 'From Zoho payment milestone: ' + (m.get('Milestone_Number') or '')})
    value = paise(z.get('Grand_Total_Incl_of_taxes')) or sum(dues.values()) or paise(z.get('Order_Amount'))
    return value, ({k: dues[k] for k in ('production', 'rafter', 'dispatch')} if any(dues.values()) else {}), before, receipts


def visit(z, workers, status):
    day = z.get('Date_Of_Visit') or z.get('Measurement_Date')
    start_hour, end_hour = SLOTS.get(z.get('Slot') or '', (10, 12))
    base = datetime.fromisoformat(day).replace(tzinfo=IST) if day else datetime.now(IST).replace(minute=0, second=0, microsecond=0) + timedelta(days=2)
    start, end = base.replace(hour=start_hour, minute=0), base.replace(hour=end_hour, minute=0)
    return {'id': f"{MARK}visit-{z['id']}", 'kind': 'measurement', 'workerId': worker_for(z.get('Aligned_Person1'), workers),
            'start': start.isoformat(), 'end': end.isoformat(), 'status': status, 'reschedules': 0, 'log': [], 'documents': [],
            'checklist': [f"Site measurements: {z['Site_Measurements']}"] if status == 'approved' and z.get('Site_Measurements') else
                         (['Measured in Zoho'] if status == 'approved' else [])}


def order(z, plan, workers, milestones, stamp):
    value, dues, before, receipts = money(z, milestones)
    city = z.get('Shipping_Address_City') or z.get('Mailing_City') or ''
    products = z.get('Product_Names') or []
    quantity = int(z.get('Total_Quantity') or 0) or 1
    dispatch_day = z.get('Aligned_Dispatch_Date') or z.get('Expected_Dispatch_Date') or z.get('Tentative_Dispatch_Date_Designer')
    deal = (z.get('Opportunity') or {}).get('id') if isinstance(z.get('Opportunity'), dict) else None
    o = {'id': MARK + z['id'], 'source': 'zoho', 'zohoId': z['id'], 'zohoStage': stage_text(z), 'dealId': deal, 'opportunityId': deal,
         'reference': z.get('OID') or z.get('UID') or ('Z-' + z['id'][-6:]), 'client': z.get('Name') or name_of(z.get('Contact_Name')) or 'Unnamed',
         'location': city, 'city': city, 'state': z.get('Shipping_Address_State_Province') or z.get('Mailing_State') or '', 'country': 'India',
         'phone': z.get('Mobile') or '', 'email': z.get('Email') or '', 'shippingAddress': z.get('Shipping_Address') or '',
         'architect': z.get('Architect') or '', 'squareFeet': 0,
         'designerId': ('zoho-' + id_of(z['Designer'])) if z.get('Designer') and plan != 'assignment' else '',
         'assignedAt': z.get('Designer_Assigned_Date') if z.get('Designer') else None,
         'models': [{'code': p, 'quantity': max(1, quantity // max(1, len(products)))} for p in products] or [{'code': 'Sunrooof', 'quantity': quantity}],
         'createdAt': z.get('Created_Time') or stamp, 'value': value, 'plan': 'SM', 'dues': dues, 'receivedBeforeDesign': before,
         'receipts': receipts, 'clientType': 'normal', 'projectType': 'residential',
         'site': {k: v for k, v in (('floor', z.get('Floor')), ('areas', z.get('Number_of_Unique_Areas')), ('measurements', z.get('Site_Measurements')),
                                    ('map', z.get('Google_Map_Location')), ('inChargePhone', z.get('Site_in_charge_Phone'))) if v},
         'dates': {k: v for k, v in (('requiredDispatch', dispatch_day), ('rafterDispatch', dispatch_day), ('inauguration', z.get('Expected_Handover_Date'))) if v},
         'history': [{'at': stamp, 'by': BY, 'text': f"Brought in from Zoho (stage there: {stage_text(z) or 'none'})"}]}
    measured = [visit(z, workers, 'approved')]
    approved = {'clientApproved': True, 'designStartedAt': stamp, 'drawings': [
        {'version': 1, 'cad': '', 'pdf': '', 'note': 'Approved in Zoho', 'status': 'approved', 'submittedAt': stamp}]}
    made = {**approved, 'visits': measured, 'handedOverAt': stamp, 'factoryAccepted': stamp, 'productionStartedAt': stamp}
    packed = {**made, 'productionCompletedAt': stamp, 'qcPassedAt': stamp, 'packedAt': stamp, 'qc': [{'at': stamp, 'passed': True}]}
    shape = {
        'assignment': ('assignment', {}),
        'book_visit': ('measurement', {}),
        'visit': ('measurement', {'visits': [visit(z, workers, 'confirmed' if (z.get('Date_Of_Visit') or z.get('Measurement_Date')) else 'pending')]}),
        'measured': ('drawings', {'visits': measured}),
        'designing': ('drawings', {'visits': measured, 'designStartedAt': stamp}),
        'approved_unpaid': ('drawings', {'visits': measured, **approved}),
        'approved_paid': ('drawings', {'visits': measured, **approved}),
        'handover': ('handover', {'visits': measured, **approved, 'handedOverAt': stamp}),
        'accepted': ('handover', {'visits': measured, **approved, 'handedOverAt': stamp, 'factoryAccepted': stamp}),
        'production': ('production', made),
        'qc': ('qc', {**made, 'productionCompletedAt': stamp}),
        'packing': ('packing', packed),
        'rafter_due': ('dispatch', packed),
        'rafter_paid': ('dispatch', packed),
        'rafter_requested': ('dispatch', {**packed, 'dispatch': {'rafter': {'status': 'requested', 'at': stamp}}}),
        'rafter_ready': ('dispatch', {**packed, 'dispatch': {'rafter': {'status': 'ready', 'at': stamp, 'readyAt': stamp}}}),
        'rafter_out': ('dispatch', {**packed, 'dispatch': {'rafter': {'status': 'dispatched', 'at': stamp, 'dispatchedAt': stamp}}}),
        'console_requested': ('dispatch', {**packed, 'dispatch': {'rafter': {'status': 'dispatched', 'at': stamp, 'dispatchedAt': stamp},
                                                                  'console': {'status': 'requested', 'at': stamp}}}),
        'done': ('dispatched', {**packed, 'dispatch': {'rafter': {'status': 'dispatched', 'at': stamp, 'dispatchedAt': stamp},
                                                         'console': {'status': 'dispatched', 'at': stamp, 'dispatchedAt': stamp}}}),
    }
    o['stage'], extra = shape[plan]
    o.update(json.loads(json.dumps(extra)))  # deep copy so orders never share lists
    return o


def choose(orders, per_designer, measurement_extra, unassigned, per_visit_person=3):
    """Up to per_designer orders per designer spread over stages (newest first in each), then measurement-only and unassigned ones."""
    usable = [z for z in orders if plan_of(z) and (z.get('Order_Status1') in (None, 'Active'))]
    usable.sort(key=lambda z: z.get('Modified_Time') or '', reverse=True)
    picked, seen = [], set()
    by_designer = defaultdict(lambda: defaultdict(list))
    for z in usable:
        if z.get('Designer') and plan_of(z) != 'assignment': by_designer[id_of(z['Designer'])][plan_of(z)].append(z)
    for stages in by_designer.values():
        mine, queues = [], [list(q) for q in stages.values()]
        while len(mine) < per_designer and any(queues):
            for q in queues:
                if q and len(mine) < per_designer: mine.append(q.pop(0))
        picked += mine; seen |= {z['id'] for z in mine}
    early = [z for z in usable if plan_of(z) in ('visit', 'book_visit', 'measured') and z['id'] not in seen and z.get('Designer')]
    early.sort(key=lambda z: (plan_of(z) != 'visit', not z.get('Aligned_Person1')))
    picked += early[:measurement_extra]; seen |= {z['id'] for z in early[:measurement_extra]}
    # Every measurement person gets a few orders of their own, so each visit login has something to open.
    for person in sorted({z['Aligned_Person1'] for z in usable if z.get('Aligned_Person1') and z['Aligned_Person1'] != 'By Other'}):
        have = sum(1 for z in picked if z.get('Aligned_Person1') == person)
        theirs = [z for z in usable if z.get('Aligned_Person1') == person and z['id'] not in seen and z.get('Designer') and plan_of(z) != 'assignment']
        theirs.sort(key=lambda z: STEPS.index(plan_of(z)))
        add = theirs[:max(0, per_visit_person - have)]
        picked += add; seen |= {z['id'] for z in add}
    loose = [z for z in usable if plan_of(z) == 'assignment' and z['id'] not in seen]
    picked += loose[:unassigned]
    return picked


# ---------------------------------------------------------------- main

def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument('--target', choices=('local', 'hosted'))
    target.add_argument('--sqlite', help='Path to a throwaway SQLite copy (tests)')
    parser.add_argument('--add', action='store_true')
    parser.add_argument('--remove', action='store_true')
    parser.add_argument('--confirm-hosted', action='store_true')
    parser.add_argument('--per-designer', type=int, default=10)
    parser.add_argument('--measurement-extra', type=int, default=10, help='Extra orders still at measurement')
    parser.add_argument('--unassigned', type=int, default=3, help='Orders with no designer yet')
    parser.add_argument('--per-visit-person', type=int, default=3, help='Orders per measurement person at least')
    args = parser.parse_args()
    if args.add and args.remove: raise SystemExit('Choose --add or --remove, not both.')
    writing = args.add or args.remove
    if writing and args.target == 'hosted' and not args.confirm_hosted:
        raise SystemExit('Refused: writing to the live site needs --confirm-hosted as well.')
    url = 'sqlite:///' + str(Path(args.sqlite).resolve()) if args.sqlite else database_url(args.target)
    where = args.sqlite or args.target

    plan = None
    if not args.remove:
        zoho = Zoho()
        users = zoho.users()
        zorders = zoho.records('Orders_V2', ORDER_FIELDS)
        designers, workers, heads = people(users, zorders)
        chosen = choose(zorders, args.per_designer, args.measurement_extra, args.unassigned, args.per_visit_person)
        ids = {z['id'] for z in chosen}
        milestones = defaultdict(list)
        for m in zoho.records('Payment_Milestones', MILESTONE_FIELDS):
            if id_of(m.get('Order_Name')) in ids: milestones[id_of(m['Order_Name'])].append(m)
        stamp = datetime.now(timezone.utc).isoformat()
        new = [order(z, plan_of(z), workers, milestones[z['id']], stamp) for z in chosen]
        unknown = sorted({stage_text(z) for z in zorders if stage_text(z) and not plan_of(z) and stage_text(z).casefold() not in SKIP})
        print(f"Zoho: {len(designers)} designers, {sum(w['kind'] == 'installation_manager' for w in workers)} installation managers, "
              f"{sum(w['kind'] == 'executive' for w in workers)} measurement executives; design head {heads['designHead'] or 'not found'}; "
              f"factory head {', '.join(heads['factory']) or 'not found'}")
        per = defaultdict(int)
        for o in new: per[next((d['name'] for d in designers if d['id'] == o['designerId']), 'no designer')] += 1
        print('Orders chosen:', len(new), '·', ', '.join(f'{k} {v}' for k, v in sorted(per.items())))
        print('  with payments from Zoho:', sum(1 for o in new if o['dues']), '· with a visit:', sum(1 for o in new if o.get('visits')))
        if unknown: print('  Zoho stages not mapped (left out):', ', '.join(unknown))
        plan = (designers, workers, new)

    engine = create_engine(url, hide_parameters=True)
    with engine.begin() as db:
        row = db.execute(select(state).where(state.c.id == 1)).mappings().first()
        if not row: raise SystemExit('This database has no workspace yet.')
        rev, payload = row['rev'], dict(row['payload'])
        data = dict(payload.get('sunroof') or {})
        for key in ('orders', 'designers', 'workers', 'members', 'notifications'): data[key] = list(data.get(key) or [])
        mine = [o for o in data['orders'] if str(o.get('id', '')).startswith(MARK)]
        other = [o for o in data['orders'] if not str(o.get('id', '')).startswith(MARK) and not is_sample(o)]
        samples = [o for o in data['orders'] if is_sample(o)]
        print(f'{where}: revision {rev} · {len(other)} other real orders · {len(mine)} from Zoho · {len(samples)} sample orders · '
              f"{len(data['designers'])} designers · {len(data['workers'])} visit people")
        if not writing:
            print('Looked only; nothing changed.'); return
        if args.add:
            designers, workers, new = plan
            for o in new: o['rev'] = rev + 1
            for roster, incoming in (('designers', designers), ('workers', workers)):
                keep = [p for p in data[roster] if not is_sample(p)]
                known = {p['id'] for p in keep}
                for p in incoming:
                    if p['id'] in known: next(x for x in keep if x['id'] == p['id'])['name'] = p['name']
                    else: keep.append(p)
                data[roster] = keep
            gone = {o['id'] for o in samples} | {o['id'] for o in mine}
            data['orders'] = other + new
            data['notifications'] = [n for n in data['notifications'] if n.get('orderId') not in gone]
            seed = data.pop('sampleSeed', None)
            if seed is not None: data['demo'] = seed.get('badgeWas', False)
            data['zohoImport'] = {'at': datetime.now(timezone.utc).isoformat(), 'orders': len(new)}
            done = f'Brought in {len(new)} orders from Zoho' + (f' (replaced {len(mine)} earlier ones)' if mine else '') + \
                   (f' and removed {len(samples)} sample orders' if samples else '') + '.'
        else:
            if not mine: print('No Zoho orders to remove; nothing changed.'); return
            ids = {o['id'] for o in mine}
            data['orders'] = [o for o in data['orders'] if o['id'] not in ids]
            data['notifications'] = [n for n in data['notifications'] if n.get('orderId') not in ids]
            data.pop('zohoImport', None)
            done = f'Removed {len(mine)} Zoho orders. People stay.'
        payload['sunroof'] = data
        changed = db.execute(update(state).where(state.c.id == 1, state.c.rev == rev).values(rev=rev + 1, payload=payload))
        if changed.rowcount != 1: raise SystemExit('Someone saved at the same moment; nothing changed. Run it again.')
        print(done, f'Revision is now {rev + 1}.')


if __name__ == '__main__':
    main()
