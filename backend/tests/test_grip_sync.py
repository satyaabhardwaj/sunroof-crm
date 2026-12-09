"""The sales managers' pipeline sheet, both ways (backend/grip_sync.py): read, matched, the sheet wins, pushed back."""
import io
import json
import uuid
import zipfile

import pytest
from sqlalchemy import text

from backend import grip_sync as G
from backend import sales_sheet as S

CFG = S.public(S.CFG['gripSync'])
WEEKS = S.closure_weeks()


def xlsx(tabs):
    """A small .xlsx with inline text and numbers: {tab: {'A15': value}}."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        sheets, rels = [], []
        for i, (name, cells) in enumerate(tabs.items(), 1):
            sheets.append('<sheet name="%s" sheetId="%d" r:id="rId%d"/>' % (name, i, i))
            rels.append('<Relationship Id="rId%d" Target="worksheets/sheet%d.xml"/>' % (i, i))
            xml = ''.join('<c r="%s"><v>%s</v></c>' % (k, v) if isinstance(v, (int, float)) else
                          '<c r="%s" t="inlineStr"><is><t>%s</t></is></c>' % (k, v) for k, v in cells.items())
            z.writestr('xl/worksheets/sheet%d.xml' % i, '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row>%s</row></sheetData></worksheet>' % xml)
        z.writestr('xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>%s</sheets></workbook>' % ''.join(sheets))
        z.writestr('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">%s</Relationships>' % ''.join(rels))
    return buf.getvalue()


def row(r, name, value, prob, week, quarter='12 Week Year 3', month='December'):
    return {'A%d' % r: name, 'B%d' % r: value, 'C%d' % r: week, 'F%d' % r: prob, 'G%d' % r: quarter, 'H%d' % r: 'FY 26-27', 'I%d' % r: month}


def test_the_week_is_the_crms_own_week_of_closure():
    assert G.week_of(4, 'FY 26-27', '12 Week Year 3', 11.0, 'December') == 'FY26/27 Q3 Week 11 (December)'
    assert G.week_of(4, 'FY 26-27', '12 Week Year 1', 2.0, 'April') == 'FY26/27 Q1 Week 2 (April)'
    assert G.week_of(4, 'FY 26-27', '12 Week Year 3', 2.0, 'December') == 'FY26/27 Q3 Week 9 (December)'  # week not in its month: the month's first
    assert G.week_of(4, 'FY 26-27', '12 Week Year 3', None, 'November') == 'FY26/27 Q3 Week 5 (November)'
    assert G.week_of(4, '', '12 Week Year 3', 11.0, 'December') is None
    assert 'FY26/27 Q3 Week 11 (December)' in WEEKS


def test_rows_are_read_and_matched_by_number_then_name():
    book = G.read_book(xlsx({'Faize': {'A14': 'Name of customer', **row(15, 'Hemant Jain 4298', 398000.0, 'Received', 2.0, '12 Week Year 1', 'April'),
                                       **row(16, 'Mr. Kavita Dayani', 1585200.0, 'Maybe', 11.0), **row(17, 'Nobody Here', 5.0, 'Dead', 11.0)},
                             'Mgmt Stats': {'A15': 'Net Sales'}}))
    rows = G.sheet_rows(book, CFG, 4)
    assert [r['name'] for r in rows] == ['Hemant Jain 4298', 'Mr. Kavita Dayani', 'Nobody Here']  # the stats tab is skipped
    assert rows[0]['number'] == 'SUN-4298' and rows[0]['week'] == 'FY26/27 Q1 Week 2 (April)'
    index = ({'SUN-4298': 'd1'}, {('o1', 'kavita dayani'): {'d2'}}, {'kavita dayani': {'d2', 'd9'}}, {'o1': 'Agha Faize', 'o2': 'Ankul Sama'})
    G.match(rows, index, CFG)
    assert [(r['deal'], r['matched']) for r in rows] == [('d1', 'number'), ('d2', 'name'), (None, None)]


def test_a_loose_match_looks_only_in_that_sales_managers_own_deals():
    words = {'o1': [('d1', [{'onkar', 'chaudhari'}, set(), set()]), ('d2', [{'phi', 'design', 'binoy', 'shah'}, {'binoy', 'shah'}, set()]),
                    ('d3', [{'green', 'solution'}, {'ankit', 'soni'}, set()]), ('d4', [{'raj', 'kumar'}, set(), set()]), ('d5', [{'raj', 'malhotra'}, set(), set()])],
             'o2': [('d9', [{'ankit', 'jain'}, set(), set()])]}
    rows = [{'tab': 'Faize', 'name': n, 'number': None} for n in ('Onkar', 'Binoy Shah(Phi Design)', 'Ankit Soni (Guwahati)', 'Raj', 'Ankit Jain', 'Ar. Meena / Onkar')]
    G.match(rows, ({}, {}, {}, {'o1': 'Agha Faize', 'o2': 'Ankul Sama'}, words), CFG)
    assert [(r['deal'], r['matched']) for r in rows] == [('d1', 'loose'), ('d2', 'loose'), ('d3', 'loose'), (None, None), (None, None), ('d1', 'loose')]


def test_several_rows_for_one_deal_the_most_advanced_decides_and_values_add():
    rows = [{'tab': 'Faize', 'row': 15, 'deal': 'd1', 'probability': 'Received', 'value': 100.0, 'week': 'FY26/27 Q1 Week 2 (April)'},
            {'tab': 'Faize', 'row': 16, 'deal': 'd1', 'probability': 'Received', 'value': 50.0, 'week': 'FY26/27 Q3 Week 11 (December)'},
            {'tab': 'Faize', 'row': 17, 'deal': 'd1', 'probability': 'Dead', 'value': 999.0, 'week': None},
            {'tab': 'Faize', 'row': 18, 'deal': 'd2', 'probability': None, 'value': 7.0, 'week': None}]  # no Probability: nothing
    p = G.plan(rows, CFG, WEEKS)
    assert p == {'d1': {'disposition': 'Closed', 'value': 150.0, 'week': 'FY26/27 Q3 Week 11 (December)', 'rows': [('Faize', 15), ('Faize', 16), ('Faize', 17)]}}


def test_the_push_writes_cells_and_appends_new_rows():
    calls = []
    items = [{'tab': 'Faize', 'row': 15, 'cells': {'F': 'Received', 'B': 100.0}, 'dealId': 'd1'},
             {'tab': 'Ankul', 'row': None, 'cells': {'A': 'New client 5600', 'F': 'Maybe'}, 'dealId': 'd2'}]
    assert G.send('sheet', items, None, lambda path, body, token: calls.append((path, body))) == (2, 1)
    assert calls[0] == ('/values:batchUpdate', {'valueInputOption': 'USER_ENTERED', 'data': [
        {'range': "'Faize'!F15", 'values': [['Received']]}, {'range': "'Faize'!B15", 'values': [[100.0]]}]})
    assert calls[1][0].startswith('/values/') and calls[1][1] == {'values': [['New client 5600', '', '', '', '', 'Maybe']]}


def test_nothing_is_written_to_google_without_live_and_a_key(monkeypatch):
    monkeypatch.delenv('GRIP_PUSH', raising=False)
    assert not G.live()[0]
    monkeypatch.setenv('GRIP_PUSH', 'live')
    monkeypatch.setenv('GRIP_SHEET_CREDENTIALS', '/no/such/key.json')
    assert not G.live()[0]


@pytest.fixture
def engine():
    from sqlalchemy import create_engine
    from backend.zoho_mirror import database_url
    try:
        e = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
        with e.connect() as db:
            db.execute(text('select 1 from grip_sheet_rows limit 1'))
    except Exception:
        pytest.skip('needs the local database with migration 0024')
    return e


def test_a_pull_lets_the_sheet_win_and_the_push_sends_back_only_crm_changes(engine):
    owner, d1, d2 = 'gs' + uuid.uuid4().hex[:6], 'gsdeal' + uuid.uuid4().hex[:6], 'gsdeal' + uuid.uuid4().hex[:6]
    num = 'SUN-%04d' % (uuid.uuid4().int % 10000)
    name = 'Zz Testclient ' + uuid.uuid4().hex[:6]
    tab = 'Zq' + uuid.uuid4().hex[:4]
    with engine.connect() as db:  # the pull replaces the sheet's rows: keep the real ones and put them back
        saved = [dict(r._mapping) for r in db.execute(text('select * from grip_sheet_rows'))]
        sync = db.execute(text('select pulled_at, pushed_at, report from grip_sheet_sync where id = 1')).first()
    try:
        with engine.begin() as db:
            for d, data in ((d1, {'Deal_Name': 'Numbered', 'Opportunity_Number': num, 'Amount': 100}),
                            (d2, {'Deal_Name': name})):
                data.update(id=d, Owner={'id': owner, 'name': tab + ' Testsm'})
                db.execute(text("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                                   values ('Deals', :i, now(), now(), 'T', 'T', cast(:d as jsonb), now())"""), {'i': d, 'd': json.dumps(data)})
            db.execute(text("insert into sales_marks (deal_id, pipeline_disposition, value, closure_week) values (:i, 'Maybe', 5, null)"), {'i': d1})
        sheet = xlsx({tab: {**row(15, 'Numbered ' + num[-4:], 250000.0, 'Received', 11.0), **row(16, name, 9000.0, 'Maybe', 5.0, month='November')}})
        report = S_pull(engine, sheet)
        assert report['matched'] == 2 and report['changed'] == 2
        with engine.connect() as db:
            m = {r.deal_id: r for r in db.execute(text('select * from sales_marks where deal_id = any(:i)'), {'i': [d1, d2]})}
            assert (m[d1].pipeline_disposition, float(m[d1].value), m[d1].closure_week) == ('Closed', 250000.0, 'FY26/27 Q3 Week 11 (December)')
            assert m[d2].pipeline_disposition == 'Maybe' and m[d2].closure_week == 'FY26/27 Q3 Week 5 (November)'
            by = {r.by for r in db.execute(text('select by from sales_changes where deal_id = any(:i)'), {'i': [d1, d2]})}
            assert by == {'google-sheet'}
        assert S_pull(engine, sheet)['changed'] == 0  # the same sheet again changes nothing
        assert G.push(engine, CFG)['items'] == []  # nothing changed in the CRM since the pull
        with engine.begin() as db:  # someone sets d2 Lost in the CRM
            db.execute(text("update sales_marks set pipeline_disposition = 'Lost' where deal_id = :i"), {'i': d2})
            db.execute(text("insert into sales_changes (by, deal_id, what, before, after) values ('someone', :i, 'Pipeline disposition', 'Maybe', 'Lost')"), {'i': d2})
        out = G.push(engine, CFG)
        assert out['live'] is False and [(i['tab'], i['row'], i['cells']['F']) for i in out['items']] == [(tab, 16, 'Dead')]
    finally:
        with engine.begin() as db:
            db.execute(text('delete from sales_changes where deal_id = any(:i)'), {'i': [d1, d2]})
            db.execute(text('delete from sales_marks where deal_id = any(:i)'), {'i': [d1, d2]})
            db.execute(text("delete from zoho_records where module = 'Deals' and id = any(:i)"), {'i': [d1, d2]})
            db.execute(text('delete from grip_sheet_rows'))
            for r in saved:
                db.execute(text("""insert into grip_sheet_rows (tab, row, name, probability, value, week, deal_id, matched)
                                   values (:tab, :row, :name, :probability, :value, :week, :deal_id, :matched)"""), r)
            db.execute(text('delete from grip_sheet_sync'))
            if sync:
                db.execute(text('insert into grip_sheet_sync (id, pulled_at, pushed_at, report) values (1, :a, :b, cast(:c as jsonb))'),
                           {'a': sync.pulled_at, 'b': sync.pushed_at, 'c': json.dumps(sync.report)})


