"""Pipeline disposition on the sales pages (owner's meeting, 9 Dec 2026): each disposition stands for Zoho stages, a CRM
stage move sets the matching one, and the choices and weeks are the Google Sheet's own."""
import uuid

import pytest
from sqlalchemy import text

from backend import sales_sheet as S


def test_each_stage_has_its_disposition():
    want = {'New': 'New - Not Contacted', 'Lead Qualification Form': 'New - Not Contacted', 'Design Discussion': 'Maybe', 'Price Discussion': 'Maybe',
            'Payment Awaited': 'Confirmed', 'Closed': 'Closed', 'Stalled': 'Uncertain', 'Lost': 'Lost'}
    assert {stage: S.disposition_of(stage) for stage in want} == want
    assert S.disposition_of('Something else') is None


def test_every_disposition_maps_only_to_real_stages():
    stages = set(S.public(S.CFG['toZoho']))
    mapped = S.public(S.CFG['dispositionStages'])
    assert list(mapped) == S.CFG['dispositions']
    assert all(set(v) <= stages for v in mapped.values())


def test_weeks_are_the_sheets_own_in_order():
    w = S.closure_weeks()
    assert len(w) == 48 and w[0] == 'FY26/27 Q1 Week 1 (April)' and w[-1] == 'FY26/27 Q4 Week 12 (March)'
    assert len(set(w)) == len(w)


def test_the_choices_are_the_sheets_own_dropdown():
    """The Google Sheet's formulas count dispositions and Zoho labels by name: the CRM must offer exactly its lists."""
    cols = {n: c for c, n in S.CFG['dataColumns'].items()}
    def dropdown(key):
        start = cols[key] + str(S.CFG['dataFirstRow'])
        return [v['list'].strip('"').split(',') for t in S.layout()['tabs'] for v in t.get('validations') or [] if v['sqref'].startswith(start)]
    assert dropdown('Pipeline_Disposition') and all(x == S.CFG['dispositions'] for x in dropdown('Pipeline_Disposition'))
    labels = S.public(S.CFG['zohoSheetLabels'])
    assert all(set(x) == set(labels.values()) for x in dropdown('Zoho_Disposition'))
    assert set(labels) == set(S.sheet_choices())  # every stage the sheet shows has its label


def test_each_zoho_label_names_its_disposition():
    for stage, label in S.public(S.CFG['zohoSheetLabels']).items():
        assert label == S.disposition_of(stage) or label.endswith(' - ' + S.disposition_of(stage)), (stage, label)


@pytest.fixture
def db():
    from sqlalchemy import create_engine
    from backend.zoho_mirror import database_url
    try:
        conn = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1)).connect()
        conn.execute(text('select 1 from sales_marks limit 1'))
        conn.rollback()
    except Exception:
        pytest.skip('needs the local database')
    tx = conn.begin()
    yield conn
    tx.rollback()
    conn.close()


def test_a_stage_move_sets_the_disposition_and_keeps_value_and_week(db):
    deal = 'pdtest' + uuid.uuid4().hex[:8]
    db.execute(text("insert into sales_marks (deal_id, value, closure_week) values (:d, 500000, 'FY26/27 Q3 Week 9 (December)')"), {'d': deal})
    S.follow_stage(db, deal, 'Price Discussion', 'tester')
    row = db.execute(text('select pipeline_disposition, value, closure_week from sales_marks where deal_id = :d'), {'d': deal}).one()
    assert row == ('Maybe', 500000, 'FY26/27 Q3 Week 9 (December)')
    S.follow_stage(db, deal, 'Payment Awaited', 'tester')
    assert db.execute(text('select pipeline_disposition from sales_marks where deal_id = :d'), {'d': deal}).scalar() == 'Confirmed'
    S.follow_stage(db, deal, 'Not a stage', 'tester')  # nothing it stands for: left as it is
    assert db.execute(text('select pipeline_disposition from sales_marks where deal_id = :d'), {'d': deal}).scalar() == 'Confirmed'
    S.follow_stage(db, deal, 'Closed', 'tester')  # the owner's flow: Closed follows too
    assert db.execute(text('select pipeline_disposition from sales_marks where deal_id = :d'), {'d': deal}).scalar() == 'Closed'


