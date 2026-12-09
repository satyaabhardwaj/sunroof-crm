"""The opening bucket (backend/sales_openings.py): captured on the last day of the month, once, and never changed."""
import json
import uuid
from datetime import datetime

import pytest
from sqlalchemy import text

from backend import sales_openings as O

CFG = {'disposition': 'Confirmed', 'captureHour': 23, 'catchUpDays': 3}
at = lambda y, m, d, h: datetime(y, m, d, h, tzinfo=O.IST)


def test_it_is_due_on_the_last_evening_of_the_month_or_late_at_the_start_of_the_next():
    assert O.due(at(2026, 12, 31, 23), CFG) == ('2027-01', False)
    assert O.due(at(2026, 12, 31, 22), CFG) == (None, False)        # not yet: the day is not over
    assert O.due(at(2027, 2, 28, 23), CFG) == ('2027-03', False)    # a short month's last day
    assert O.due(at(2027, 1, 2, 10), CFG) == ('2027-01', True)      # the server was off on the 31st: late
    assert O.due(at(2027, 1, 15, 23), CFG) == (None, False)


@pytest.fixture
def engine():
    from sqlalchemy import create_engine
    from backend.zoho_mirror import database_url
    try:
        e = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
        with e.connect() as db:
            db.execute(text('select 1 from sales_openings limit 1'))
    except Exception:
        pytest.skip('needs the local database with migration 0023')
    return e


def test_the_opening_is_registered_once_and_never_changes(engine):
    sm, deal, other = 'optest' + uuid.uuid4().hex[:6], 'opdeal' + uuid.uuid4().hex[:6], 'opdeal' + uuid.uuid4().hex[:6]
    team = lambda db: {'Test SM': sm}
    try:
        with engine.begin() as db:
            for d, week in ((deal, 'FY26/27 Q4 Week 1 (January)'), (other, 'FY26/27 Q4 Week 9 (March)')):
                db.execute(text("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                                   values ('Deals', :i, now(), now(), 'T', 'T', cast(:d as jsonb), now())"""), {'i': d, 'd': json.dumps({'id': d, 'Owner': {'id': sm}})})
                db.execute(text("insert into sales_marks (deal_id, pipeline_disposition, value, closure_week) values (:i, 'Confirmed', 1900000, :w)"), {'i': d, 'w': week})
        assert O.capture(engine, team, CFG, at(2026, 12, 31, 23)) == '2027-01'
        with engine.begin() as db:  # the next day the case is no longer Confirmed …
            db.execute(text("update sales_marks set pipeline_disposition = null where deal_id = :i"), {'i': deal})
        O.capture(engine, team, CFG, at(2027, 1, 1, 9))  # … and the clock runs again
        with engine.connect() as db:
            row = db.execute(text("select value, leads, late from sales_openings where sm_id = :s and month = '2027-01'"), {'s': sm}).one()
            assert (float(row.value), row.leads, row.late) == (1900000.0, 1, False)  # only January's case, and it stays
            assert O.openings(db, team(db)) ['Test SM']['2027-01']['value'] == 1900000.0
    finally:
        with engine.begin() as db:
            db.execute(text('delete from sales_openings where sm_id = :s'), {'s': sm})
            db.execute(text('delete from sales_marks where deal_id = any(:i)'), {'i': [deal, other]})
            db.execute(text("delete from zoho_records where module = 'Deals' and id = any(:i)"), {'i': [deal, other]})