def test_rows_zoho_does_not_have_become_crm_only_leads_until_zoho_has_them(engine):
    """Owner, 9 Dec 2026: leave Zoho out first, bring every row in; a later match replaces the sheet lead."""
    owner, tab = 'gs' + uuid.uuid4().hex[:6], 'Zq' + uuid.uuid4().hex[:4]
    name, real = 'Zz Onlysheet ' + uuid.uuid4().hex[:6], 'gsdeal' + uuid.uuid4().hex[:6]
    lead = G.sheet_lead_id(tab, name)
    with engine.connect() as db:
        saved = [dict(r._mapping) for r in db.execute(text('select * from grip_sheet_rows'))]
        sync = db.execute(text('select pulled_at, pushed_at, report from grip_sheet_sync where id = 1')).first()
        others = db.execute(text("select count(*) from zoho_records where module = 'Deals' and data->>'Source_CRM' = 'Grip sheet'")).scalar()
    try:
        with engine.begin() as db:  # the tab's sales manager is in Zoho, the client is not
            db.execute(text("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                               values ('Deals', :i, now(), now(), 'T', 'T', cast(:d as jsonb), now())"""),
                       {'i': 'gsown' + owner, 'd': json.dumps({'id': 'gsown' + owner, 'Deal_Name': 'Someone else', 'Owner': {'id': owner, 'name': tab + ' Testsm'}})})
        sheet = xlsx({tab: {**row(15, name, 400000.0, 'Received', 11.0), **row(16, name + ' scope increase', 50000.0, 'Received', 11.0),
                            **row(17, 'Zz Nostatus ' + owner, 1000.0, '', 11.0)}})
        report = S_pull(engine, sheet)
        assert report['matched'] == 0 and report['sheetLeads'] == 2  # the scope increase is the same client
        with engine.connect() as db:
            d = db.execute(text("select data from zoho_records where module = 'Deals' and id = :i"), {'i': lead}).scalar()
            assert d['Owner']['id'] == owner and d['Stage'] == 'Qualified Lead' and d['Amount'] == 450000.0 and d['Grip_Tab'] == tab
            m = db.execute(text('select * from sales_marks where deal_id = :i'), {'i': lead}).first()
            assert m.pipeline_disposition == 'Closed' and m.value is None and m.closure_week == 'FY26/27 Q3 Week 11 (December)'
            assert not db.execute(text('select 1 from zoho_outbox where zoho_id = :i or crm_ref = :i'), {'i': lead}).first()  # never for Zoho
        assert S_pull(engine, sheet)['sheetLeadsSaved'] == 0  # the same sheet again writes nothing
        with engine.begin() as db:  # now Zoho has the client: the next pull matches it and the sheet lead goes
            db.execute(text("""insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
                               values ('Deals', :i, now(), now(), 'T', 'T', cast(:d as jsonb), now())"""),
                       {'i': real, 'd': json.dumps({'id': real, 'Deal_Name': name, 'Owner': {'id': owner, 'name': tab + ' Testsm'}})})
        report = S_pull(engine, sheet)
        assert report['sheetLeadsRemoved'] == 1
        with engine.connect() as db:
            assert not db.execute(text("select 1 from zoho_records where module = 'Deals' and id = :i"), {'i': lead}).first()
            assert db.execute(text('select pipeline_disposition from sales_marks where deal_id = :i'), {'i': real}).scalar() == 'Closed'
            assert db.execute(text("select count(*) from zoho_records where module = 'Deals' and data->>'Source_CRM' = 'Grip sheet'")).scalar() == others + 1
    finally:
        with engine.begin() as db:
            ids = [r[0] for r in db.execute(text("select id from zoho_records where module = 'Deals' and (data->>'Grip_Tab' = :t or data->'Owner'->>'id' = :o)"),
                                            {'t': tab, 'o': owner})]
            db.execute(text('delete from sales_changes where deal_id = any(:i)'), {'i': ids})
            db.execute(text('delete from sales_marks where deal_id = any(:i)'), {'i': ids})
            db.execute(text("delete from zoho_records where module = 'Deals' and id = any(:i)"), {'i': ids})
            db.execute(text('delete from grip_sheet_rows'))
            for r in saved:
                db.execute(text("""insert into grip_sheet_rows (tab, row, name, probability, value, week, deal_id, matched)
                                   values (:tab, :row, :name, :probability, :value, :week, :deal_id, :matched)"""), r)
            db.execute(text('delete from grip_sheet_sync'))
            if sync:
                db.execute(text('insert into grip_sheet_sync (id, pulled_at, pushed_at, report) values (1, :a, :b, cast(:c as jsonb))'),
                           {'a': sync.pulled_at, 'b': sync.pushed_at, 'c': json.dumps(sync.report)})


def S_pull(engine, data):
    return G.pull(engine, CFG, S.CFG['fyStartMonth'], WEEKS, S.CFG['zoho']['fields'], S.first, S.fy_week, data=data)


def test_the_sheets_opening_row_is_read_by_salesperson():
    book = G.read_book(xlsx({'New Dashboard': {'C25': 'Faize', 'D25': 'Ankul', 'E25': 'Totals', 'B28': 'Opening Confirmed Bucket as of 1st Dec 2026',
                                               'C28': 1950000.0, 'D28': 3700000.0, 'E28': 5650000.0},
                             'Faize': {}, 'Ankul': {}}))
    assert G.sheet_opening(book, CFG) == ('2026-12', {'Faize': 1950000.0, 'Ankul': 3700000.0})  # Totals is not a salesperson
    assert G.sheet_opening(G.read_book(xlsx({'New Dashboard': {'B2': 'Target'}})), CFG) is None
