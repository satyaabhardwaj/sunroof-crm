"""Columns from Zoho for the leads tables (9 Dec 2026, owner: "like in Zoho, add columns from the Deal fields, only what
is relevant for sales, and arrange them as I like").

    python -m backend.sales_columns refresh     reads Zoho's Deal fields (GET only) and how full each one is in the
                                                mirror, and writes zoho_blueprints/deal_columns.json

The list keeps a field when it is a sales field (not an id, a system flag, a sync marker or an upload) and holds a value
on at least MIN_FILLED of this year's leads; each keeps Zoho's own label and type, grouped as Zoho's type suggests.

GET /api/sales/columns/catalog         the fields that can be columns
GET /api/sales/columns?fields=A,B,…    those fields' values for the viewer's leads ({dealId: {A: …, B: …}}), from the
                                       mirror (no Zoho call); a sales manager gets only their own leads
"""
import json
import re
import sys
from datetime import date
from pathlib import Path

from fastapi import HTTPException, Request
from sqlalchemy import text

from .crm_bin import HIDDEN_LEADS

FILE = Path(__file__).with_name('zoho_blueprints') / 'deal_columns.json'
MIN_FILLED = 0.01
MAX_COLUMNS = 25
# Zoho's own bookkeeping and plumbing, never a sales column.
TECHNICAL = re.compile(r'^(id|Created_By|Modified_By|Record_Status__s|Exchange_Rate|Currency|Change_Log_Time__s|Main_Folder_Id|Is_sub_form_id_fetched|'
                       r'Filter_Data_For_User|Is_Site_Update|Data_Dump|Update_Fields|Round_Robin_Test|Imported|Tag|Books_Customer_ID|Grand_Total_In_Words|'
                       r'Qualification_Form_Version|Create_Order|Entry_By|Layout|Locked__s|.*_Id|.*__s)$')
SKIP_TYPES = {'fileupload', 'imageupload', 'subform', 'multiselectlookup', 'profileimage', 'autonumber_hidden'}
GROUPS = {'currency': 'Money', 'double': 'Numbers', 'integer': 'Numbers', 'bigint': 'Numbers', 'percent': 'Numbers', 'date': 'Dates', 'datetime': 'Dates',
          'phone': 'Contact', 'email': 'Contact', 'website': 'Contact', 'picklist': 'Choices', 'multiselectpicklist': 'Choices', 'boolean': 'Choices',
          'lookup': 'Linked', 'ownerlookup': 'Linked', 'userlookup': 'Linked', 'formula': 'Worked out', 'textarea': 'Notes'}


def catalog():
    try:
        return json.loads(FILE.read_text(encoding='utf-8'))['fields']
    except FileNotFoundError:
        return []


def refresh(engine, since):
    from .zoho_mirror import Zoho
    status, payload = Zoho().get('settings/fields', {'module': 'Deals'})
    if status != 200:
        raise SystemExit('Zoho would not answer (%s).' % status)
    with engine.connect() as db:
        total = db.execute(text("""select count(*) from zoho_records where module = 'Deals'
                                   and coalesce(data->>'Lead_Qualified_Date', left(data->>'Created_Time', 10)) >= :s"""), {'s': since}).scalar() or 1
        filled = dict(db.execute(text("""select k, count(*) from zoho_records, jsonb_each(data) as j(k, v) where module = 'Deals'
                                        and coalesce(data->>'Lead_Qualified_Date', left(data->>'Created_Time', 10)) >= :s
                                        and v not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, 'false'::jsonb) group by k"""), {'s': since}).all())
    fields = []
    for f in payload['fields']:
        api, kind = f['api_name'], f.get('data_type', '')
        share = filled.get(api, 0) / total
        if TECHNICAL.match(api) or kind in SKIP_TYPES or share < MIN_FILLED:
            continue
        fields.append({'api': api, 'label': f.get('field_label') or api, 'type': kind, 'group': GROUPS.get(kind, 'Text'), 'filled': round(share, 3)})
    fields.sort(key=lambda x: (-x['filled'], x['label']))
    FILE.write_text(json.dumps({'saved': date.today().isoformat(), 'from': "Zoho's Deal fields (settings/fields) and how full each is in the mirror since %s" % since,
                                'fields': fields}, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    return fields


def plain(v):
    """A Zoho value as a cell shows it: a lookup's name, a list joined, a true/false as Yes/No."""
    if isinstance(v, dict):
        return v.get('name') or v.get('id')
    if isinstance(v, list):
        return ', '.join(str(plain(x)) for x in v if x not in (None, ''))
    if isinstance(v, bool):
        return 'Yes' if v else 'No'
    from .sales_sheet import clean
    return clean(v)


def register(app, engine, access, team, fy_start):
    @app.get('/api/sales/columns/catalog')
    def columns_catalog(request: Request):
        access(request, own=True)
        return {'fields': catalog()}

    @app.get('/api/sales/columns')
    def column_values(request: Request, fields: str = ''):
        user, _ = access(request, own=True)
        known = {f['api'] for f in catalog()}
        wanted = [f for f in fields.split(',') if f in known][:MAX_COLUMNS]
        if not wanted:
            return {'values': {}}
        with engine.connect() as db:
            sms = team(db)
            ids = [sms[user['sm']]] if user.get('sm') else list(sms.values())
            if user.get('sm') and not ids[0]:
                raise HTTPException(404, 'No leads.')
            rows = db.execute(text("""select id, (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(data) where key = any(:keys)) as data
                                      from zoho_records where module = 'Deals' and data->'Owner'->>'id' = any(:ids) and id not in """ + HIDDEN_LEADS + """
                                      and coalesce(data->>'Lead_Qualified_Date', left(data->>'Created_Time', 10)) >= :since"""),
                              {'keys': wanted, 'ids': ids, 'since': fy_start()})
            return {'values': {r.id: {k: plain(v) for k, v in r.data.items()} for r in rows}}


if __name__ == '__main__':
    if (sys.argv[1:] or [''])[0] != 'refresh':
        sys.exit(__doc__)
    from sqlalchemy import create_engine
    from .sales_sheet import fy_start
    from .zoho_mirror import database_url
    saved = refresh(create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1)), fy_start())
    print('%d fields can be columns' % len(saved))
    for f in saved:
        print('  %-44s %-14s %3d%%  %s' % (f['label'][:44], f['type'], round(100 * f['filled']), f['api']))
