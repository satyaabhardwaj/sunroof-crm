import pytest
from datetime import datetime, timedelta, timezone
from sqlalchemy import insert, update, select
from backend.tests.test_api import api, sign_in
from backend.models import state, users


def prepare(api):
    client, engine, _ = api
    with engine.begin() as db:
        payload = db.scalar(select(state.c.payload))
        for name in ('designer','other','worker','im','accounts','factory','head'):
            db.execute(insert(users).values(id=name, role='assigned', active=1))
        def order(id, designer='d1', stage='measurement'):
            return {'id':id,'reference':id,'client':'Synthetic '+id,'location':'Delhi','squareFeet':250,'designerId':designer,'models':[{'code':'A','quantity':2}],'stage':stage,'history':[], 'dues':{'production':100000,'dispatch':50000}}
        payload['sunroof'] = {'designers':[{'id':'d1','name':'Designer','location':'Delhi','payGrade':'A'},{'id':'d2','name':'Other','location':'Delhi','payGrade':'A'}], 'workers':[{'id':'w1','name':'Executive','kind':'executive','location':'Delhi'},{'id':'w2','name':'IM','kind':'installation_manager','location':'Delhi'}], 'members':[{'userId':uid,'department':dept,'staffId':staff} for uid,dept,staff in [('designer','design','d1'),('other','design','d2'),('worker','measurement','w1'),('im','measurement','w2'),('accounts','accounts',''),('factory','factory',''),('head','design-head','')]], 'orders':[order('one'),order('two','d2'),order('fac','d1','handover')]}
        db.execute(update(state).values(payload=payload))
    return client


def workspace(c): return c.get('/api/sunroof/workspace').json()
def post(c, path, **body): return c.post('/api/sunroof/'+path,json={'revision':workspace(c)['revision'], **body})
def slot():
    start = datetime.now(timezone.utc)+timedelta(days=2)
    return {'start':start.isoformat(),'end':(start+timedelta(hours=2)).isoformat()}


def test_personal_scopes_and_no_new_order_or_privilege_switch(api):
    c=prepare(api)
    assert c.get('/api/sunroof/workspace').status_code==401
    sign_in(c,'designer')
    assert {o['id'] for o in workspace(c)['orders']}=={'one','fac'}
    assert c.get('/api/sunroof/workspace?department=accounts').json()['department']=='design'
    assert post(c,'orders/two/receipts',amount=100,milestone='production',reference='x').status_code==404
    assert post(c,'orders/one/assignment',designerId='d2').status_code==403
    assert c.post('/api/sunroof/orders',json={}).status_code==405
    assert post(c,'members',userId='designer',department='accounts').status_code==403
    sign_in(c,'factory')
    assert [o['id'] for o in workspace(c)['orders']]==['fac']
    assert 'receipts' not in workspace(c)['orders'][0]
    sign_in(c,'s')
    assert c.get('/api/sunroof/workspace').status_code==403
    sign_in(c,'r')
    assert workspace(c)['writable'] is False
    assert post(c,'orders/one/receipts',amount=100,milestone='production',reference='x').status_code==403


def test_measurement_booking_conflict_submission_and_designer_review(api):
    c=prepare(api);sign_in(c,'designer');times=slot()
    result=post(c,'orders/one/visits',workerId='w1',**times)
    assert result.status_code==200,result.text
    visit=next(o for o in result.json()['orders'] if o['id']=='one')['visits'][0]
    assert visit['status']=='confirmed'
    sign_in(c,'other')
    assert post(c,'orders/two/visits',workerId='w1',**times).status_code==409
    sign_in(c,'worker')
    assert [o['id'] for o in workspace(c)['orders']]==['one']
    assert post(c,'orders/one/visits/'+visit['id'],action='reject',reason='x').status_code==422
    assert post(c,'orders/one/visits/'+visit['id'],action='submit',checklist=['Checked'],documents=[]).status_code==422
    for kind,content,mime in [('drawing',b'%PDF-1.4\nTest','application/pdf'),('photo',b'\x89PNG\r\n\x1a\nTest','image/png'),('video',b'\x00\x00\x00\x18ftypmp42Test','video/mp4')]:
        response=c.put('/api/sunroof/orders/one/documents',params={'revision':workspace(c)['revision'],'kind':kind,'visitId':visit['id']},content=content,headers={'Content-Type':mime})
        assert response.status_code==200,response.text
    docs=workspace(c)['orders'][0]['documents']; ids=[d['id'] for d in docs]
    assert post(c,'orders/one/visits/'+visit['id'],action='submit',checklist=['Dimensions and site conditions checked','Google Maps location: https://maps.app.goo.gl/test'],documents=ids).status_code==200
    sign_in(c,'designer');assert post(c,'orders/one/visits/'+visit['id']+'/review',approve=False,reason='').status_code==422
    assert post(c,'orders/one/visits/'+visit['id']+'/review',approve=True,reason='').status_code==200
    assert next(o for o in workspace(c)['orders'] if o['id']=='one')['stage']=='drawings'
    sign_in(c,'other');assert c.get('/api/sunroof/orders/one/documents/'+ids[0]).status_code==404


def test_im_reject_returns_visit_to_designer(api):
    c=prepare(api);sign_in(c,'designer')
    result=post(c,'orders/one/visits',workerId='w2',**slot()).json();v=next(o for o in result['orders'] if o['id']=='one')['visits'][0]
    assert v['status']=='pending'
    sign_in(c,'im');assert post(c,'orders/one/visits/'+v['id'],action='reject',reason='').status_code==422
    assert post(c,'orders/one/visits/'+v['id'],action='reject',reason='Unavailable; designer please rebook').status_code==200
    sign_in(c,'designer');assert post(c,'orders/one/visits',workerId='w1',**slot()).status_code==200


def test_payment_roundtrip_accounts_only_and_conflict_rollback(api):
    c=prepare(api);sign_in(c,'designer')
    result=post(c,'orders/one/receipts',amount=40000,milestone='production',reference='BANK-01',date='2026-11-13',destination='bank',mode='UPI').json()
    o=next(o for o in result['orders'] if o['id']=='one');rid=o['receipts'][0]['id'];assert o['balances']['production']==100000
    assert o['receipts'][0]['date']=='2026-11-13'
    assert o['receipts'][0]['destination']=='bank'
    assert o['receipts'][0]['mode']=='UPI'
    assert post(c,f'orders/one/receipts/{rid}/review',approve=True).status_code==403
    sign_in(c,'accounts');assert post(c,f'orders/one/receipts/{rid}/review',approve=False).status_code==422
    rev=workspace(c)['revision'];assert post(c,f'orders/one/receipts/{rid}/review',approve=True,notes='Matched against statement').status_code==200
    assert c.post('/api/sunroof/orders/one/receipts/'+rid+'/review',json={'revision':rev,'approve':True}).status_code==409
    sign_in(c,'designer');o=next(o for o in workspace(c)['orders'] if o['id']=='one');assert o['balances']['production']==60000
    assert 'confirmed by Accounts' in o['history'][-1]['text']
    assert o['receipts'][0]['notes']=='Matched against statement'
    assert post(c,'orders/one/receipts',amount=100,milestone='production',reference='BAD-DATE',date='not-a-date').status_code==422
    assert post(c,'orders/one/receipts',amount=100,milestone='production',reference='BAD-DEST',destination='elsewhere').status_code==422
    sign_in(c);legacy=c.get('/api/store').json();legacy['sunroof']['orders']=[]
    assert c.put('/api/store',json=legacy).status_code==422


