"""The immediate writeback and the safety of retries (backend/zoho_push.py, migration 0020), on the local database with a
stand-in for Zoho (nothing reaches Zoho). Each test uses its own throwaway deal and touches only that deal's outbox rows."""
import json
import threading
import uuid
from pathlib import Path

import pytest
from sqlalchemy import select, text

from backend import zoho_push as P
from backend.models import state


@pytest.fixture
def engine():
    from sqlalchemy import create_engine
    from backend.zoho_mirror import database_url
    try:
        e = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
        with e.connect() as db:
            db.execute(text('select claim_id, attempts, next_try_at from zoho_outbox limit 1'))
            db.execute(text('select slot from zoho_push_runs limit 1'))
    except Exception:
        pytest.skip('needs the local database with migration 0020')
    return e


def _state(db, change):
    rev, payload = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1).with_for_update()).first()
    change(payload.setdefault('sunroof', {}).setdefault('orders', []))
    db.execute(state.update().where(state.c.id == 1).values(rev=rev + 1, payload=payload))


@pytest.fixture
def deal(engine):
    """A closed deal whose order is in the CRM and in Zoho (zohoId), with nothing approved or finalised yet."""
    d = 'wbtest' + uuid.uuid4().hex[:10]
    order = {'id': 'crm-deal-' + d, 'dealId': d, 'zohoId': 'Z' + d, 'reference': 'SR-WB', 'history': []}
    with engine.begin() as db:
        db.execute(text("insert into sales_closures (deal_id, fields, closed_by) values (:d, '{}'::jsonb, 'test')"), {'d': d})
        _state(db, lambda orders: orders.append(order))
    yield d
    with engine.begin() as db:
        db.execute(text('delete from zoho_outbox where crm_ref = any(:r)'), {'r': [d, 'crm-deal-' + d]})
        db.execute(text('delete from sales_closures where deal_id = :d'), {'d': d})
        db.execute(text('delete from sales_marks where deal_id = :d'), {'d': d})
        db.execute(text("delete from zoho_records where module = 'Orders_V2' and id = :i"), {'i': 'O' + d})
        _state(db, lambda orders: orders.__setitem__(slice(None), [o for o in orders if o.get('dealId') != d]))


def approve(engine, d):
    with engine.begin() as db:
        db.execute(text("insert into sales_marks (deal_id, pipeline_disposition) values (:d, 'Closed') "
                        "on conflict (deal_id) do update set pipeline_disposition = 'Closed'"), {'d': d})


def finalise(engine, d):
    with engine.begin() as db:
        _state(db, lambda orders: [o.update(obv=10000000, bankPct=60) for o in orders if o.get('dealId') == d])


def queue(engine, d, payload, action='update', module='Orders_V2', zoho_id=None):
    with engine.begin() as db:
        P.enqueue(db, module, zoho_id if action == 'create' else (zoho_id or 'Z' + d), 'crm-deal-' + d, action, payload, 'test')
        return db.execute(text('select max(id) from zoho_outbox where crm_ref = :r'), {'r': 'crm-deal-' + d}).scalar()


def rows(engine, d):
    with engine.connect() as db:
        return {r.id: r for r in db.execute(text('select id, status, payload, attempts, next_try_at from zoho_outbox where crm_ref = :r order by id'),
                                           {'r': 'crm-deal-' + d})}


class FakeZoho:
    """Answers like Zoho: success unless told otherwise per outbox id; records every row it was asked to write."""

    def __init__(self, answers=None):
        self.calls, self.answers, self.lock = [], answers or {}, threading.Lock()

    def __call__(self, requests):
        out = {}
        with self.lock:
            for q in requests:
                self.calls.append((q['ids'], dict(q['payload'])))
                for i in q['ids']:
                    what = self.answers.get(i, 'sent')
                    out[i] = (what, {'status': 'success', 'details': {'id': 'O' + q['crm_ref']}} if what == 'sent' else {'code': 'INTERNAL_ERROR'})
        return out

    def sent_ids(self):
        return [i for ids, _ in self.calls for i in ids]


def test_an_incomplete_order_does_not_go_at_once(engine, deal):
    """Closed and approved, but the amount is not finalised: nothing is sent; the row waits for the batch."""
    approve(engine, deal)
    rid = queue(engine, deal, {'Order_Status': 'Produced'})
    zoho = FakeZoho()
    assert P.send_now(engine, deal, _send=zoho) is None
    assert zoho.calls == [] and rows(engine, deal)[rid].status == 'queued'


def test_each_condition_alone_is_not_enough():
    split = {'obv': 100, 'bankPct': 50}
    assert not P.qualifies(False, 'Closed', split)
    assert not P.qualifies(True, 'Hot', split)
    assert not P.qualifies(True, 'Closed', {'obv': 100})
    assert P.qualifies(True, 'Closed', split)


