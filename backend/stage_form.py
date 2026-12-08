"""What Zoho asks when a lead moves stage (8 Dec 2026, owner: "ask what it used to ask, crisp and accurate from the Zoho flows").

Zoho's "Deal Stage Wise" blueprint shows a short form on each move: Stalled asks for a follow-up date and time, Lost for
the disposition, a dead reason and a note, Price Discussion for six things, and so on. The same questions come up whatever
stage the deal leaves, so they are kept by the stage it goes to in zoho_blueprints/deal_stage_fields.json, saved from
Zoho itself (never typed by hand):

    python -m backend.stage_form refresh      read Zoho's blueprint on one deal per stage (GET only) and save the file,
                                              with the colour Zoho shows each stage, region, source and disposition in

On top of Zoho's questions sit the owner's own rules (sales_sheet.json → stageRules, 8 Dec 2026): what must be filled
on each move (a note on every move; Price Discussion: discount, follow-up, note), what is dropped, and Tax Type set by
itself from the client's number (an Indian number is TAX@18; only other countries are asked).
"""
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path

from fastapi import HTTPException

FILE = Path(__file__).resolve().parent / 'zoho_blueprints' / 'deal_stage_fields.json'
NOTES = 'Notes'  # a note asked on a move goes to Zoho as a Note on the deal, not as a field
KINDS = {'picklist', 'date', 'datetime', 'double', 'integer', 'text', 'textarea', 'notes'}


def catalogue():
    try:
        return json.loads(FILE.read_text(encoding='utf-8'))['stages']
    except FileNotFoundError:
        return {}


RULES = json.loads((Path(__file__).resolve().parent / 'sales_sheet.json').read_text(encoding='utf-8'))['stageRules']
NOTE_FIELD = {'api': NOTES, 'label': 'Notes', 'type': 'notes', 'required': True}


def indian(phone):
    """An Indian number: +91 / 91 followed by 10 digits, or a bare 10-digit mobile starting 6–9."""
    digits = re.sub(r'\D', '', str(phone or ''))
    code = RULES['tax']['indianCode']
    return (digits.startswith(code) and len(digits) == len(code) + 10) or (len(digits) == 10 and digits[0] in '6789')


def form(stage, deal=None):
    """What a move to this Zoho stage asks: Zoho's questions with the owner's rules applied.
    {'fields': [...], 'zohoScreen': bool, 'auto': {field: value set by itself}}."""
    base = catalogue().get(stage) or {'fields': [], 'zohoScreen': False}
    rule, every = RULES.get(stage) or {}, RULES['every']
    required = set(rule.get('required') or [f['api'] for f in base['fields'] if f['required']]) | set(every['required'])
    fields = [dict(f, required=f['api'] in required) for f in base['fields'] if f['api'] not in rule.get('hide', [])]
    if NOTES in required and not any(f['api'] == NOTES for f in fields):
        fields.append(dict(NOTE_FIELD))
    auto, tax = {}, RULES['tax']
    if any(f['api'] == tax['field'] for f in fields):
        phones = [(deal or {}).get(k) for k in tax['phoneFields']]
        if any(indian(x) for x in phones if x):
            auto[tax['field']] = tax['indianValue']
            fields = [f for f in fields if f['api'] != tax['field']]
        else:
            fields = [dict(f, required=True) if f['api'] == tax['field'] else f for f in fields]
    fields.sort(key=lambda f: not f['required'])  # what must be filled comes first
    tint = colours()
    fields = [dict(f, colours=tint[f['api']]) if f.get('options') and f['api'] in tint else f for f in fields]  # Zoho's colour per choice
    return dict(base, fields=fields, auto=auto, files=rule.get('files'))


def _field(f):
    kind = f.get('data_type')
    if kind == 'notes':
        return {'api': NOTES, 'label': 'Notes', 'type': 'notes', 'required': bool(f.get('mandatory', True))}
    out = {'api': f['api_name'], 'label': f.get('display_label') or f['api_name'], 'type': kind,
           # Zoho marks a field it lets you leave empty with $optional; anything else on a move must be filled.
           'required': not f.get('$optional', False)}
    if kind == 'picklist':
        out['options'] = [p['display_value'] for p in f.get('pick_list_values') or [] if p.get('display_value') not in (None, '-None-')]
    return out


def shape(transitions):
    """Zoho's blueprint transitions (several deals, any stage) → questions by the stage each move goes to."""
    stages = {}
    for t in transitions:
        to = t.get('next_field_value')
        if not to or to in stages:
            continue
        raw = t.get('fields') or []
        screen = any(f.get('data_type') in ('widget', 'kiosk') for f in raw)
        stages[to] = {'fields': [] if screen else [_field(f) for f in raw if f.get('data_type') in KINDS],
                      'zohoScreen': screen, 'action': t.get('name')}
    return stages