def test_factory_accept_start_qc_and_shared_issue(api):
    c=prepare(api);sign_in(c,'factory')
    assert post(c,'orders/fac/factory',action='start').status_code==422
    for action in ['accept','start','complete']:
        r=post(c,'orders/fac/factory',action=action);assert r.status_code==200,r.text
    assert post(c,'orders/fac/factory',action='packed').status_code==422
    assert post(c,'orders/fac/factory',action='qc_fail',remedy='repair').status_code==422
    assert post(c,'orders/fac/factory',action='qc_fail',remedy='repair',reason='Surface finish').status_code==200
    assert post(c,'orders/fac/factory',action='packed').status_code==422
    assert post(c,'orders/fac/factory',action='issue',reason='Designer to check finish specification').status_code==200
    sign_in(c,'designer');o=next(o for o in workspace(c)['orders'] if o['id']=='fac');assert o['issues'][0]['text']=='Designer to check finish specification'


def test_cash_flow_totals_for_factory_without_receipt_details(api):
    c=prepare(api);sign_in(c,'designer')
    r=post(c,'orders/fac/receipts',amount=20000,milestone='production',reference='PRIVATE-REF',date='2026-11-13',destination='bank',mode='UPI')
    assert r.status_code==200
    o=next(o for o in r.json()['orders'] if o['id']=='fac');rid=o['receipts'][0]['id']
    assert o['cashFlow']['received']==0 and o['cashFlow']['pending']==20000
    sign_in(c,'accounts');assert post(c,f'orders/fac/receipts/{rid}/review',approve=True).status_code==200
    sign_in(c,'factory');result=workspace(c);assert len(result['orders'])==1
    o=result['orders'][0]
    assert 'receipts' not in o and 'dues' not in o
    assert 'PRIVATE-REF' not in str(o)
    assert o['cashFlow']['received']==20000
    assert o['cashFlow']['bank']==20000
    assert o['cashFlow']['pending']==0
    assert o['cashFlow']['production']['balance']==80000
    assert o['cashFlow']['dispatch']['balance']==130000  # cumulative: production + dispatch dues minus all confirmed
    assert post(c,f'orders/fac/receipts/{rid}/review',approve=False,reason='No').status_code==403


def drawings_order(api, **extra):
    client, engine, _ = api
    c = prepare(api)
    edit(engine, 'one', stage='drawings', shippingAddress='12 Park Road', city='Gurugram', state='Haryana', phone='9000000000', email='client@example.com', **extra)
    return c


def edit(engine, order_id, **fields):
    with engine.begin() as db:
        payload = db.scalar(select(state.c.payload))
        o = next(o for o in payload['sunroof']['orders'] if o['id'] == order_id)
        o.update(fields)
        db.execute(update(state).values(payload=payload))


def upload_drawings(c, order='one'):
    ids = []
    for kind, content, mime in [('cad', b'AC1032 test', 'application/acad'), ('client_pdf', b'%PDF-1.4\nClient', 'application/pdf')]:
        r = c.put(f'/api/sunroof/orders/{order}/documents', params={'revision': workspace(c)['revision'], 'kind': kind}, content=content, headers={'Content-Type': mime})
        assert r.status_code == 200, r.text
        ids.append(next(o for o in r.json()['orders'] if o['id'] == order)['documents'][-1]['id'])
    return ids


def one(c, order='one'): return next(o for o in workspace(c)['orders'] if o['id'] == order)
def key(c, order='one'): return one(c, order)['stageInfo']['key']


def test_drawing_versions_client_decision_and_v4_design_head(api):
    c = drawings_order(api); sign_in(c, 'designer')
    assert key(c) == 'measurement_done'
    assert post(c, 'orders/one/design-start').status_code == 200
    assert key(c) == 'design_in_progress'
    sign_in(c, 'worker')
    assert c.put('/api/sunroof/orders/one/documents', params={'revision': workspace(c)['revision'], 'kind': 'cad'}, content=b'AC1032', headers={'Content-Type': 'application/acad'}).status_code in (403, 404)
    sign_in(c, 'designer')
    for v in (1, 2, 3):
        cad, pdf = upload_drawings(c)
        assert post(c, 'orders/one/drawings', cad=cad, pdf=pdf).status_code == 200
        assert key(c) == 'approval_pending' and 'client' in one(c)['journey']
        assert post(c, 'orders/one/drawings', cad=cad, pdf=pdf).status_code == 422  # one open version at a time
        assert post(c, f'orders/one/drawings/{v}/client', approve=False, reason='').status_code == 422
        assert post(c, f'orders/one/drawings/{v}/client', approve=False, reason='Change colour').status_code == 200
    assert post(c, 'orders/one/drawings', cad=cad, pdf=pdf).status_code == 422  # files from an old version cannot be reused
    cad, pdf = upload_drawings(c)
    assert post(c, 'orders/one/drawings', cad=cad, pdf=pdf).status_code == 200
    assert 'Design Head' in one(c)['journey']
    assert post(c, 'orders/one/drawings/4/client', approve=True).status_code == 422
    assert post(c, 'orders/one/drawings/4/head', approve=True).status_code == 403
    sign_in(c, 'head'); assert any('V4 needs your approval' in n['text'] for n in workspace(c)['notifications'])
    assert post(c, 'orders/one/drawings/4/head', approve=True).status_code == 200
    sign_in(c, 'designer'); assert post(c, 'orders/one/drawings/4/client', approve=True).status_code == 200
    o = one(c); assert o['clientApproved'] and key(c) == 'production_payment_pending'


def test_client_link_email_whatsapp_and_public_decision(api):
    c = drawings_order(api, designStartedAt='2026-11-14T00:00:00+00:00'); sign_in(c, 'designer')
    cad, pdf = upload_drawings(c)
    post(c, 'orders/one/drawings', cad=cad, pdf=pdf)
    r = post(c, 'orders/one/drawings/1/send', email='new@example.com'); assert r.status_code == 200, r.text
    share = one(c)['drawings'][0]['share']
    assert share['link'].startswith('http') and '/client/' in share['link']
    assert share['whatsapp'].startswith('whatsapp://send?text=') and 'wa.me' in share['whatsappWeb']
    assert share['mail'].startswith(('sent', 'not sent'))  # no mailbox in tests; the link still works
    assert one(c)['email'] == 'new@example.com'
    token = share['link'].rsplit('/', 1)[1]
    sign_in(c, 'factory'); assert 'one' not in {o['id'] for o in workspace(c)['orders']}
    c.cookies.clear()
    page = c.get(f'/client/{token}'); assert page.status_code == 200 and 'Approve design' in page.text
    assert c.get(f'/client/{token}/file').status_code == 200
    origin = {}  # the test client already sends its own origin
    assert c.post(f'/client/{token}/decision', json={'approve': False}, headers=origin).status_code == 422
    assert c.post(f'/client/{token}/decision', json={'approve': True}, headers=origin).status_code == 200
    assert c.post(f'/client/{token}/decision', json={'approve': True}, headers=origin).status_code == 422
    assert c.get('/client/not-a-real-token').status_code == 404
    sign_in(c, 'designer'); o = one(c)
    assert o['clientApproved'] and any('approved V1 by link' in n['text'] for n in workspace(c)['notifications'])


