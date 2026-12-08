"""CRM → Zoho outbox: what is queued, how a batch merges it, when batches run. No test touches Zoho."""
import json
from datetime import datetime, timezone

from backend import zoho_push as P


class FakeDb:
    def __init__(self):
        self.rows = []

    def execute(self, statement, params=None):
        self.rows.append(params)


def test_stage_change_on_a_zoho_order_is_queued(monkeypatch):
    keys = {'a': 'measurement_done', 'b': 'design_in_progress'}
    monkeypatch.setattr(P.R, 'journey', lambda o: {'key': keys[o['k']]})
    db = FakeDb()
    P.queue_stage_changes(db, [{'id': 'o1', 'zohoId': '99', 'k': 'a'}], [{'id': 'o1', 'zohoId': '99', 'k': 'b'}], 'u1')
    assert len(db.rows) == 1
    row = db.rows[0]
    assert row['z'] == '99' and row['a'] == 'update'
    assert json.loads(row['p']) == {'Order_Status': 'Production Drawing in Process'}


def test_unchanged_or_crm_only_orders_are_not_queued(monkeypatch):
    monkeypatch.setattr(P.R, 'journey', lambda o: {'key': o['k']})
    db = FakeDb()
    P.queue_stage_changes(db, [{'id': 'o1', 'zohoId': '9', 'k': 'qc'}, {'id': 'o2', 'k': 'qc'}],
                          [{'id': 'o1', 'zohoId': '9', 'k': 'qc'}, {'id': 'o2', 'k': 'dispatched'}])
    assert db.rows == []


def test_unmapped_stage_sends_nothing(monkeypatch):
    monkeypatch.setattr(P.R, 'journey', lambda o: {'key': o['k']})
    db = FakeDb()
    P.queue_stage_changes(db, [{'id': 'o1', 'zohoId': '9', 'k': 'qc'}], [{'id': 'o1', 'zohoId': '9', 'k': 'designer_to_assign'}])
    assert db.rows == []


def test_batch_merges_updates_to_one_record_newest_wins():
    rows = [{'id': 1, 'module': 'Orders_V2', 'zoho_id': '9', 'action': 'update', 'payload': {'Order_Status': 'A'}},
            {'id': 2, 'module': 'Orders_V2', 'zoho_id': '9', 'action': 'update', 'payload': {'Order_Status': 'B'}},
            {'id': 3, 'module': 'Orders_V2', 'zoho_id': None, 'action': 'create', 'payload': {'Name': 'x'}},
            {'id': 4, 'module': 'Orders_V2', 'zoho_id': None, 'action': 'create', 'payload': {'Name': 'y'}}]
    out = P.merged(rows)
    assert len(out) == 3
    assert out[0]['payload'] == {'Order_Status': 'B'} and out[0]['ids'] == [1, 2]


def test_batches_run_at_the_configured_hours_ist():
    """Every hour in zoho_push_map.json is a slot; between two slots nothing new is due (whatever the hours are)."""
    hours = sorted(P.MAP['batch']['hours'])
    at = lambda h, m=0: datetime(2026, 12, 7, h, m, tzinfo=P.IST)
    for a, b in zip(hours, hours[1:]):
        assert P.due_slot(None, at(a, 30)).hour == a
        assert P.due_slot(at(a, 1), at(b - 1, 59)) is None          # nothing new until the next slot
        assert P.due_slot(at(a, 1), at(b, 0)).hour == b
    assert P.due_slot(at(hours[-1], 5), at(23, 59)) is None          # after the last slot of the day, the next is tomorrow


def test_dry_run_unless_told_live(monkeypatch):
    monkeypatch.delenv('ZOHO_PUSH', raising=False)
    assert not P.live()
    monkeypatch.setenv('ZOHO_PUSH', 'live')
    assert P.live()


def test_created_id_reads_zohos_answer():
    assert P.created_id({'status': 'success', 'details': {'id': 887064000099}}) == '887064000099'
    assert P.created_id({'status': 'error', 'details': {}}) is None
    assert P.created_id(None) is None


def test_merged_keeps_the_crm_ref():
    out = P.merged([{'id': 5, 'module': 'Orders_V2', 'zoho_id': None, 'crm_ref': 'D1', 'action': 'create', 'payload': {'Name': 'x'}}])
    assert out[0]['crm_ref'] == 'D1'


