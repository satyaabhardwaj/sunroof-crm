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