def test_send_to_factory_gates_and_factory_can_move_required_date(api):
    c = drawings_order(api, clientApproved=True, designStartedAt='2026-11-14T00:00:00+00:00'); sign_in(c, 'designer')
    assert post(c, 'orders/one/handover').json()['error'].startswith('Production payment')
    post(c, 'orders/one/receipts', amount=100000, milestone='production', reference='FULL'); rid = one(c)['receipts'][0]['id']
    assert key(c) == 'production_payment_verification'
    sign_in(c, 'accounts'); assert any('Payment to verify' in n['text'] for n in workspace(c)['notifications'])
    assert post(c, f'orders/one/receipts/{rid}/review', approve=True).status_code == 200
    sign_in(c, 'designer'); assert key(c) == 'approved'
    assert 'needs the product' in post(c, 'orders/one/handover').json()['error']
    assert post(c, 'orders/one/dates', requiredDispatch='2026-12-20', inauguration='2027-01-10', rafterDispatch='2026-12-22').status_code == 200
    assert post(c, 'orders/one/dates', requiredDispatch='2026-12-20', inauguration='2027-01-10', rafterDispatch='2026-12-22').status_code == 422
    assert 'PDI is required' in post(c, 'orders/one/handover', pdiRequired=True).json()['error']
    r = post(c, 'orders/one/handover'); assert r.status_code == 200, r.text  # PDI defaults to not required
    assert key(c) == 'handover_to_factory' and 'factory email' in one(c)['history'][-1]['text']
    sign_in(c, 'factory'); assert any('New handover' in n['text'] for n in workspace(c)['notifications'])
    assert post(c, 'orders/one/dates', requiredDispatch='2026-12-28', inauguration='2030-01-01').status_code == 200
    o = one(c); assert o['dates']['requiredDispatch'] == '2026-12-28' and o['dates']['inauguration'] == '2027-01-10'


def test_handover_needs_shipping_address_and_gaps_are_listed(api):
    c = drawings_order(api, clientApproved=True, dues={'production': 0, 'dispatch': 0}, dates={'requiredDispatch': '2026-12-20'})
    edit(api[1], 'one', shippingAddress='', city='Mumbai', state='Dubai')
    sign_in(c, 'designer')
    gaps = one(c)['gaps']
    assert 'Shipping address' in gaps and any('Dubai' in g for g in gaps)
    assert 'Shipping address' in post(c, 'orders/one/handover').json()['error']
    assert post(c, 'orders/one/contact', shippingAddress='4 Marine Drive', state='Maharashtra').status_code == 200
    assert one(c)['gaps'] == [] and post(c, 'orders/one/handover').status_code == 200


def test_measurement_sees_no_money_and_reschedules_need_contact_and_are_counted(api):
    c = prepare(api); sign_in(c, 'designer')
    day = (datetime.now(timezone.utc) + timedelta(days=2)).date().isoformat()
    r = post(c, 'orders/one/visits', workerId='w2', date=day, slot=0); assert r.status_code == 200, r.text
    v = one(c)['visits'][0]; assert v['start'].endswith('09:00:00+05:30') and key(c) == 'measurement_in_progress'
    sign_in(c, 'im')
    o = workspace(c)['orders'][0]
    assert 'cashFlow' not in o and 'balances' not in o and 'dues' not in o
    assert any('Measurement assigned' in n['text'] for n in workspace(c)['notifications'])
    assert post(c, f'orders/one/visits/{v["id"]}', action='reschedule', reason='Client away', date=day, slot=1).status_code == 422
    for n in (1, 2, 3):
        d = (datetime.now(timezone.utc) + timedelta(days=3 + n)).date().isoformat()
        r = post(c, f'orders/one/visits/{v["id"]}', action='reschedule', reason='Client asked', contact='Client, by phone', date=d, slot=2)
        assert r.status_code == 200, r.text
        assert r.json()['orders'][0]['visits'][0]['flagged'] is (n >= 3)
    sign_in(c, 'designer'); h = one(c)
    assert h['visits'][0]['reschedules'] == 3 and len(h['visits'][0]['log']) == 3
    assert any('Flag: visit rescheduled 3 times' in x['text'] for x in h['history'])


def test_executive_can_reschedule_and_visit_progress_is_visible(api):
    c = prepare(api); sign_in(c, 'designer')
    v = post(c, 'orders/one/visits', workerId='w1', **slot()).json()['orders'][0]['visits'][0]
    sign_in(c, 'worker')
    d = (datetime.now(timezone.utc) + timedelta(days=5)).date().isoformat()
    assert post(c, f'orders/one/visits/{v["id"]}', action='reschedule', reason='Traffic', contact='Client', date=d, slot=0).status_code == 200
    sign_in(c, 'designer'); assert 'measurement_in_progress' == key(c)


def test_depart_arrive_and_lateness(api):
    c = prepare(api); client, engine, _ = api
    past = datetime.now(timezone.utc) - timedelta(minutes=20)
    edit(engine, 'one', visits=[{'id': 'v1', 'kind': 'measurement', 'workerId': 'w1', 'start': past.isoformat(), 'end': (past + timedelta(hours=2)).isoformat(), 'status': 'confirmed', 'checklist': [], 'documents': []}])
    sign_in(c, 'worker')
    assert post(c, 'orders/one/visits/v1', action='arrive', latitude=28.6, longitude=77.2).status_code == 200
    sign_in(c, 'designer'); o = one(c)
    assert o['visits'][0]['status'] == 'arrived' and o['visits'][0]['lateMinutes'] >= 19
    assert 'reached site' in o['journey'] and 'min late' in o['history'][-1]['text']


def test_calendar_regions_and_auto_measurement_booking(api):
    c = prepare(api); client, engine, _ = api
    edit(engine, 'one', city='Gurugram'); edit(engine, 'two', city='Pune')
    sign_in(c, 'head')
    assert post(c, 'staff/w1', region='Delhi NCR').status_code == 200
    assert post(c, 'staff/w2', region='Mumbai').status_code == 422  # only in-house executives cover a region
    sign_in(c, 'designer')
    cal = c.get('/api/sunroof/calendar', params={'orderId': 'one', 'days': 3}).json()
    assert cal['slots'] == [['09:00', '12:00'], ['13:00', '16:00'], ['17:00', '19:00']]
    assert len(cal['people']) == 2 and all(len(p['days']) == 3 and len(p['days'][0]['slots']) == 3 for p in cal['people'])
    assert cal['suggestion']['workerId'] == 'w1' and cal['people'][0]['suggested']  # Delhi NCR -> in-house executive
    r = post(c, 'orders/one/visits/auto'); assert r.status_code == 200, r.text
    v = one(c)['visits'][0]; assert v['workerId'] == 'w1' and v['status'] == 'confirmed'
    cal = c.get('/api/sunroof/calendar', params={'orderId': 'one', 'days': 14}).json()
    assert len([s for p in cal['people'] if p['workerId'] == 'w1' for d in p['days'] for s in d['slots'] if s == 'busy']) == 1
    sign_in(c, 'other')
    assert c.get('/api/sunroof/calendar', params={'orderId': 'two'}).json()['suggestion']['workerId'] == 'w2'  # other cities -> IMs
    sign_in(c, 'accounts'); assert c.get('/api/sunroof/calendar').status_code == 403


