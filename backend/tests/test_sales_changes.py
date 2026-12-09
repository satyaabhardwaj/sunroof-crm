"""Recent changes (backend/sales_changes.py): every change is kept with its before and after, unchanged values are not,
and the Sheet's colours are read from its own conditional formatting."""
import uuid

import pytest
from sqlalchemy import text

from backend import sales_changes as C
from backend import sales_sheet as S


@pytest.fixture
def db():
    from sqlalchemy import create_engine
    from backend.zoho_mirror import database_url
    try:
        conn = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1)).connect()
        conn.execute(text('select 1 from sales_changes limit 1'))
        conn.rollback()
    except Exception:
        pytest.skip('needs the local database with migration 0021')
    tx = conn.begin()
    yield conn
    tx.rollback()
    conn.close()


def test_a_change_is_kept_with_before_and_after_and_a_non_change_is_not(db):
    deal = 'chtest' + uuid.uuid4().hex[:8]
    C.log(db, 'u1', 'Value', 420000.0, 400000, deal)
    C.log(db, 'u1', 'Value', 400000, 400000.0, deal)  # the same value: nothing kept
    rows = db.execute(text('select what, before, after from sales_changes where deal_id = :d'), {'d': deal}).all()
    assert rows == [('Value', '400000', '420000')]


def test_a_stage_move_keeps_both_the_zoho_and_the_pipeline_change(db):
    deal = 'chtest' + uuid.uuid4().hex[:8]
    S.stage_moved(db, deal, 'Qualified Lead', 'Price Discussion', 'u1')
    rows = db.execute(text('select what, before, after from sales_changes where deal_id = :d order by id'), {'d': deal}).all()
    assert rows == [('Zoho disposition', 'New', 'Price Discussion'), ('Pipeline disposition', None, 'Maybe')]


def test_the_sheet_colours_are_the_sheets_own():
    c = S.sheet_colours()
    assert set(c['pipeline']) == set(S.CFG['dispositions'])
    assert set(c['zoho']) == set(S.public(S.CFG['zohoSheetLabels']).values())
    assert c['pipeline']['Closed'] == c['zoho']['Closed - Closed'] and all(x['bg'].startswith('#') for x in c['pipeline'].values())


def test_new_is_blue_on_the_sales_pages():
    c = S.sheet_colours()
    assert c['pipeline']['New - Not Contacted'] == c['zoho']['New - Not Contacted'] == S.CFG['colourOverrides']['New - Not Contacted']