def test_live_create_links_the_new_zoho_id_onto_the_crm_order(monkeypatch):
    """A live batch that creates an Orders V2 record saves Zoho's id on the outbox, the closure and the CRM order."""
    from sqlalchemy import create_engine, text
    from backend.zoho_mirror import database_url
    import pytest
    try:
        engine = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
        with engine.connect() as db:
            db.execute(text('select zoho_order_id from sales_closures limit 1'))
    except Exception:
        pytest.skip('needs the local database with migration 0011')
    deal = 'test-link-deal'
    with engine.begin() as db:
        held = [r[0] for r in db.execute(text("select id from zoho_outbox where status = 'queued'"))]
        if held:  # park the real queue under an allowed status; put back by id below
            db.execute(text("update zoho_outbox set status = 'failed' where id = any(:ids)"), {'ids': held})
        db.execute(text("insert into sales_closures (deal_id, fields, closed_by) values (:d, '{}'::jsonb, 'test')"), {'d': deal})
    from backend.models import state
    from sqlalchemy import select
    with engine.begin() as db:
        rev, payload = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1)).first()
        payload.setdefault('sunroof', {}).setdefault('orders', []).append({'id': 'crm-deal-' + deal, 'dealId': deal, 'reference': 'SR-TEST', 'history': []})
        db.execute(state.update().where(state.c.id == 1).values(rev=rev + 1, payload=payload))
        P.queue_closure(db, deal, {'Name': 'Test'})
    monkeypatch.setenv('ZOHO_PUSH', 'live')
    monkeypatch.setattr(P, 'send', lambda reqs: {oid: ('sent', {'status': 'success', 'details': {'id': '555000111'}}) for q in reqs for oid in q['ids']})
    try:
        result = P.run_batch(engine, force=True)
        assert result['linked'] == 1
        with engine.connect() as db:
            assert db.execute(text('select zoho_order_id from sales_closures where deal_id = :d'), {'d': deal}).scalar() == '555000111'
            assert db.execute(text("select zoho_id from zoho_outbox where crm_ref = :d and module = 'Orders_V2'"), {'d': deal}).scalar() == '555000111'
            data = db.execute(select(state.c.payload).where(state.c.id == 1)).scalar()
            o = next(x for x in data['sunroof']['orders'] if x['id'] == 'crm-deal-' + deal)
            assert o['zohoId'] == '555000111' and 'Created in Zoho' in o['history'][-1]['text']
    finally:
        with engine.begin() as db:
            db.execute(text('delete from zoho_outbox where crm_ref = :d'), {'d': deal})
            db.execute(text('delete from sales_closures where deal_id = :d'), {'d': deal})
            if held:
                db.execute(text("update zoho_outbox set status = 'queued' where id = any(:ids)"), {'ids': held})
            rev, payload = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1)).first()
            payload['sunroof']['orders'] = [x for x in payload['sunroof']['orders'] if x['id'] != 'crm-deal-' + deal]
            db.execute(state.update().where(state.c.id == 1).values(rev=rev + 1, payload=payload))


def test_waits_for_deal_holds_requests_that_name_a_crm_made_deal():
    assert P.waits_for_deal({'zoho_id': 'crm-abc', 'payload': {'Stage': 'Closed'}})
    assert P.waits_for_deal({'zoho_id': None, 'payload': {'Deal_Name': {'id': 'crm-abc'}}})
    assert not P.waits_for_deal({'zoho_id': None, 'payload': {'Deal_Name': 'Mr Sharma'}})  # a Deals create names the client
    assert not P.waits_for_deal({'zoho_id': '123', 'payload': {'Deal_Name': {'id': '456'}}})


def _local_engine():
    from sqlalchemy import create_engine, text
    from backend.zoho_mirror import database_url
    import pytest
    try:
        engine = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
        with engine.connect() as db:
            db.execute(text('select zoho_order_id from sales_closures limit 1'))
    except Exception:
        pytest.skip('needs the local database with migration 0011')
    return engine