def test_skill_matrix_presence_and_auto_assignment(api):
    c = prepare(api); client, engine, _ = api
    edit(engine, 'one', designerId='', stage='assignment', celebrity=True)
    sign_in(c, 'head')
    assert post(c, 'staff/d1', skills={'celebrity': 3}).status_code == 200
    assert post(c, 'staff/d2', skills={'celebrity': 5, 'normalClient': 4}).status_code == 200
    assert post(c, 'staff/d2', skills={'celebrity': 9}).status_code == 422
    assert post(c, 'staff/w1', skills={'celebrity': 3}).status_code == 422
    ranking = c.get('/api/sunroof/orders/one/designer-ranking').json()['ranking']
    assert ranking[0]['designerId'] == 'd2' and ranking[0]['eligible'] and not ranking[1]['eligible']
    assert post(c, 'orders/one/auto-assign').status_code == 200
    o = one(c); assert o['designerId'] == 'd2' and key(c) == 'measurement_to_assign' and 'auto-assigned' in o['history'][-1]['text']
    sign_in(c, 'other'); assert any('auto-assigned' in n['text'] for n in workspace(c)['notifications'])
    # Punch-in: when someone is punched in, only punched-in designers are considered.
    edit(engine, 'two', designerId='', stage='assignment')
    sign_in(c, 'head'); assert post(c, 'staff/d1', skills={'normalClient': 4}).status_code == 200
    sign_in(c, 'designer'); assert post(c, 'presence', available=True).status_code == 200
    assert post(c, 'presence', available=True, staffId='d2').status_code == 403
    sign_in(c, 'head'); assert post(c, 'auto-assign').status_code == 200
    assert one(c, 'two')['designerId'] == 'd1'
    assert next(d for d in workspace(c)['designers'] if d['id'] == 'd1')['available'] is True


def test_revenue_target_allocation(api):
    from backend import sunroof_rules as R
    c = prepare(api); client, engine, _ = api
    L = R.LAKH; now = datetime.now(timezone.utc).isoformat()
    # The Design Head's example: two qualified designers already past Rs 40 lakh this month, one at Rs 25 lakh.
    with engine.begin() as db:
        payload = db.scalar(select(state.c.payload)); data = payload['sunroof']
        data['designers'] = [{'id': f'd{i}', 'name': n, 'location': '', 'skills': {'celebrity': 5, 'hni': 5, 'normalClient': 5}} for i, n in ((1, 'Designer'), (2, 'Other'), (3, 'Third'))] + \
                            [{'id': 'd4', 'name': 'Trainee', 'location': '', 'skills': {'celebrity': 0, 'hni': 0, 'normalClient': 2}}]
        data['orders'] = [o for o in data['orders'] if o['id'] == 'one'] + [
            {'id': f'past{i}', 'reference': f'P{i}', 'client': 'Past', 'designerId': d, 'value': v * L, 'assignedAt': now, 'stage': 'drawings', 'history': [], 'models': []}
            for i, (d, v) in enumerate((('d1', 45), ('d2', 47), ('d3', 25)))]
        data['orders'][0].update(designerId='', stage='assignment', clientType='celebrity', value=10 * L)
        db.execute(update(state).values(payload=payload))
    sign_in(c, 'head')
    ranking = c.get('/api/sunroof/orders/one/designer-ranking').json()['ranking']
    assert [r['designerId'] for r in ranking[:3]] == ['d3', 'd1', 'd2'] and not ranking[3]['eligible']
    assert post(c, 'orders/one/auto-assign').status_code == 200
    o = one(c); assert o['designerId'] == 'd3' and 'most room under the monthly target' in o['history'][-1]['text']
    # The revenue figures behind that choice are in the Design Head's ranking, not in the order history.
    assert '₹' not in o['history'][-1]['text']
    d3 = next(d for d in workspace(c)['designers'] if d['id'] == 'd3'); assert d3['monthAssigned'] == 35 * L and d3['monthTarget'] == 40 * L
    assert post(c, 'staff/d2', target=60 * L).status_code == 200
    assert post(c, 'staff/w1', target=60 * L).status_code == 422
    assert post(c, 'allocation', monthlyTarget=40 * L, minimumSkill=4).status_code == 200


def test_nobody_rated_blocks_auto_assignment(api):
    c = prepare(api); client, engine, _ = api
    edit(engine, 'one', designerId='', stage='assignment')
    sign_in(c, 'head')
    assert 'skill matrix' in post(c, 'orders/one/auto-assign').json()['error']


def test_qc_failure_returns_to_production_then_rafters_then_consoles(api):
    c = prepare(api); client, engine, _ = api
    edit(engine, 'fac', dues={'production': 100000, 'rafter': 30000, 'dispatch': 20000})
    sign_in(c, 'factory')
    for a in ['accept', 'start', 'complete']: assert post(c, 'orders/fac/factory', action=a).status_code == 200
    assert post(c, 'orders/fac/factory', action='qc_fail', remedy='replace', reason='Crack').status_code == 200
    assert key(c, 'fac') == 'production_started' and 'replace' in one(c, 'fac')['journey']
    for a in ['complete', 'qc_pass', 'packed']: assert post(c, 'orders/fac/factory', action=a).status_code == 200
    sign_in(c, 'designer')
    assert key(c, 'fac') == 'rafter_payment_pending'
    assert post(c, 'orders/fac/dispatch', part='rafter', action='request').json()['error'].startswith('The dispatch payment')
    post(c, 'orders/fac/receipts', amount=130000, milestone='rafter', reference='RAFTER'); rid = one(c, 'fac')['receipts'][0]['id']
    assert key(c, 'fac') == 'rafter_payment_verification'
    sign_in(c, 'accounts'); assert post(c, f'orders/fac/receipts/{rid}/review', approve=True).status_code == 200
    sign_in(c, 'designer'); assert key(c, 'fac') == 'dispatch_pending'  # verified payment requests dispatch automatically
    assert post(c, 'orders/fac/dispatch', part='rafter', action='ready').status_code == 403
    sign_in(c, 'factory')
    assert post(c, 'orders/fac/dispatch', part='console', action='ready').status_code == 422
    assert post(c, 'orders/fac/dispatch', part='rafter', action='dispatched').status_code == 422
    assert post(c, 'orders/fac/dispatch', part='rafter', action='ready').status_code == 200
    sign_in(c, 'designer'); assert key(c, 'fac') == 'ready_to_dispatch'
    sign_in(c, 'factory'); assert post(c, 'orders/fac/dispatch', part='rafter', action='dispatched').status_code == 200
    sign_in(c, 'designer'); o = one(c, 'fac'); assert o['journey'].startswith('Console dispatch payment')
    post(c, 'orders/fac/receipts', amount=20000, milestone='dispatch', reference='CONSOLE'); rid = [r for r in one(c, 'fac')['receipts'] if r['reference'] == 'CONSOLE'][0]['id']
    sign_in(c, 'accounts'); post(c, f'orders/fac/receipts/{rid}/review', approve=True)
    sign_in(c, 'factory')
    for a in ['ready', 'dispatched']: assert post(c, 'orders/fac/dispatch', part='console', action=a).status_code == 200
    sign_in(c, 'designer'); o = one(c, 'fac')
    assert o['stage'] == 'dispatched' and key(c, 'fac') == 'dispatched'
    assert any('Consoles dispatched' in n['text'] for n in workspace(c)['notifications'])


def test_designer_adds_area_with_its_own_workflow(api):
    c = prepare(api); sign_in(c, 'designer')
    r = post(c, 'orders/one/areas', name='Pantry', models=[{'code': 'P1', 'quantity': 1}]); assert r.status_code == 200, r.text
    area = next(o for o in workspace(c)['orders'] if o.get('parentId') == 'one')
    assert area['reference'] == 'one/2' and area['designerId'] == 'd1' and area['shipWithParent'] and area['stage'] == 'measurement'
    assert 'cashFlow' in area and area['partCodes'] == {'rafter': 'one/2-R', 'console': 'one/2-C'}
    assert post(c, f"orders/{area['id']}/areas", name='Deck').status_code == 200
    assert {o['reference'] for o in workspace(c)['orders'] if o.get('parentId') == 'one'} == {'one/2', 'one/3'}
    sign_in(c, 'other'); assert post(c, 'orders/one/areas', name='X').status_code == 404


