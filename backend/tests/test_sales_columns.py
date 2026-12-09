"""Zoho's Deal fields as columns of the leads tables (backend/sales_columns.py)."""
from backend import sales_columns as C


def test_zoho_plumbing_is_never_a_column():
    for api in ('id', 'Created_By', 'Record_Status__s', 'Main_Folder_Id', 'Exchange_Rate', 'Data_Dump', 'Something_Id'):
        assert C.TECHNICAL.match(api), api
    for api in ('Client_Sentiment', 'Budget_Sentiment', 'Net_Sales', 'Follow_Up_Date_Time', 'Region', 'PSM'):
        assert not C.TECHNICAL.match(api), api


def test_values_read_as_a_cell_shows_them():
    assert C.plain({'name': 'Agha Faize', 'id': '1'}) == 'Agha Faize'
    assert C.plain(['A', {'name': 'B'}, None]) == 'A, B'
    assert C.plain(True) == 'Yes' and C.plain(False) == 'No' and C.plain(257000) == 257000


def test_the_saved_list_is_sales_fields_only_with_zohos_labels():
    fields = C.catalog()
    assert fields, 'run: python -m backend.sales_columns refresh'
    apis = {f['api'] for f in fields}
    assert {'Client_Sentiment', 'Budget_Sentiment', 'Net_Sales'} <= apis
    assert not any(C.TECHNICAL.match(a) for a in apis)
    assert all(f['filled'] >= C.MIN_FILLED and f['label'] and f['group'] for f in fields)


def test_invisible_text_direction_marks_are_removed():
    assert C.plain('\u202a07017555785\u202c') == '07017555785'
    from backend.sales_sheet import first
    assert first({'Mobile': '\u202a+91 98765 43210\u202c'}, ['Mobile']) == '+91 98765 43210'
