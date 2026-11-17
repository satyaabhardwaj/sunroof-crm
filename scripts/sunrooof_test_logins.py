"""Test logins for the live Sunrooof site, one per department, all with the same password (owner, 17 Nov 2026).

  .venv/bin/python scripts/sunrooof_test_logins.py                      look only: which test logins exist
  .venv/bin/python scripts/sunrooof_test_logins.py --create --confirm-hosted
  .venv/bin/python scripts/sunrooof_test_logins.py --disable --confirm-hosted   switch them all off again

The password is made once and kept in .local/test-logins.txt (git-ignored, this Mac only), with the list of emails.
Each login is linked to its department and, for designers and visit people, to a real staff record brought in from
Zoho (scripts/sunrooof_zoho_import.py), so it sees that person's orders. Emails end in .test, which can never
receive mail. Run the Zoho import first.
"""
import argparse
import secrets
import string
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from sqlalchemy import create_engine, select, update  # noqa: E402
from backend.models import credentials, state, users  # noqa: E402
from backend.provision_user import provision  # noqa: E402
from backend.sunroof_member import link  # noqa: E402
from scripts.sunrooof_sample_orders import database_url, env_value  # noqa: E402

SECRET = ROOT / '.local/test-logins.txt'
# email, department, how to find the staff record (designers/workers by name), what it is for
LOGINS = (
    ('designer@sunrooof.test', 'design', ('designers', 'Amisha Sunrooof'), 'Designer (Amisha Sunrooof)'),
    ('designhead@sunrooof.test', 'design-head', None, 'Design Head'),
    ('measurement@sunrooof.test', 'measurement', ('workers', 'Rahul'), 'Measurement (Rahul)'),
    ('executive@sunrooof.test', 'measurement', ('workers', 'Sohail'), 'Measurement executive (Sohail)'),
    ('installation@sunrooof.test', 'measurement', ('workers', 'Anand'), 'Installation manager (Anand)'),
    ('accounts@sunrooof.test', 'accounts', None, 'Accounts'),
    ('factory@sunrooof.test', 'factory', None, 'Factory'),
)


def password():
    if SECRET.is_file():
        for line in SECRET.read_text(encoding='utf-8').splitlines():
            if line.startswith('Password: '): return line.split(': ', 1)[1].strip()
    word = ''.join(secrets.choice(string.ascii_letters + string.digits) for _ in range(10))
    SECRET.write_text('Sunrooof live-site test logins (same password for all; .test emails get no mail)\n'
                      f'Password: {word}\n\n' + '\n'.join(f'{label:34} {email}' for email, _, _, label in LOGINS) + '\n', encoding='utf-8')
    SECRET.chmod(0o600)
    return word


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--create', action='store_true')
    parser.add_argument('--disable', action='store_true')
    parser.add_argument('--confirm-hosted', action='store_true')
    args = parser.parse_args()
    if (args.create or args.disable) and not args.confirm_hosted:
        raise SystemExit('Refused: changing logins on the live site needs --confirm-hosted as well.')
    # Transaction pooler (port 6543) cannot keep prepared statements between calls.
    engine = create_engine(database_url('hosted'), hide_parameters=True, connect_args={'prepare_threshold': None})
    realm = env_value(ROOT / '.local/hosted.env', 'CRM_AUTH_REALM')
    try:
        with engine.connect() as db:
            existing = dict(db.execute(select(credentials.c.email, credentials.c.user_id)
                                       .where(credentials.c.email.in_([e for e, *_ in LOGINS]))).all())
            data = (db.scalar(select(state.c.payload).where(state.c.id == 1)) or {}).get('sunroof', {})
        for email, *_ , label in LOGINS: print(f"{label:34} {email:30} {'exists' if email in existing else 'not made yet'}")
        if args.disable:
            with engine.begin() as db:
                n = db.execute(update(users).where(users.c.id.in_(list(existing.values()))).values(active=0)).rowcount
            print(f'Switched off {n} test logins.'); return
        if not args.create: print('Looked only; nothing changed.'); return
        word = password()
        for email, department, staff, label in LOGINS:
            staff_id = ''
            if staff:
                roster, name = staff
                staff_id = next((p['id'] for p in data.get(roster, []) if p['name'] == name), '')
                if not staff_id: raise SystemExit(f'No staff record named {name}. Run scripts/sunrooof_zoho_import.py first.')
            if email not in existing:
                provision(engine, email, word, 'assigned', realm)
            else:
                with engine.begin() as db: db.execute(update(users).where(users.c.id == existing[email]).values(active=1))
            link(engine, email, department, staff_id)
            print(f'Ready: {label}')
        print(f'Password and emails are in {SECRET.relative_to(ROOT)}.')
    finally:
        engine.dispose()


if __name__ == '__main__':
    main()