def test_rules_plan_targets_and_search():
    from backend import sunroof_rules as R
    o = {'value': 1000000, 'plan': 'SM', 'receivedBeforeDesign': 150000, 'receipts': []}
    assert R.targets(o) == {'production': 800000, 'rafter': 1000000, 'dispatch': 1000000}
    assert R.balance(o, 'production') == 650000  # booking arrears stay inside the production gate
    f = {'value': 1000000, 'plan': 'Founder'}
    assert R.targets(f) == {'production': 800000, 'rafter': 950000, 'dispatch': 1000000}
    assert R.targets({'plan': 'SM'})['production'] is None
    from backend.sunroof import search_text
    assert 'architect anand' in search_text({'reference': 'R1', 'client': 'X', 'architect': 'Architect Anand', 'aliases': ['Shivang']})


def test_zoho_staff_merge_keeps_crm_fields():
    from backend.sunroof_zoho import merge
    data = {'designers': [{'id': 'zoho-1', 'name': 'Old', 'location': 'Delhi', 'skills': {'celebrity': 5}}], 'workers': []}
    added = merge(data, [{'zohoId': '1', 'name': 'New name', 'kind': 'designer', 'location': ''},
                         {'zohoId': '2', 'name': 'IM', 'kind': 'installation_manager', 'location': 'Pune'}])
    assert added == 1 and data['designers'][0] == {'id': 'zoho-1', 'name': 'New name', 'location': 'Delhi', 'skills': {'celebrity': 5}}
    assert data['workers'][0]['kind'] == 'installation_manager' and data['workers'][0]['id'] == 'zoho-2'


SHEET = """Sunrooof Designer Skill Matrix,,,,,,,,,,,,,,,,
Design head: enter 0-5,,,,,,,,,,,,,,,,
Team average per skill /5,,3.29,3.29,3.71,3.71,3.71,3.57,2.86,3.14,,,,,,,
Sr. No.,Designer Name,Geography /5,Workload Handling /5,Residential /5,Commercial /5,Property Size /5,Normal Client /5,Celebrity Client /5,HNI Client /5,Total /40,Average /5,Skills Rated /8,Rated By,Review Date,Review Notes,Zoho User ID
1,Designer,3,4,5,5,5,5,3,4,34,4.25,8,,,Not for celebrity clients,111
2,Other,5,5,5,5,5,5,5,5,40,5.00,8,,,Handles celebrity clients,222
3,Nobody,1,,,,,,,,,,,,,,999
"""


def test_skill_matrix_sheet_import_drives_allocation(api):
    c = prepare(api); client, engine, _ = api
    edit(engine, 'one', designerId='', stage='assignment', clientType='celebrity')
    sign_in(c, 'designer')
    r = c.post('/api/sunroof/skill-matrix', params={'revision': workspace(c)['revision']}, content=SHEET.encode())
    assert r.status_code == 403
    sign_in(c, 'head')
    r = c.post('/api/sunroof/skill-matrix', params={'revision': workspace(c)['revision']}, content=SHEET.encode()); assert r.status_code == 200, r.text
    d = {x['id']: x for x in workspace(c)['designers']}
    assert d['d1']['skills']['hni'] == 4 and d['d2']['skillNotes'] == 'Handles celebrity clients'
    ranking = c.get('/api/sunroof/orders/one/designer-ranking').json()['ranking']
    assert [x['designerId'] for x in ranking] == ['d2', 'd1'] and ranking[0]['traits'] == ['celebrity']
    assert ranking[0]['eligible'] and not ranking[1]['eligible']  # a 3 for celebrity does not qualify
    assert c.post('/api/sunroof/skill-matrix', params={'revision': workspace(c)['revision']}, content=b'a,b\n1,2').status_code == 422


def test_skill_sheet_parser_and_traits():
    from backend import sunroof_rules as R
    rows = R.parse_skill_sheet(SHEET)
    assert rows[0] == {'zohoId': '111', 'name': 'Designer', 'notes': 'Not for celebrity clients', 'skills': {'geography': 3, 'workload': 4, 'residential': 5, 'commercial': 5, 'propertySize': 5, 'normalClient': 5, 'celebrity': 3, 'hni': 4}}
    assert rows[2]['skills'] == {'geography': 1}  # blank = unrated
    assert R.traits({'clientType': 'hni', 'country': 'UAE', 'projectType': 'commercial', 'complex': True}, R.DEFAULT_ALLOCATION) == ['hni', 'geography', 'commercial', 'propertySize']
    assert R.traits({}, R.DEFAULT_ALLOCATION) == ['normalClient']


def test_task_list_shows_to_me_by_me_due_and_reports(api):
    c = prepare(api); sign_in(c, 'designer')
    day = (datetime.now(timezone.utc) + timedelta(days=2)).date().isoformat()
    assert post(c, 'orders/one/visits', workerId='w1', date=day, slot=1).status_code == 200
    mine = workspace(c)['tasks']
    by_me = next(t for t in mine['byMe'] if t['orderId'] == 'one')
    assert by_me['title'] == 'Do the measurement visit' and by_me['to'] == 'Executive' and by_me['by'] == 'Designer' and by_me['due'] == day
    assert not any(t['orderId'] == 'one' for t in mine['toMe'])
    sign_in(c, 'worker')
    t = next(t for t in workspace(c)['tasks']['toMe'] if t['orderId'] == 'one')
    assert t['by'] == 'Designer' and t['due'] == day and not t['overdue']
    assert post(c, 'tasks/one/report', status='not_done').status_code == 422
    assert post(c, 'tasks/one/report', status='done', note='Measured, uploading drawings').status_code == 200
    sign_in(c, 'other'); assert post(c, 'tasks/one/report', status='done').status_code == 404
    sign_in(c, 'accounts'); assert post(c, 'tasks/one/report', status='done').status_code == 403
    sign_in(c, 'designer')
    assert any('Executive: Do the measurement visit — done' in n['text'] for n in workspace(c)['notifications'])
    assert next(t for t in workspace(c)['tasks']['byMe'] if t['orderId'] == 'one')['report']['status'] == 'done'
    # When the work actually moves on, the task closes and the next one opens for its owner.
    sign_in(c, 'head'); assert post(c, 'orders/one/assignment', designerId='d1').status_code == 200
    edit(api[1], 'one', stage='drawings', visits=[])
    sign_in(c, 'designer'); assert post(c, 'orders/one/design-start').status_code == 200
    mine = workspace(c)['tasks']
    assert next(t for t in mine['toMe'] if t['orderId'] == 'one')['title'] == 'Make and submit the next drawing version'
    closed = next(t for t in mine['done'] if t['title'] == 'Do the measurement visit')
    assert closed['closedAt'] and closed['closedBy'] == 'Designer' and closed['report']['status'] == 'done'


def test_bell_counts_hides_clears_and_skips_repeats(api):
    c = prepare(api); sign_in(c, 'designer')
    for ref, amount in (('A', 100), ('B', 200)):
        post(c, 'orders/one/receipts', amount=amount, milestone='production', reference=ref)
    sign_in(c, 'accounts')
    bell = workspace(c)['notifications']
    assert len(bell) == 2 and all(n['unread'] and n['column'] == 'payments' for n in bell)
    assert post(c, 'notifications/seen').status_code == 200
    assert not any(n['unread'] for n in workspace(c)['notifications'])
    assert post(c, 'notifications/hide', ids=[bell[0]['id']]).status_code == 200
    assert len(workspace(c)['notifications']) == 1
    assert post(c, 'notifications/hide', column='payments').status_code == 200
    assert workspace(c)['notifications'] == []
    assert post(c, 'notifications/hide', column='payments').status_code == 422
    sign_in(c, 'designer')  # hiding is per person
    sign_in(c, 'head'); assert post(c, 'orders/one/assignment', designerId='d1').status_code == 200
    assert post(c, 'orders/one/assignment', designerId='d1').status_code == 200
    sign_in(c, 'designer')
    texts = [n['text'] for n in workspace(c)['notifications'] if n['orderId'] == 'one']
    assert texts.count('Designer assigned: Designer') == 1  # the same line twice for one client shows once