def test_the_final_qualifying_change_sends_at_once(engine, deal):
    approve(engine, deal)
    rid = queue(engine, deal, {'Order_Status': 'Produced'})
    finalise(engine, deal)  # the last of the three
    zoho = FakeZoho()
    result = P.send_now(engine, deal, _send=zoho)
    assert result['sent'] == 1 and zoho.sent_ids() == [rid]
    assert rows(engine, deal)[rid].status == 'sent'


def test_a_scheduled_run_overlapping_the_immediate_send_never_sends_twice(engine, deal):
    approve(engine, deal)
    finalise(engine, deal)
    rid = queue(engine, deal, {'Order_Status': 'Produced'})
    zoho = FakeZoho()
    with engine.connect() as db:
        refs = P.deal_refs(db, deal)
    cid, claimed = P.claim(engine, refs)          # the immediate send has claimed the row and is calling Zoho…
    assert [r['id'] for r in claimed] == [rid]
    other = P.run_batch(engine, force=True, refs=refs, _send=zoho)   # …when the scheduled batch runs
    assert other['sent'] == 0 and zoho.calls == []
    P.process(engine, cid, claimed, _send=zoho)
    assert zoho.sent_ids() == [rid] and rows(engine, deal)[rid].status == 'sent'
    P.run_batch(engine, force=True, refs=refs, _send=zoho)           # and once more afterwards: still once
    assert zoho.sent_ids() == [rid]


