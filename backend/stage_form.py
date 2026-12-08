"""What Zoho asks when a lead moves stage (8 Dec 2026, owner: "ask what it used to ask, crisp and accurate from the Zoho flows").

Zoho's "Deal Stage Wise" blueprint shows a short form on each move: Stalled asks for a follow-up date and time, Lost for
the disposition, a dead reason and a note, Price Discussion for six things, and so on. The same questions come up whatever
stage the deal leaves, so they are kept by the stage it goes to in zoho_blueprints/deal_stage_fields.json, saved from
Zoho itself (never typed by hand):

    python -m backend.stage_form refresh      read Zoho's blueprint on one deal per stage (GET only) and save the file

A move whose Zoho step is one of Zoho's own screens (a widget: Payment Awaited, Raw Quote, …) asks nothing here.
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


def form(stage):
    """{'fields': [...], 'zohoScreen': bool} for a move to this Zoho stage; nothing asked when Zoho asks nothing."""
    return catalogue().get(stage) or {'fields': [], 'zohoScreen': False}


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
    return stages


def check(stage, answers):
    """The answers to a move's questions, checked against what Zoho accepts. Returns (zoho fields, note text)."""
    spec = form(stage)
    answers = {k: v for k, v in (answers or {}).items() if v not in (None, '')}
    known = {f['api']: f for f in spec['fields']}
    unknown = sorted(set(answers) - set(known))
    if unknown:
        raise HTTPException(422, 'Zoho does not ask for %s on a move to %s.' % (', '.join(unknown), stage))
    missing = [f['label'] for f in spec['fields'] if f['required'] and f['api'] not in answers]
    if missing:
        raise HTTPException(422, 'Zoho needs: ' + ', '.join(missing))
    fields, note = {}, None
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
            if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}', v[:16]):
                raise HTTPException(422, f['label'] + ': a date and time')
            # The person's own time on this Mac's India clock: Zoho wants the offset with it.
            fields[api] = datetime.fromisoformat(v[:16]).strftime('%Y-%m-%dT%H:%M:00+05:30')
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