# ---------------------------------------------------------------- upgrade Phase 2 (audit A-04 ... A-23)

def test_saving_some_dates_keeps_the_others(api):
    # A-04: the dates form used to clear every date it did not send.
    c = prepare(api); sign_in(c, 'designer')
    assert post(c, 'orders/one/dates', requiredDispatch='2026-12-20', rafterDispatch='2026-12-10', consoleDispatch='2026-12-18').status_code == 200
    assert post(c, 'orders/one/dates', inauguration='2027-01-05').status_code == 200
    dates = one(c)['dates']
    assert dates['rafterDispatch'] == '2026-12-10' and dates['consoleDispatch'] == '2026-12-18' and dates['requiredDispatch'] == '2026-12-20'
    assert post(c, 'orders/one/dates', rafterDispatch=None).status_code == 200  # sent as null clears it
    assert one(c)['dates']['rafterDispatch'] is None and one(c)['dates']['consoleDispatch'] == '2026-12-18'
    assert post(c, 'orders/one/dates').status_code == 422  # nothing sent, nothing changed


def test_factory_issue_blocks_until_resolved_by_factory_or_design_head(api):
    # A-05, owner 16 Nov: an open issue blocks production; Factory or the Design Head resolves it with a note.
    c = prepare(api); sign_in(c, 'factory')
    assert post(c, 'orders/fac/factory', action='accept').status_code == 200
    assert post(c, 'orders/fac/factory', action='issue', reason='Glass size mismatch').status_code == 200
    assert post(c, 'orders/fac/factory', action='start').status_code == 422
    issue = one(c, 'fac')['issues'][0]
    sign_in(c, 'designer')
    assert post(c, 'orders/fac/factory', action='resolve', issueId=issue['id'], reason='Fixed').status_code == 403
    sign_in(c, 'head')
    assert post(c, 'orders/fac/factory', action='start').status_code == 403  # the Design Head only resolves
    assert post(c, 'orders/fac/factory', action='resolve', issueId=issue['id']).status_code == 422  # note required
    assert post(c, 'orders/fac/factory', action='resolve', issueId=issue['id'], reason='Size confirmed with client').status_code == 200
    assert post(c, 'orders/fac/factory', action='resolve', issueId=issue['id'], reason='again').status_code == 422
    sign_in(c, 'factory')
    resolved = one(c, 'fac')['issues'][0]
    assert resolved['status'] == 'resolved' and resolved['resolution'] == 'Size confirmed with client'
    assert post(c, 'orders/fac/factory', action='start').status_code == 200


def test_unrelated_saves_and_the_bell_do_not_cause_conflicts(api):
    # A-06: one global revision used to turn any save anywhere into a 409 for everyone else.
    c = prepare(api); sign_in(c, 'designer')
    old = workspace(c)['revision']
    sign_in(c, 'other')
    assert post(c, 'orders/two/profile', clientType='hni').status_code == 200   # another order changes
    assert post(c, 'notifications/seen').status_code == 200                     # someone opens the bell
    sign_in(c, 'designer')
    r = c.post('/api/sunroof/orders/one/profile', json={'revision': old, 'clientType': 'celebrity'})
    assert r.status_code == 200, r.text                                         # own order untouched: accepted
    r = c.post('/api/sunroof/orders/one/profile', json={'revision': old, 'projectType': 'commercial'})
    assert r.status_code == 409                                                 # same order changed since: refused
    assert c.post('/api/sunroof/notifications/seen', json={'revision': old}).status_code == 200  # personal: always fine
    assert c.post('/api/sunroof/allocation', json={'revision': old, 'monthlyTarget': 1, 'minimumSkill': 4}).status_code == 403


def test_client_link_ignores_forwarded_host(api, monkeypatch):
    # A-07: a client link must never take its address from request headers.
    monkeypatch.delenv('CRM_PUBLIC_URL', raising=False)
    c = drawings_order(api, designStartedAt='2026-11-14T00:00:00+00:00'); sign_in(c, 'designer')
    cad, pdf = upload_drawings(c)
    post(c, 'orders/one/drawings', cad=cad, pdf=pdf)
    r = c.post('/api/sunroof/orders/one/drawings/1/send', json={'revision': workspace(c)['revision']}, headers={'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https'})
    assert r.status_code == 200, r.text
    link = one(c)['drawings'][0]['share']['link']
    assert 'evil.example' not in link and '/client/' in link


def test_only_the_design_head_sees_designer_revenue(api):
    # A-11: Measurement sees no money; designer revenue against target is allocation data.
    c = prepare(api)
    for who, visible in (('head', True), ('a', True), ('designer', False), ('worker', False), ('factory', False), ('accounts', False)):
        sign_in(c, who)
        d = workspace(c)['designers'][0]
        assert ('monthAssigned' in d) is visible and ('monthTarget' in d) is visible, who


def test_area_models_are_validated(api):
    # A-22: area model lines were stored as any JSON.
    c = prepare(api); sign_in(c, 'designer')
    assert post(c, 'orders/one/areas', name='Terrace', models=[{'code': 'A', 'quantity': 0}]).status_code == 422
    assert post(c, 'orders/one/areas', name='Terrace', models=[{'code': 'A', 'quantity': 1, 'price': 5}]).status_code == 422
    r = post(c, 'orders/one/areas', name='Terrace', models=[{'code': 'A', 'quantity': 2}]); assert r.status_code == 200, r.text
    area = next(o for o in r.json()['orders'] if o.get('parentId') == 'one')
    assert area['models'] == [{'code': 'A', 'quantity': 2}]


def test_visit_whose_person_was_removed_gives_a_clear_error(api):
    # A-23: used to raise StopIteration (500).
    c = prepare(api)
    start = datetime.now(timezone.utc) + timedelta(days=2)
    edit(api[1], 'one', visits=[{'id': 'v-gone', 'kind': 'measurement', 'workerId': 'gone', 'start': start.isoformat(),
                                 'end': (start + timedelta(hours=2)).isoformat(), 'status': 'confirmed', 'checklist': [], 'documents': []}])
    sign_in(c)
    r = post(c, 'orders/one/visits/v-gone', action='depart'); assert r.status_code == 422 and 'no longer' in r.json()['error']


def test_audit_rows_name_the_action(api):
    # A-21: audit rows used to say only "sunroof.department.update".
    from backend.models import audit
    c = prepare(api); sign_in(c, 'designer')
    rid = post(c, 'orders/one/receipts', amount=100, milestone='production', reference='AUD-1').json()['orders']
    rid = next(o for o in rid if o['id'] == 'one')['receipts'][0]['id']
    sign_in(c, 'accounts'); post(c, f'orders/one/receipts/{rid}/review', approve=False, reason='Not in statement')
    with api[1].connect() as db:
        actions = [r.action for r in db.execute(select(audit.c.action, audit.c.resource)) if r.resource == 'one']
    assert 'sunroof.orders.receipts' in actions and 'sunroof.orders.receipts.review.reject' in actions


