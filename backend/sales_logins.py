"""Logins for the sales team in one go (owner, 9 Dec 2026: "Sameer and every SM").

    python -m backend.sales_logins template     writes .local/sales-logins.csv: Sameer and every sales manager's
                                                sheet tab, emails empty, for you to fill in
    python -m backend.sales_logins apply        creates each missing login, links it (Sameer: sales-head, everyone
                                                else: sales-manager on their own tab) and writes each new login's
                                                temporary password to .local/sales-logins-passwords.txt (this
                                                Mac only, never printed); existing logins are only linked

Rows with no email are skipped. Same safety as backend.provision_user: the local database by default; a hosted one only
with exported configuration and --confirm-target HOST/DATABASE.
"""
import argparse
import csv
import os
import secrets
from pathlib import Path

from sqlalchemy import create_engine, select
from sqlalchemy.engine import make_url

from .config import Settings
from .local import load
from .models import credentials
from .provision_user import provision
from .sunroof_member import link

LOCAL = Path(__file__).resolve().parent.parent / '.local'
LIST = LOCAL / 'sales-logins.csv'
PASSWORDS = LOCAL / 'sales-logins-passwords.txt'
HEAD = ('Sameer', 'sales-head')


def template():
    from .sales_sheet import sm_tabs
    rows = [HEAD] + [(tab, 'sales-manager') for tab in sm_tabs()]
    if LIST.exists():
        raise SystemExit('%s already exists: fill it in, or remove it to start again.' % LIST)
    LOCAL.mkdir(exist_ok=True)
    with LIST.open('w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['name', 'department', 'email'])
        w.writerows([name, dept, ''] for name, dept in rows)
    return len(rows)


def apply(engine, realm=''):
    """Returns (created, linked, skipped) counts. Each created login's temporary password goes to PASSWORDS."""
    from .sales_sheet import sm_tabs
    tabs = set(sm_tabs())
    created = linked = skipped = 0
    new_passwords = []
    with LIST.open(encoding='utf-8') as f:
        for row in csv.DictReader(f):
            email, dept, name = (row.get('email') or '').strip().lower(), (row.get('department') or '').strip(), (row.get('name') or '').strip()
            if not email:
                skipped += 1
                continue
            if dept not in ('sales-head', 'sales-manager') or (dept == 'sales-manager' and name not in tabs):
                raise SystemExit('Row for %r: department must be sales-head or sales-manager, and a sales manager\'s name must be their sheet tab.' % name)
            with engine.connect() as db:
                exists = db.scalar(select(credentials.c.user_id).where(credentials.c.email == email))
            if not exists:
                password = secrets.token_urlsafe(12)
                provision(engine, email, password, 'assigned', realm)
                new_passwords.append('%s\t%s\t%s' % (name, email, password))
                created += 1
            link(engine, email, dept, name if dept == 'sales-manager' else '')
            linked += 1
    if new_passwords:
        with PASSWORDS.open('a', encoding='utf-8') as f:
            f.write('\n'.join(new_passwords) + '\n')
        os.chmod(PASSWORDS, 0o600)
    return created, linked, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['template', 'apply'])
    parser.add_argument('--confirm-target', help='Required outside development: exact database host/database (no password)')
    args = parser.parse_args()
    if args.command == 'template':
        print('Wrote %s with %d people: fill in each email, then run: python -m backend.sales_logins apply' % (LIST, template()))
        return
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
    if not LIST.exists():
        parser.error('No %s yet: run the template command first.' % LIST)
    engine = create_engine(settings.database_url, hide_parameters=True)
    try:
        created, linked, skipped = apply(engine, settings.auth_realm if settings.environment != 'development' else '')
    except ValueError as problem:
        raise SystemExit(str(problem)) from None
    finally:
        engine.dispose()
    print('%d logins created, %d linked, %d rows without an email skipped.%s' % (
        created, linked, skipped, (' Temporary passwords: %s (share each privately; change on first sign-in).' % PASSWORDS) if created else ''))


if __name__ == '__main__':
    main()
