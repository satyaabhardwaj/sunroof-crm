"""The data for the sales artifacts (8 Dec 2026, owner: "an artifact for Sameer, and one for Faize, working end to end").

Reads the running CRM (backend on 127.0.0.1:4301 in local mode) with GET requests only, and writes one JSON file the
artifact's built-in stand-in backend answers from (tools/sales-artifact/mock-api.ts). Real client data: the file goes
to .local/ (never committed) and only into the owner's private artifacts.

    .venv/bin/python tools/sales-artifact/snapshot.py            -> .local/artifacts/sales-snapshot.json
"""
import json
import sys
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

BASE = 'http://127.0.0.1:4301'
OUT = Path(__file__).resolve().parents[2] / '.local' / 'artifacts' / 'sales-snapshot.json'


def get(path, ok=(200,)):
    try:
        with urllib.request.urlopen(BASE + path, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code in ok:
            raise
        return None


def months(fy_start):
    y, m = int(fy_start[:4]), int(fy_start[5:7])
    out = []
    for i in range(12):
        mm = (m - 1 + i) % 12 + 1
        out.append('%d-%02d' % (y + (m - 1 + i) // 12, mm))
    return out


def main():
    sheet = get('/api/sales/sheet')
    if not sheet:
        sys.exit('The CRM backend does not answer on %s (start it, in local mode).' % BASE)
    leads = [dict(x, sm=sm) for sm, rows in sheet['rows'].items() for x in rows]
    sample = next((x['dealId'] for x in leads if not x['dealId'].startswith('crm-')), leads[0]['dealId'])
    q = urllib.parse.quote
    snap = {'built': date.today().isoformat(), 'sheet': sheet, 'layout': get('/api/sales/sheet/layout'),
            'places': get('/api/sales/places'), 'architects': get('/api/sales/architects')}
    # What each stage move asks (the form, without this deal's own answers: the artifact fills them from the lead).
    snap['stageForms'] = {}
    for stage in sheet['stageChoices']:
        spec = get('/api/sales/stage-form?to=%s&dealId=%s' % (q(stage), q(sample)))
        if spec:
            spec['values'] = {}
            snap['stageForms'][stage] = spec
    snap['quote'] = get('/api/sales/quote/%s' % q(sample))
    snap['plan'] = get('/api/sales/plan/%s' % q(sample))
    snap['closure'] = get('/api/sales/closure/%s' % q(sample))
    # Money of every lead that has an order in the CRM, and its PI per share.
    snap['money'], snap['pi'] = {}, {}
    for x in leads:
        m = get('/api/sales/orders/%s/money' % q(x['dealId']))
        if m:
            snap['money'][x['dealId']] = m
            for row in m.get('ledger', []):
                pi = get('/api/sales/orders/%s/pi?share=%s' % (q(x['dealId']), q(row['name'])))
                if pi:
                    snap['pi']['%s|%s' % (x['dealId'], row['name'])] = pi
    # Incentives for every month of the year: the team, and each sales manager.
    snap['incentive'] = {}
    for month in months(sheet['fyStart']):
        for count in ('', 'sheet', 'zoho'):
            snap['incentive']['%s||%s' % (month, count)] = get('/api/sales/incentive?month=%s%s' % (month, '&count=' + count if count else ''))
        for sm in sheet['rows']:
            snap['incentive']['%s|%s|' % (month, sm)] = get('/api/sales/incentive?month=%s&sm=%s' % (month, q(sm)))
    # Calendars: every sales manager, month by month across the year (62 days at most a call).
    snap['calendar'] = {}
    start = date.fromisoformat(sheet['fyStart'])
    for sm in sheet['rows']:
        items = {'events': [], 'followUps': [], 'calls': []}
        a = start
        while a < start + timedelta(days=366):
            b = a + timedelta(days=55)
            c = get('/api/sales/calendar?%s' % urllib.parse.urlencode({'sm': sm, 'start': a.isoformat(), 'end': b.isoformat()}))
            if c:
                for k in items:
                    items[k] += c.get(k, [])
            a = b + timedelta(days=1)
        snap['calendar'][sm] = items
    # Zoho's Deal fields that can be columns, and their values on every lead (25 fields a call).
    snap['columns'] = get('/api/sales/columns/catalog')['fields']
    snap['columnValues'] = {}
    apis = [f['api'] for f in snap['columns']]
    for i in range(0, len(apis), 25):
        part = get('/api/sales/columns?fields=%s' % q(','.join(apis[i:i + 25])))['values']
        for deal, vals in part.items():
            snap['columnValues'].setdefault(deal, {}).update({k: v for k, v in vals.items() if v not in (None, '')})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(snap, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('wrote %s (%d KB): %d leads, %d orders, %d stage forms' % (OUT, OUT.stat().st_size // 1024, len(leads), len(snap['money']), len(snap['stageForms'])))


if __name__ == '__main__':
    main()