def test_two_runs_at_the_same_moment_send_each_row_once(engine, deal):
    approve(engine, deal)
    finalise(engine, deal)
    ids = [queue(engine, deal, {'Order_Status': s}, zoho_id='Z%s%d' % (deal, n)) for n, s in enumerate(['A', 'B', 'C', 'D'])]
    zoho = FakeZoho()
    with engine.connect() as db:
        refs = P.deal_refs(db, deal)
    go = threading.Barrier(2)

    def run():
        go.wait()
        P.run_batch(engine, force=True, refs=refs, _send=zoho)
    threads = [threading.Thread(target=run) for _ in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(zoho.sent_ids()) == sorted(ids)


def test_partial_failure_keeps_what_went_and_retries_the_rest(engine, deal):
    a = queue(engine, deal, {'Order_Status': 'Produced'}, zoho_id='ZA' + deal)
    b = queue(engine, deal, {'Order_Status': 'QC'}, zoho_id='ZB' + deal)
    with engine.connect() as db:
        refs = P.deal_refs(db, deal)
    P.run_batch(engine, force=True, refs=refs, _send=FakeZoho({b: 'retry'}))
    r = rows(engine, deal)
    assert r[a].status == 'sent' and r[b].status == 'failed' and r[b].next_try_at is not None
    zoho = FakeZoho()
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    assert zoho.calls == []                                   # not due yet: back-off
    with engine.begin() as db:
        db.execute(text("update zoho_outbox set next_try_at = now() - interval '1 second' where id = :i"), {'i': b})
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    assert zoho.sent_ids() == [b] and rows(engine, deal)[b].status == 'sent' and rows(engine, deal)[b].attempts == 2


def test_a_refused_change_waits_for_a_person(engine, deal):
    a = queue(engine, deal, {'Order_Status': 'Nope'})
    with engine.connect() as db:
        refs = P.deal_refs(db, deal)
    P.run_batch(engine, force=True, refs=refs, _send=FakeZoho({a: 'failed'}))
    assert rows(engine, deal)[a].status == 'failed' and rows(engine, deal)[a].next_try_at is None
    zoho = FakeZoho()
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    assert zoho.calls == []


def test_after_a_restart_mid_send_an_update_is_retried_and_a_create_is_never_sent_blind(engine, deal):
    upd = queue(engine, deal, {'Order_Status': 'Produced'})
    new = queue(engine, deal, {'Name': 'order'}, action='create')
    with engine.connect() as db:
        refs = P.deal_refs(db, deal)
    P.claim(engine, refs)  # a run claimed both… and the server stopped before Zoho answered
    with engine.begin() as db:
        db.execute(text("update zoho_outbox set claimed_at = now() - interval '1 hour' where id = any(:i)"), {'i': [upd, new]})
    zoho = FakeZoho()
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    assert zoho.sent_ids() == [upd]                           # the update again (same values: harmless)
    assert rows(engine, deal)[new].status == 'unknown'          # the create: Zoho may have made it
    # The next pull shows the order Zoho made for this deal: it counts as sent, nothing is created twice.
    with engine.begin() as db:
        db.execute(text("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                           values ('Orders_V2', :i, now(), now(), 'Test', 'order', cast(:d as jsonb), now())"""),
                   {'i': 'O' + deal, 'd': json.dumps({'Deal_Name': {'id': 'crm-deal-' + deal}})})
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    assert rows(engine, deal)[new].status == 'sent' and zoho.sent_ids() == [upd]


def test_a_newer_edit_during_an_older_write_wins(engine, deal):
    old = queue(engine, deal, {'Order_Status': 'Produced', 'Order_Amount': 100})
    with engine.connect() as db:
        refs = P.deal_refs(db, deal)
    cid, claimed = P.claim(engine, refs)                      # the old write is in flight…
    new = queue(engine, deal, {'Order_Status': 'QC'})          # …when a newer edit arrives
    P.process(engine, cid, claimed, _send=FakeZoho({old: 'retry'}))  # the old one fails for a passing reason
    with engine.begin() as db:
        db.execute(text("update zoho_outbox set next_try_at = now() - interval '1 second' where id = :i"), {'i': old})
    zoho = FakeZoho()
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    sent = {}
    for _, payload in zoho.calls:
        sent.update(payload)
    assert sent == {'Order_Status': 'QC', 'Order_Amount': 100}  # the old status never lands after the new one
    r = rows(engine, deal)
    assert r[new].status == 'sent' and r[old].status == 'sent' and r[old].payload == {'Order_Amount': 100}


def test_an_old_failed_write_whose_fields_a_newer_one_carries_is_not_resent(engine, deal):
    old = queue(engine, deal, {'Order_Status': 'Produced'})
    with engine.connect() as db:
        refs = P.deal_refs(db, deal)
    P.run_batch(engine, force=True, refs=refs, _send=FakeZoho({old: 'retry'}))
    new = queue(engine, deal, {'Order_Status': 'QC'})
    P.run_batch(engine, force=True, refs=refs, _send=FakeZoho())  # the newer one goes; the old one is not due yet
    with engine.begin() as db:
        db.execute(text("update zoho_outbox set next_try_at = now() - interval '1 second' where id = :i"), {'i': old})
    zoho = FakeZoho()
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    assert zoho.calls == [] and rows(engine, deal)[old].status == 'superseded' and rows(engine, deal)[new].status == 'sent'


def test_a_corrected_closure_form_during_the_create_becomes_an_update_not_a_second_order(engine, deal):
    first = queue(engine, deal, {'Name': 'v1'}, action='create')
    with engine.connect() as db:
        refs = P.deal_refs(db, deal)
    cid, claimed = P.claim(engine, refs)                       # the create is in flight
    second = queue(engine, deal, {'Name': 'v2'}, action='create')  # the form is corrected meanwhile
    zoho = FakeZoho()
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    assert zoho.calls == []                                     # the correction waits for Zoho's id
    with engine.begin() as db:
        P.link_order(db, 'crm-deal-' + deal, 'O' + deal)        # Zoho answered: the order exists
        db.execute(text("update zoho_outbox set status = 'sent', claim_id = null where id = :i"), {'i': first})
    P.run_batch(engine, force=True, refs=refs, _send=zoho)
    r = rows(engine, deal)
    assert zoho.sent_ids() == [second] and r[second].status == 'sent'
    with engine.connect() as db:
        assert db.execute(text('select action, zoho_id from zoho_outbox where id = :i'), {'i': second}).one() == ('update', 'O' + deal)
    del cid, claimed


def test_a_scheduled_slot_runs_once_across_two_clocks(engine, monkeypatch):
    from datetime import datetime, timezone
    slot = datetime(2001, 1, 1, 3, tzinfo=timezone.utc)
    monkeypatch.setattr(P, 'due_slot', lambda last, now=None: slot)
    monkeypatch.setattr(P, 'claim', lambda engine, refs=None: ('x', []))
    try:
        assert P.run_batch(engine) is not None
        assert P.run_batch(engine) is None   # the second clock finds the slot taken
    finally:
        with engine.begin() as db:
            db.execute(text('delete from zoho_push_runs where slot = :s'), {'s': slot})


def test_imports_never_echo_back():
    """A Zoho pull updates the mirror and queues nothing, so what came from Zoho is never sent back to it."""
    src = (Path(P.__file__).with_name('zoho_mirror.py')).read_text(encoding='utf-8')
    assert 'enqueue' not in src and 'zoho_push' not in src.replace('the push lives in backend/zoho_push.py', '')


def test_the_batch_interval_is_three_hours_and_can_be_changed(monkeypatch):
    monkeypatch.delenv('ZOHO_PUSH_EVERY_HOURS', raising=False)
    assert P.batch_hours() == [0, 3, 6, 9, 12, 15, 18, 21]
    monkeypatch.setenv('ZOHO_PUSH_EVERY_HOURS', '4')
    assert P.batch_hours() == [0, 4, 8, 12, 16, 20]