def refresh(engine):
    from sqlalchemy import text
    from .zoho_mirror import Zoho
    with engine.connect() as db:
        ids = [r[0] for r in db.execute(text("""select distinct on (data->>'Stage') id from zoho_records
                                               where module = 'Deals' and id ~ '^[0-9]+$' order by data->>'Stage', modified_time desc"""))]
    z, transitions = Zoho(), []
    for i in ids:
        status, payload = z.get('Deals/%s/actions/blueprint' % i)
        if status == 200:
            transitions += (payload.get('blueprint') or {}).get('transitions') or []
    stages = shape(transitions)
    FILE.write_text(json.dumps({'saved': date.today().isoformat(), 'from': 'Zoho Deals blueprint "Deal Stage Wise"',
                                'stages': dict(sorted(stages.items()))}, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    status, payload = z.get('settings/fields', {'module': 'Deals'})
    if status == 200:
        COLOURS_FILE.write_text(json.dumps({'saved': date.today().isoformat(), 'from': 'Zoho Deals picklist colours',
                                            'fields': colours_of(payload.get('fields') or [])}, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    return stages


COLOURS_FILE = FILE.with_name('deal_colours.json')
COLOURED_FIELDS = ('Stage', 'Region', 'Lead_Source', 'Opportunity_Disposition', 'Dead_Reason')


def colours_of(fields):
    """The colour Zoho shows each choice in (its picklist colour codes), for the fields the sales pages colour-code."""
    return {f['api_name']: {v['display_value']: v['colour_code'] for v in f.get('pick_list_values') or [] if v.get('colour_code')}
            for f in fields if f['api_name'] in COLOURED_FIELDS}


def colours():
    try:
        return json.loads(COLOURS_FILE.read_text(encoding='utf-8'))['fields']
    except FileNotFoundError:
        return {}


def zoho_datetime(value, label):
    """'2026-12-10T11:00' (the person's own time, India) as Zoho takes it, with the offset."""
    v = str(value).strip()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}', v[:16]):
        raise HTTPException(422, label + ': a date and time')
    return datetime.fromisoformat(v[:16]).strftime('%Y-%m-%dT%H:%M:00+05:30')


def worth_prefilling(field, value):
    """Zoho's form starts from what the deal holds, but not a note (new each time), a zero (a discount must be given),
    or a date already past (a follow-up is a new promise)."""
    if field['type'] == 'notes' or value in (None, '', 0, 0.0):
        return False
    if field['type'] in ('date', 'datetime'):
        try:
            when = datetime.fromisoformat(str(value))
        except ValueError:
            return False
        now = datetime.now(when.tzinfo) if when.tzinfo else datetime.now()
        return when >= now if field['type'] == 'datetime' else when.date() >= now.date()
    return True


def check(stage, answers, deal=None):
    """The answers to a move's questions, checked against what Zoho accepts. Returns (zoho fields, note text); fields
    the form sets by itself (Tax Type for an Indian number) are included."""
    spec = form(stage, deal)
    answers = {k: v for k, v in (answers or {}).items() if v not in (None, '')}
    known = {f['api']: f for f in spec['fields']}
    unknown = sorted(set(answers) - set(known))
    if unknown:
        raise HTTPException(422, 'Zoho does not ask for %s on a move to %s.' % (', '.join(unknown), stage))
    missing = [f['label'] for f in spec['fields'] if f['required'] and f['api'] not in answers]
    if missing:
        raise HTTPException(422, 'Still needed: ' + ', '.join(missing))
    fields, note = dict(spec['auto']), None
    for api, v in answers.items():
        f, v = known[api], str(v).strip()[:2000]
        if f['type'] == 'notes':
            note = v
        elif f['type'] == 'picklist':
            if v not in f['options']:
                raise HTTPException(422, '%s: choose one of %s' % (f['label'], ', '.join(f['options'])))
            fields[api] = v
        elif f['type'] == 'date':
            try:
                fields[api] = date.fromisoformat(v).isoformat()
            except ValueError:
                raise HTTPException(422, f['label'] + ': a date, like 2026-12-31') from None
        elif f['type'] == 'datetime':
            fields[api] = zoho_datetime(v, f['label'])
        elif f['type'] in ('double', 'integer'):
            try:
                n = float(v)
            except ValueError:
                raise HTTPException(422, f['label'] + ': a number') from None
            if n != n or n in (float('inf'), float('-inf')) or n < 0:
                raise HTTPException(422, f['label'] + ': a number')
            fields[api] = int(n) if f['type'] == 'integer' else n
        else:
            fields[api] = v
    return fields, note


if __name__ == '__main__':
    if (sys.argv[1:] or [''])[0] != 'refresh':
        sys.exit(__doc__)
    from sqlalchemy import create_engine
    from .zoho_mirror import database_url
    saved = refresh(create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1)))
    for stage, s in saved.items():
        print('%-24s %s' % (stage, 'Zoho screen' if s['zohoScreen'] else ', '.join(f['label'] for f in s['fields']) or '—'))
