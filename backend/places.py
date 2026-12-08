"""Countries and their states for the closure form's billing and shipping address (8 Dec 2026, owner: "a country dropdown,
India by default, and every state of every country").

The names are Zoho's own (the Deals address picklists), so Zoho takes every value. Zoho keeps no link between a state and
its country, so zoho_blueprints/places.json is made once, in this order of trust:
  1. the country/state pairs in Zoho's own records (the mirror), seen at least MIN_RECORDS times;
  2. a state named for its country by Zoho ("Punjab (India)"), or named exactly like an ISO 3166-2 region of one country;
  3. Zoho lists the states country by country, so a state between two states of the same country belongs to it.
A state none of these place is never guessed: it is offered as "Other" under every country.

    PYTHONPATH=<folder with pycountry> python -m backend.places refresh     (GET only on Zoho; pycountry only for this)
"""
import json
import re
import sys
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

FILE = Path(__file__).resolve().parent / 'zoho_blueprints' / 'places.json'
DEFAULT_COUNTRY = 'India'
# Zoho country names that are not ISO names (ISO 3166-1 codes).
ALIASES = {'Russia': 'RU', 'Brunei': 'BN', 'Cape Verde': 'CV', "Cote D'Ivoire (Ivory Coast)": 'CI', 'Democratic Republic of the Congo': 'CD',
           'Falkland Islands': 'FK', 'Fiji Islands': 'FJ', 'Hong Kong S.A.R.': 'HK', 'Macau S.A.R.': 'MO', 'Micronesia': 'FM',
           'Palestine': 'PS', 'Pitcairn Island': 'PN', 'South Georgia': 'GS', 'Svalbard and Jan Mayen Islands': 'SJ',
           'Vatican City State (Holy See)': 'VA', 'Wallis and Futuna Islands': 'WF', 'Kosovo': 'XK', 'Guernsey and Alderney': 'GG'}
MIN_RECORDS = 2  # a country/state pair must appear this often in Zoho's records to be trusted
GENERIC = r'\b(Province|Region|State|District|Governorate|County|Department|Prefecture|Oblast|Municipality|Parish|Division|Emirate)\b'


def places():
    try:
        return json.loads(FILE.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return {'countries': [DEFAULT_COUNTRY], 'default': DEFAULT_COUNTRY, 'states': {}, 'other': []}


def norm(text):
    return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode().lower())


def assign(countries, states, pairs, subdivisions, codes):
    """{state: country} by the three rules above. `pairs` are (country, state) seen in Zoho's records, `subdivisions`
    (normalised name, ISO country code), `codes` {Zoho country: ISO code}."""
    by_code = {v: k for k, v in codes.items()}
    by_name = {}
    for n, cc in subdivisions:
        by_name.setdefault(n, set()).add(cc)
    seen = {}
    for (country, state), n in pairs.items():
        if country in codes and state in states and n >= MIN_RECORDS:  # one record can be a typo
            seen.setdefault(state, Counter())[country] += n
    out = []
    for st in states:
        if st in seen:
            out.append(seen[st].most_common(1)[0][0])
            continue
        m = re.match(r'(.*) \((.*)\)$', st)
        base, hint = (m.group(1), m.group(2)) if m else (st, None)
        if hint in codes:
            out.append(hint)
            continue
        found = by_name.get(norm(base)) or by_name.get(norm(re.sub(GENERIC, '', base)))
        out.append(by_code.get(next(iter(found))) if found and len(found) == 1 else None)
    for i, c in enumerate(out):  # between two states of one country: that country
        if c is None:
            before = next((x for x in reversed(out[:i]) if x), None)
            after = next((x for x in out[i + 1:] if x), None)
            if before and before == after:
                out[i] = before
    return dict(zip(states, out))


def refresh(engine):
    import pycountry
    from sqlalchemy import text
    from .zoho_mirror import Zoho
    status, payload = Zoho().get('settings/fields', {'module': 'Deals'})
    if status != 200:
        raise SystemExit('Zoho would not answer (%s).' % status)
    fields = {f['api_name']: f for f in payload['fields']}
    pick = lambda api: [v['display_value'] for v in fields[api]['pick_list_values'] if v['display_value'] != '-None-']
    countries, states = pick('Billing_Address_Country_Region'), pick('Billing_Address_State_Province')
    codes = dict(ALIASES)
    for z in countries:
        for c in pycountry.countries:
            if z not in codes and norm(z) in {norm(getattr(c, a)) for a in ('name', 'common_name', 'official_name') if hasattr(c, a)}:
                codes[z] = c.alpha_2
    pairs = Counter()
    with engine.connect() as db:
        for pre in ('Billing_Address', 'Shipping_Address'):
            for country, state, n in db.execute(text(f"""select data->>'{pre}_Country_Region', data->>'{pre}_State_Province', count(*)
                                                        from zoho_records where data->>'{pre}_State_Province' is not null group by 1, 2""")):
                pairs[(country, state)] += n
    placed = assign(countries, states, pairs, [(norm(s.name), s.country_code) for s in pycountry.subdivisions], codes)
    by_country = {}
    for st, country in placed.items():
        if country:
            by_country.setdefault(country, []).append(st)
    out = {'saved': date.today().isoformat(), 'from': "Zoho Deals address picklists; states placed by Zoho's records, ISO 3166-2 names "
                                                       "and Zoho's own order (backend/places.py)",
           'default': DEFAULT_COUNTRY, 'countries': countries,
           'states': {c: sorted(v) for c, v in sorted(by_country.items())},
           'other': sorted(st for st, c in placed.items() if not c)}
    FILE.write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    return out


if __name__ == '__main__':
    if (sys.argv[1:] or [''])[0] != 'refresh':
        sys.exit(__doc__)
    from sqlalchemy import create_engine
    from .zoho_mirror import database_url
    saved = refresh(create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1)))
    print(len(saved['countries']), 'countries;', sum(map(len, saved['states'].values())), 'states placed;', len(saved['other']), 'under Other')
