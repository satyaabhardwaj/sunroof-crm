"""Link a CRM login to its Sunrooof department (and staff record), or list the staff records to link to.

Every non-admin login needs this once, or the CRM says "Your Sunrooof department has not been assigned".
Same safety rules as backend.provision_user: development uses the local configuration; a hosted database needs
exported configuration and --confirm-target HOST/DATABASE.

  python -m backend.sunroof_member --list
  python -m backend.sunroof_member --email designer@company.com --department design --staff-id zoho-123
  python -m backend.sunroof_member --email accounts@company.com --department accounts
"""
import argparse
import os
from sqlalchemy import create_engine, select, update
from sqlalchemy.engine import make_url
from .config import Settings
from .local import load
from .models import credentials, state, users

DEPARTMENTS = ('design', 'design-head', 'measurement', 'accounts', 'factory', 'sales-head', 'sales-manager')


def staff(engine):
    """Designers and visit people that a login can be linked to."""
    with engine.connect() as db:
        data = (db.scalar(select(state.c.payload).where(state.c.id == 1)) or {}).get('sunroof', {})
    return ([('design', d['id'], d['name']) for d in data.get('designers', [])] +
            [('measurement', w['id'], f"{w['name']} ({'executive' if w.get('kind') == 'executive' else 'installation manager'})") for w in data.get('workers', [])])


def link(engine, email, department, staff_id=''):
    """Link one login. Returns the user id. Raises ValueError with a plain reason."""
    if department not in DEPARTMENTS: raise ValueError('Choose one of: ' + ', '.join(DEPARTMENTS))
    with engine.begin() as db:
        uid = db.scalar(select(credentials.c.user_id).join(users, users.c.id == credentials.c.user_id)
                        .where(credentials.c.email == email.strip().lower(), users.c.active == 1))
        if not uid: raise ValueError('No active login with that email. Create it first with backend.provision_user.')
        row = db.execute(select(state).where(state.c.id == 1)).mappings().first()
        if not row: raise ValueError('The CRM database has no workspace yet.')
        payload = row['payload']; data = payload.setdefault('sunroof', {})
        if department == 'sales-manager':
            from .sales_sheet import sm_tabs
            if staff_id not in sm_tabs(): raise ValueError('Give --staff-id = the sales manager\'s sheet tab, one of: ' + ', '.join(sm_tabs()))
        elif department in ('design', 'measurement'):
            roster = data.get('designers' if department == 'design' else 'workers', [])
            if not any(p['id'] == staff_id for p in roster): raise ValueError('Give --staff-id from --list for designers and visit people.')
        elif department != 'sales-manager':
            staff_id = ''
        data['members'] = [m for m in data.get('members', []) if m['userId'] != uid] + [{'userId': uid, 'department': department, 'staffId': staff_id}]
        changed = db.execute(update(state).where(state.c.id == 1, state.c.rev == row['rev']).values(payload=payload, rev=row['rev'] + 1))
        if changed.rowcount != 1: raise ValueError('Someone saved at the same moment. Run it again.')
    return uid


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--list', action='store_true', help='List designers and visit people with their ids')
    parser.add_argument('--email')
    parser.add_argument('--department', choices=DEPARTMENTS)
    parser.add_argument('--staff-id', default='')
    parser.add_argument('--confirm-target', help='Required outside development: exact database host/database (no password)')
    args = parser.parse_args()
    explicit_hosted = os.environ.get('CRM_ENV') in ('production', 'preview')
    if not explicit_hosted and not os.environ.get('VERCEL'):
        load()
    settings = Settings.load()
    if settings.environment != 'development':
        if not explicit_hosted:
            parser.error('Hosted changes require explicitly exported configuration; local fallback is forbidden.')
        target = make_url(settings.database_url)
        if args.confirm_target != f'{target.host}/{target.database}':
            parser.error('Confirm the independently verified target with --confirm-target HOST/DATABASE.')
    engine = create_engine(settings.database_url, hide_parameters=True)
    try:
        if args.list:
            for kind, ident, name in staff(engine): print(f'{kind:12} {ident:40} {name}')
            return
        if not (args.email and args.department): parser.error('Give --email and --department (or --list).')
        uid = link(engine, args.email, args.department, args.staff_id)
        print(f'Linked {args.email} to {args.department}' + (f' ({args.staff_id})' if args.staff_id else '') + f' · user {uid}')
    except ValueError as problem:
        raise SystemExit(str(problem)) from None
    finally:
        engine.dispose()


if __name__ == '__main__':
    main()