def _crm_deal_batch(monkeypatch, deal_answer):
    """A client added in the CRM, its stage changed and its order closed before any batch; one live batch runs with
    Zoho answering the Deal create with deal_answer. Returns (result, what was sent, read-back helper, cleanup)."""
    from sqlalchemy import text, select
    from backend.models import state
    engine, crm, zid, oid = _local_engine(), 'crm-testlink01', '777000111', '777000222'
    with engine.begin() as db:
        held = [r[0] for r in db.execute(text("select id from zoho_outbox where status = 'queued'"))]
        if held:
            db.execute(text("update zoho_outbox set status = 'failed' where id = any(:ids)"), {'ids': held})
        db.execute(text("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                           values ('Deals', :i, now(), now(), 'Test', 'Test client', cast(:d as jsonb), now())"""), {'i': crm, 'd': '{"id": "%s"}' % crm})
        db.execute(text("insert into sales_marks (deal_id, pipeline_disposition) values (:d, 'Closed')"), {'d': crm})
        db.execute(text("insert into sales_closures (deal_id, fields, closed_by) values (:d, '{}'::jsonb, 'test')"), {'d': crm})
        rev, payload = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1)).first()
        payload.setdefault('sunroof', {}).setdefault('orders', []).append({'id': 'crm-deal-' + crm, 'dealId': crm, 'reference': 'SR-TEST', 'history': []})
        db.execute(state.update().where(state.c.id == 1).values(rev=rev + 1, payload=payload))
        P.enqueue(db, 'Deals', None, crm, 'create', {'Deal_Name': 'Test client'}, 'test')
        P.enqueue(db, 'Deals', crm, crm, 'update', {'Stage': 'Closed'}, 'test')
        P.queue_closure(db, crm, {'Name': 'Test'}, deal_id=crm)
    sent = []

    def fake_send(reqs):
        sent.extend(reqs)
        out = {}
        for q in reqs:
            answer = {'status': 'success', 'details': {'id': oid}}
            if q['module'] == 'Deals' and q['action'] == 'create':
                answer = deal_answer(zid)
            for i in q['ids']:
                out[i] = ('sent' if answer.get('status') == 'success' else 'failed', answer)
        return out
    monkeypatch.setenv('ZOHO_PUSH', 'live')
    monkeypatch.setattr(P, 'send', fake_send)

    def cleanup():
        with engine.begin() as db:
            for d in (crm, zid):
                db.execute(text("delete from zoho_outbox where crm_ref = :d"), {'d': d})
                db.execute(text("delete from zoho_records where module = 'Deals' and id = :d"), {'d': d})
                db.execute(text('delete from sales_marks where deal_id = :d'), {'d': d})
                db.execute(text('delete from sales_closures where deal_id = :d'), {'d': d})
            if held:
                db.execute(text("update zoho_outbox set status = 'queued' where id = any(:ids)"), {'ids': held})
            rev, payload = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1)).first()
            payload['sunroof']['orders'] = [x for x in payload['sunroof']['orders'] if x['id'] != 'crm-deal-' + crm]
            db.execute(state.update().where(state.c.id == 1).values(rev=rev + 1, payload=payload))
    try:
        result = P.run_batch(engine, force=True)
    except Exception:
        cleanup()
        raise
    return engine, result, sent, (crm, zid, oid), cleanup


def test_live_batch_links_a_crm_made_deal_before_sending_what_names_it(monkeypatch):
    from sqlalchemy import text, select
    from backend.models import state
    engine, result, sent, (crm, zid, oid), cleanup = _crm_deal_batch(monkeypatch, lambda z: {'status': 'success', 'details': {'id': z}})
    try:
        assert [q['module'] + ':' + q['action'] for q in sent][0] == 'Deals:create'
        update = next(q for q in sent if q['module'] == 'Deals' and q['action'] == 'update')
        order = next(q for q in sent if q['module'] == 'Orders_V2')
        assert update['zoho_id'] == zid and order['payload']['Deal_Name'] == {'id': zid}
        with engine.connect() as db:
            assert db.execute(text("select data->>'id' from zoho_records where module = 'Deals' and id = :z"), {'z': zid}).scalar() == zid
            assert not db.execute(text("select 1 from zoho_records where id = :c"), {'c': crm}).first()
            assert db.execute(text('select pipeline_disposition from sales_marks where deal_id = :z'), {'z': zid}).scalar() == 'Closed'
            assert db.execute(text('select zoho_order_id from sales_closures where deal_id = :z'), {'z': zid}).scalar() == oid
            assert not db.execute(text("select 1 from zoho_outbox where status = 'queued' and crm_ref in (:c, :z)"), {'c': crm, 'z': zid}).first()
            o = next(x for x in db.execute(select(state.c.payload).where(state.c.id == 1)).scalar()['sunroof']['orders'] if x['id'] == 'crm-deal-' + crm)
            assert o['dealId'] == zid and o['zohoId'] == oid
        assert result['linked'] == 2
    finally:
        cleanup()


def test_when_zoho_refuses_the_new_deal_what_names_it_stays_queued(monkeypatch):
    from sqlalchemy import text
    engine, result, sent, (crm, zid, oid), cleanup = _crm_deal_batch(monkeypatch, lambda z: {'status': 'error', 'code': 'MANDATORY_NOT_FOUND'})
    try:
        assert [q['module'] for q in sent] == ['Deals']
        with engine.connect() as db:
            left = db.execute(text("select module, action from zoho_outbox where status = 'queued' and crm_ref = :c order by id"), {'c': crm}).fetchall()
            assert [tuple(r) for r in left] == [('Deals', 'update'), ('Orders_V2', 'create')]
            assert db.execute(text("select 1 from zoho_records where module = 'Deals' and id = :c"), {'c': crm}).first()
    finally:
        cleanup()