def test_a_stage_changed_in_zoho_moves_the_disposition_and_queues_nothing():
    """The pull: a deal the mirror had, whose Stage changed in Zoho, gets the matching Pipeline disposition; a deal seen
    for the first time gets none; nothing goes to the outbox (no echo back to Zoho)."""
    import json
    import psycopg
    from backend import zoho_mirror as M
    try:
        conn = psycopg.connect(M.database_url())
    except Exception:
        pytest.skip('needs the local database')
    old, new = 'pdpull' + uuid.uuid4().hex[:8], 'pdpull' + uuid.uuid4().hex[:8]
    try:
        conn.execute("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                        values ('Deals', %s, now(), now(), 'T', 'T', %s, now())""", (old, json.dumps({'id': old, 'Stage': 'Qualified Lead'})))
        outbox = conn.execute('select count(*) from zoho_outbox').fetchone()[0]
        M.upsert(conn, 'Deals', [{'id': old, 'Stage': 'Price Discussion', 'Deal_Name': 'T'}, {'id': new, 'Stage': 'Lost', 'Deal_Name': 'T'}])
        marks = dict(conn.execute('select deal_id, pipeline_disposition from sales_marks where deal_id = any(%s)', ([old, new],)).fetchall())
        assert marks == {old: 'Maybe'}
        assert conn.execute('select count(*) from zoho_outbox').fetchone()[0] == outbox
    finally:
        conn.rollback()
        conn.close()


def test_a_crm_stage_zoho_has_not_received_is_not_taken_for_a_change_in_zoho():
    """The CRM moved a deal to Closed (dry run: Zoho never got it); Zoho's record is then edited for something else.
    The pull sees Zoho's old stage again: that is not a change made in Zoho, so the Pipeline disposition stays."""
    import json
    import psycopg
    from backend import zoho_mirror as M
    try:
        conn = psycopg.connect(M.database_url())
    except Exception:
        pytest.skip('needs the local database')
    deal = 'pdpend' + uuid.uuid4().hex[:8]
    try:
        conn.execute("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                        values ('Deals', %s, now() - interval '2 days', now(), 'T', 'T', %s, now())""", (deal, json.dumps({'id': deal, 'Stage': 'Price Discussion'})))
        # The CRM's move, as sales_sheet saves it: the mirror's Stage, Zoho's own kept aside, the mark, the queued change.
        conn.execute("update zoho_records set data = data || %s::jsonb || " + M.KEEP_ZOHO_STAGE + " where module = 'Deals' and id = %s",
                     (json.dumps({'Stage': 'Closed'}), deal))
        conn.execute("insert into sales_marks (deal_id, pipeline_disposition) values (%s, 'Closed')", (deal,))
        conn.execute("""insert into zoho_outbox (module, zoho_id, crm_ref, action, payload, reason, status, queued_at)
                        values ('Deals', %s, %s, 'update', '{"Stage": "Closed"}', 'test', 'dry_run', now() - interval '1 day')""", (deal, deal))
        M.upsert(conn, 'Deals', [{'id': deal, 'Stage': 'Price Discussion', 'Modified_Time': '2099-01-01T00:00:00+05:30', 'Deal_Name': 'T'}])
        assert conn.execute('select pipeline_disposition from sales_marks where deal_id = %s', (deal,)).fetchone()[0] == 'Closed'
        assert conn.execute("select count(*) from sales_changes where deal_id = %s", (deal,)).fetchone()[0] == 0
        # Zoho itself then moves it: that is followed.
        M.upsert(conn, 'Deals', [{'id': deal, 'Stage': 'Lost', 'Modified_Time': '2099-01-02T00:00:00+05:30', 'Deal_Name': 'T'}])
        assert conn.execute('select pipeline_disposition from sales_marks where deal_id = %s', (deal,)).fetchone()[0] == 'Lost'
    finally:
        conn.rollback()
        conn.close()


def test_saving_a_stage_form_at_the_same_stage_keeps_a_hand_set_disposition(db):
    deal = 'pdsame' + uuid.uuid4().hex[:8]
    db.execute(text("insert into sales_marks (deal_id, pipeline_disposition) values (:d, 'Confirmed')"), {'d': deal})
    S.stage_moved(db, deal, 'Price Discussion', 'Price Discussion', 'tester')  # the same stage, saved again
    assert db.execute(text('select pipeline_disposition from sales_marks where deal_id = :d'), {'d': deal}).scalar() == 'Confirmed'