def test_unstamped_orders_stay_strict_and_history_has_no_revenue(api):
    # Security review: orders without `rev` (from before the per-order rule, or written by scripts) must not accept stale saves;
    # the auto-assign history line must not carry revenue figures.
    c = prepare(api); sign_in(c, 'designer')
    old = workspace(c)['revision']
    edit(api[1], 'one', clientType='hni')  # a write that does not stamp rev (like a script)
    with api[1].begin() as db: db.execute(update(state).values(rev=state.c.rev + 1))
    assert c.post('/api/sunroof/orders/one/profile', json={'revision': old, 'projectType': 'commercial'}).status_code == 409
    sign_in(c, 'head')
    edit(api[1], 'two', designerId='', stage='assignment')
    with api[1].begin() as db:
        payload = db.scalar(select(state.c.payload))
        for d in payload['sunroof']['designers']: d['skills'] = {k: 5 for k in ('normalClient', 'residential', 'commercial', 'hni', 'celebrity', 'geography', 'propertySize', 'workload')}
        db.execute(update(state).values(payload=payload))
    r = post(c, 'orders/two/auto-assign'); assert r.status_code == 200, r.text
    text = next(o for o in r.json()['orders'] if o['id'] == 'two')['history'][-1]['text']
    assert 'auto-assigned' in text and '₹' not in text and 'lakh' not in text


def test_hosted_client_links_need_a_public_url(api, monkeypatch):
    from backend.config import Settings
    import backend.sunroof as S
    monkeypatch.delenv('CRM_PUBLIC_URL', raising=False)
    c = drawings_order(api, designStartedAt='2026-11-14T00:00:00+00:00'); sign_in(c, 'designer')
    cad, pdf = upload_drawings(c); post(c, 'orders/one/drawings', cad=cad, pdf=pdf)
    app = c.app
    route = next(r for r in app.routes if getattr(r, 'path', '') == '/api/sunroof/orders/{order_id}/drawings/{version}/send')
    closure = {name: cell.cell_contents for name, cell in zip(route.endpoint.__code__.co_freevars, route.endpoint.__closure__ or ())}
    settings = closure['public_base'].__closure__[0].cell_contents if 'public_base' in closure else None
    assert settings is not None and settings.environment == 'development'
    object.__setattr__(settings, 'environment', 'production')
    try:
        assert post(c, 'orders/one/drawings/1/send').status_code == 503
        monkeypatch.setenv('CRM_PUBLIC_URL', 'https://crm.sunrooof.example')
        r = post(c, 'orders/one/drawings/1/send'); assert r.status_code == 200, r.text
        assert one(c)['drawings'][0]['share']['link'].startswith('https://crm.sunrooof.example/client/')
    finally:
        object.__setattr__(settings, 'environment', 'development')


def test_bell_does_not_make_team_and_rules_saves_stale_and_measurement_gets_no_money(api):
    # Code review: opening the bell (personal) must not turn the Design Head's rules/team saves into 409s;
    # a real staff change still does. Measurement gets no allocation (a money figure) and no designer HR data.
    c = prepare(api); sign_in(c, 'head')
    assert post(c, 'allocation', monthlyTarget=400000000, minimumSkill=4).status_code == 200  # stamps shared data
    old = workspace(c)['revision']
    sign_in(c, 'designer'); assert post(c, 'notifications/seen').status_code == 200
    sign_in(c, 'head')
    assert c.post('/api/sunroof/allocation', json={'revision': old, 'monthlyTarget': 400000000, 'minimumSkill': 3}).status_code == 200
    old = workspace(c)['revision']
    assert post(c, 'staff/d1', location='Noida').status_code == 200
    assert c.post('/api/sunroof/allocation', json={'revision': old, 'monthlyTarget': 400000000, 'minimumSkill': 4}).status_code == 409
    sign_in(c, 'worker'); w = workspace(c)
    assert w['allocation'] is None and all('payGrade' not in d and 'skillNotes' not in d for d in w['designers'])


def test_client_link_closes_after_the_decision(api):
    # Security review: once decided, the link only says so; the PDF is refused.
    c = drawings_order(api, designStartedAt='2026-11-14T00:00:00+00:00'); sign_in(c, 'designer')
    cad, pdf = upload_drawings(c); post(c, 'orders/one/drawings', cad=cad, pdf=pdf)
    post(c, 'orders/one/drawings/1/send', email='client@example.com')
    token = one(c)['drawings'][0]['share']['link'].rsplit('/', 1)[1]
    c.cookies.clear()
    assert c.get(f'/client/{token}/file').status_code == 200
    assert c.post(f'/client/{token}/decision', json={'approve': True, 'reason': ''}).status_code == 200
    page = c.get(f'/client/{token}')
    assert page.status_code == 200 and 'You approved this design' in page.text and '/file' not in page.text
    assert c.get(f'/client/{token}/file').status_code == 410
    assert c.post(f'/client/{token}/decision', json={'approve': True, 'reason': ''}).status_code == 422


def test_measurement_gets_only_its_own_visit_files(api):
    # Security review: visit people see and download only their own visits' files, not CAD or client PDFs.
    c = drawings_order(api, designStartedAt='2026-11-14T00:00:00+00:00', clientApproved=True); sign_in(c, 'designer')
    cad, pdf = upload_drawings(c)
    start = datetime.now(timezone.utc) + timedelta(days=2)
    edit(api[1], 'one', visits=[{'id': 'pv', 'kind': 'pdi', 'workerId': 'w1', 'start': start.isoformat(), 'end': (start + timedelta(hours=2)).isoformat(),
                                 'status': 'confirmed', 'checklist': [], 'documents': []}])
    sign_in(c, 'worker')
    o = one(c)
    assert all(d.get('visitId') == 'pv' for d in o.get('documents', []))
    assert c.get(f'/api/sunroof/orders/one/documents/{cad}').status_code == 404
    assert c.get(f'/api/sunroof/orders/one/documents/{pdf}').status_code == 404
    sign_in(c, 'designer'); assert c.get(f'/api/sunroof/orders/one/documents/{pdf}').status_code == 200


def test_factory_gets_the_accept_task_and_done_keeps_every_closed_task(api):
    # End-to-end test (16 Nov 2026): "Accept the handover" went to the designer; Done showed only the last 10 per order.
    c = prepare(api); sign_in(c, 'factory')
    assert any(t['title'] == 'Accept the handover' for t in workspace(c)['tasks']['toMe'])
    sign_in(c, 'designer')
    assert not any(t['title'] == 'Accept the handover' for t in workspace(c)['tasks']['toMe'])
    with api[1].begin() as db:
        payload = db.scalar(select(state.c.payload))
        o = next(o for o in payload['sunroof']['orders'] if o['id'] == 'one')
        o['taskLog'] = [{'id': f't{i}', 'key': 'x', 'title': f'Old task {i}', 'to': 'designer:d1', 'due': None, 'by': '', 'byId': '', 'since': '', 'closedAt': f'2026-11-{10 + i % 5:02d}T00:00:00+00:00'} for i in range(15)]
        db.execute(update(state).values(payload=payload))
    assert len([t for t in workspace(c)['tasks']['done'] if t['title'].startswith('Old task')]) == 15


def test_operator_links_a_login_to_its_department(api):
    # Go-live: logins are linked with `python -m backend.sunroof_member` (no screen for this yet).
    from backend.sunroof_member import link, staff
    from backend.models import credentials
    c = prepare(api)
    with api[1].begin() as db:
        db.execute(insert(users).values(id='newbie', role='assigned', active=1))
        db.execute(insert(credentials).values(user_id='newbie', email='new.designer@example.com', password_hash='synthetic-not-used'))
    assert ('design', 'd1', 'Designer') in staff(api[1])
    with pytest.raises(ValueError): link(api[1], 'nobody@example.com', 'design', 'd1')
    with pytest.raises(ValueError): link(api[1], 'new.designer@example.com', 'design', 'no-such-staff')
    assert link(api[1], 'NEW.designer@example.com', 'design', 'd2') == 'newbie'
    with api[1].connect() as db:
        members = db.scalar(select(state.c.payload))['sunroof']['members']
    assert {'userId': 'newbie', 'department': 'design', 'staffId': 'd2'} in members
    link(api[1], 'new.designer@example.com', 'accounts', 'ignored')  # re-linking replaces; staff id dropped for Accounts
    with api[1].connect() as db:
        mine = [m for m in db.scalar(select(state.c.payload))['sunroof']['members'] if m['userId'] == 'newbie']
    assert mine == [{'userId': 'newbie', 'department': 'accounts', 'staffId': ''}]


