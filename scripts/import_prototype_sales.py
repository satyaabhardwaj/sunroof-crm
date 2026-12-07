"""Bring the Sunrooof CRM prototype's own sales data into this CRM (7 Dec 2026), once:
Sameer's Pipeline dispositions and CRM-typed weeks of closure (per Zoho deal id), the monthly targets (per Zoho user
id) and the sheet's own cell edits. Reads the prototype's data/store.json; never changes it. Re-running overwrites
these rows with the prototype's values.

    .venv/bin/python scripts/import_prototype_sales.py "/Users/magppie/Documents/sunrooof crm/data/store.json"
"""
import json
import sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import psycopg
from backend.zoho_mirror import database_url

store = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
marks = targets = edits = 0
with psycopg.connect(database_url()) as db:
    for r in store['records']:
        f = r.get('fields') or {}
        if r.get('module') != 'pipeline' or not r.get('zohoId'):
            continue
        if f.get('Pipeline_Disposition') or (f.get('Closure_Week') and r.get('source') == 'local'):
            db.execute("""insert into sales_marks (deal_id, pipeline_disposition, updated_by) values (%s, %s, 'prototype-import')
                          on conflict (deal_id) do update set pipeline_disposition = excluded.pipeline_disposition""",
                       (str(r['zohoId']), f.get('Pipeline_Disposition')))
            marks += 1
    for person, months in (store.get('targets') or {}).items():
        for month, amount in months.items():
            if amount is None:
                continue
            db.execute("""insert into sales_targets (sm_id, month, amount, updated_by) values (%s, %s, %s, 'prototype-import')
                          on conflict (sm_id, month) do update set amount = excluded.amount""", (person.lstrip('z'), month, amount))
            targets += 1
    for key, e in (store.get('sheetEdits') or {}).items():
        tab, _, ref = key.partition('!')
        db.execute("""insert into sheet_edits (tab, ref, value, updated_by) values (%s, %s, %s, 'prototype-import')
                      on conflict (tab, ref) do update set value = excluded.value""", (tab, ref, str(e.get('v'))))
        edits += 1
print('imported: %d pipeline dispositions, %d monthly targets, %d sheet edits' % (marks, targets, edits))
