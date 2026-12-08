"""The bin and the sheet's history (backend/crm_bin.py, backend/sales_history.py). Database parts run inside a
transaction that is rolled back, on the local database; nothing is left behind."""
import json

import pytest
from sqlalchemy import create_engine, text

from backend import crm_bin as B
from backend import sales_history as H


def _db():
    from backend.zoho_mirror import database_url
    try:
        engine = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
        conn = engine.connect()
        conn.execute(text('select 1 from crm_bin limit 1'))
        conn.rollback()  # the probe opened a transaction; each test starts its own
    except Exception:
        pytest.skip('needs the local database with migration 0018')
    return conn


@pytest.fixture
def db():
    conn = _db()
    tx = conn.begin()
    yield conn
    tx.rollback()
    conn.close()


def test_an_event_goes_to_the_bin_whole_and_comes_back_the_same(db):
    eid = db.execute(text("""insert into sales_events (sm, title, starts_at, minutes, note, created_by)
                             values ('Agha Faize', 'Site visit (test)', now(), 45, 'gate 2', 'u1') returning id""")).scalar()
    before = B.rows_of(db, 'sales_events', 'id = :i', {'i': eid})[0]
    db.execute(text('delete from sales_events where id = :i'), {'i': eid})
    bid = B.put(db, 'event', str(eid), 'Site visit (test)', {'row': before}, 'u1')
    assert db.execute(text('select count(*) from sales_events where id = :i'), {'i': eid}).scalar() == 0
    item = db.execute(text('select * from crm_bin where id = cast(:i as uuid)'), {'i': bid}).first()
    assert item.kind == 'event' and item.title == 'Site visit (test)' and item.restored_at is None
    B.put_back(db, 'sales_events', [item.data['row']])
    after = B.rows_of(db, 'sales_events', 'id = :i', {'i': eid})[0]
    assert after == before  # same id, same title, time, minutes, note, who


def test_a_lead_in_the_bin_is_hidden_from_lead_queries_until_restored(db):
    db.execute(text("""insert into zoho_records (module, id, title, data, modified_time) values ('Deals', 'crm-bintest01', 'Bin test',
                       cast(:d as jsonb), now()) on conflict do nothing"""), {'d': json.dumps({'Deal_Name': 'Bin test'})})
    seen = lambda: db.execute(text("select count(*) from zoho_records where module = 'Deals' and id = 'crm-bintest01' and id not in " + B.HIDDEN_LEADS)).scalar()
    assert seen() == 1
    bid = B.put(db, 'lead', 'crm-bintest01', 'Bin test', {'outbox': []}, 'u1')
    assert seen() == 0 and B.is_hidden(db, 'crm-bintest01')
    db.execute(text('update crm_bin set restored_at = now() where id = cast(:i as uuid)'), {'i': bid})
    assert seen() == 1 and not B.is_hidden(db, 'crm-bintest01')


def test_only_the_three_kinds_go_to_the_bin(db):
    with pytest.raises(AssertionError):
        B.put(db, 'order', 'x', 'x', {}, 'u1')


def test_the_history_keeps_the_crms_own_sheet_data(db):
    own = H.own_state(db)
    assert set(own) == {'sales_marks', 'sales_targets', 'sheet_edits'}
    db.execute(text("insert into sheet_edits (tab, ref, value, updated_by) values ('Agha Faize', 'Z99', 'history test', 'u1')"))
    assert any(r['ref'] == 'Z99' for r in H.own_state(db)['sheet_edits'])


def test_a_sales_manager_sees_only_their_own_tab_of_a_day():
    day = {'rows': {'A': [{'dealId': '1', 'Pipeline_Disposition': 'Closed'}], 'B': [{'dealId': '2'}]}, 'smIds': {'A': 'a', 'B': 'b'},
           'targets': {'A': {'2026-12': 1}, 'B': {}}, 'achieved': {'A': {}, 'B': {}}, 'edits': {'A!Z1': 'x'}, 'me': None}
    cut = H.cut_for(day, 'A')
    assert list(cut['rows']) == ['A'] and cut['rows']['A'][0]['Pipeline_Disposition'] is None
    assert cut['smIds'] == {'A': 'a'} and cut['edits'] == {} and cut['me'] == 'A'
    assert H.cut_for(day, None) is day  # the Sales Head sees the whole day


def test_history_days_are_india_days():
    from datetime import datetime, timedelta, timezone
    assert H.today() == datetime.now(timezone(timedelta(hours=5, minutes=30))).date()