def test_signed_upload_flow_registers_checked_files(api, tmp_path):
    # Hosting (16 Nov 2026): files go straight to storage, then are registered; the server re-checks size and content.
    import uuid as _uuid
    c = drawings_order(api, designStartedAt='2026-11-14T00:00:00+00:00'); sign_in(c, 'designer')
    ticket = post(c, 'orders/one/documents/upload-url', kind='cad', contentType='application/acad', size=10)
    assert ticket.status_code == 200 and ticket.json() == {'direct': True}  # development: direct upload
    assert post(c, 'orders/one/documents/upload-url', kind='photo', contentType='image/png', size=10).status_code == 403  # Design cannot add visit photos
    folder = tmp_path / 'uploads' / 'sunroof'; folder.mkdir(parents=True, exist_ok=True)
    good = f'{_uuid.uuid4()}.dwg'; (folder / good).write_bytes(b'AC1032' + b'\0' * 10)
    bad = f'{_uuid.uuid4()}.pdf'; (folder / bad).write_bytes(b'<html>not a pdf')
    r = post(c, 'orders/one/documents/register', kind='cad', name=good, contentType='application/acad')
    assert r.status_code == 200, r.text
    assert any(d['filename'] == good and d['kind'] == 'cad' for d in one(c)['documents'])
    assert post(c, 'orders/one/documents/register', kind='client_pdf', name=bad, contentType='application/pdf').status_code == 422
    assert not (folder / bad).exists()  # refused files are removed from storage
    assert post(c, 'orders/one/documents/register', kind='cad', name='../../etc/passwd', contentType='application/acad').status_code == 422
    sign_in(c, 'other')
    other = f'{_uuid.uuid4()}.pdf'; (folder / other).write_bytes(b'%PDF-1.4\n%%EOF')
    assert post(c, 'orders/one/documents/register', kind='client_pdf', name=other, contentType='application/pdf').status_code == 404


def test_init_creates_an_empty_workspace_once(tmp_path):
    from sqlalchemy import create_engine
    from backend.models import metadata
    from backend.sunroof_init import init
    engine = create_engine('sqlite:///' + str(tmp_path / 'fresh.db')); metadata.create_all(engine)
    assert init(engine) is True
    assert init(engine) is False  # never overwrites
    with engine.connect() as db:
        assert db.scalar(select(state.c.payload))['sunroof'] == {'orders': [], 'designers': [], 'workers': [], 'members': [], 'notifications': []}


def test_only_the_design_head_assigns_and_the_30_minute_clock(api):
    c = prepare(api); client, engine, _ = api
    edit(engine, 'one', designerId='', stage='assignment')
    sign_in(c, 'a')  # an admin cannot assign either (owner, 17 Nov: only the Design Head)
    assert post(c, 'orders/one/assignment', designerId='d2').status_code == 403
    assert post(c, 'orders/one/auto-assign').status_code == 403
    sign_in(c, 'head')
    o = one(c)  # the first look starts the clock
    assert o['assignBy'] and not o['designerId']
    edit(engine, 'one', assignBy=(datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat())
    o = one(c)  # nobody is rated, so the designer with the most room gets it anyway
    assert o['designerId'] in ('d1', 'd2') and 'assignBy' not in o and o['history'][-1]['by'] == 'auto-assign'
    assert 'after 30 minutes' in o['history'][-1]['text']
    assert any('Auto-assigned' in n['text'] for n in workspace(c)['notifications'])


def test_measurement_asks_the_designer_for_site_details(api):
    c = prepare(api); client, engine, _ = api
    edit(engine, 'one', visits=[{'id': 'v1', 'kind': 'measurement', 'workerId': 'w1', 'start': '2026-11-20T10:00:00+05:30', 'end': '2026-11-20T12:00:00+05:30', 'status': 'confirmed', 'checklist': [], 'documents': []}])
    sign_in(c, 'worker')
    assert post(c, 'orders/one/site-ask', items=['Contact person'], note='Gate code?').status_code == 200
    assert one(c)['siteAsk']['items'] == ['Contact person'] and one(c)['siteAsk']['answeredAt'] is None
    assert post(c, 'orders/one/site-ask', items=['Not a real item']).status_code == 422
    assert post(c, 'orders/one/site-ask').status_code == 422
    sign_in(c, 'designer')
    assert any('asked the designer' in n['text'] for n in workspace(c)['notifications'])
    assert post(c, 'orders/one/contact', poc='Ravi').status_code == 200
    assert one(c)['siteAsk']['answeredAt']
    sign_in(c, 'worker'); assert any('updated the details you asked for' in n['text'] for n in workspace(c)['notifications'])


def test_visit_team_by_area_from_the_17_nov_meeting():
    from backend import sunroof_rules as R
    team = [{'id': 'rahul', 'name': 'Rahul', 'kind': 'executive', 'region': 'Delhi NCR'},
            {'id': 'sohail', 'name': 'Sohail', 'kind': 'executive', 'region': 'Mumbai'},
            {'id': 'anand', 'name': 'Anand', 'kind': 'installation_manager', 'areas': ['Pune', 'Maharashtra', 'Hyderabad', 'Telangana'], 'location': 'Pune'},
            {'id': 'girdhar', 'name': 'Girdhar', 'kind': 'installation_manager', 'areas': ['Bangalore', 'Karnataka']},
            {'id': 'nadeem', 'name': 'Nadeem', 'kind': 'installation_manager', 'areas': ['Telangana'], 'active': False}]
    ids = lambda order: [w['id'] for w in R.visit_team(team, order)]
    assert ids({'city': 'Gurugram'}) == ['rahul']
    assert ids({'city': 'Navi Mumbai'}) == ['sohail']
    assert ids({'city': 'Hyderabad', 'state': 'Telangana'}) == ['anand']  # not Girdhar, and never someone off the team
    assert ids({'city': 'Mysuru', 'state': 'Karnataka'}) == ['girdhar']
    assert ids({'city': 'Bhopal', 'state': 'Madhya Pradesh'}) == ['anand', 'girdhar']  # nobody covers it: every active IM


def test_tasks_show_days_late_and_visits_are_stamped(api):
    c = prepare(api); client, engine, _ = api
    sign_in(c, 'designer'); times = slot()
    v = post(c, 'orders/one/visits', workerId='w1', **times).json()['orders']
    visit = next(o for o in v if o['id'] == 'one')['visits'][0]
    assert visit['bookedAt'] and visit['confirmedAt']  # an executive's booking is confirmed at once
    late_day = (datetime.now(timezone.utc) - timedelta(days=3)).date().isoformat()
    with engine.begin() as db:
        payload = db.scalar(select(state.c.payload))
        o = next(o for o in payload['sunroof']['orders'] if o['id'] == 'one')
        o['visits'][0]['start'] = late_day + 'T10:00:00+05:30'
        if o.get('task'): o['task']['due'] = late_day
        db.execute(update(state).values(payload=payload))
    sign_in(c, 'worker')
    row = next(t for t in workspace(c)['tasks']['toMe'] if t['orderId'] == 'one')
    assert row['overdue'] and row['lateDays'] >= 2
