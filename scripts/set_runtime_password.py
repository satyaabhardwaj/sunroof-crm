"""Set the crm_app database password in one go (operator, on this Mac).

You type the new password once (and again to confirm). The script:
  1. sets it on the crm_app role (only a SCRAM verifier reaches the server) and re-applies its permissions;
  2. writes it into DATABASE_URL in .local/hosted.env (nothing is printed);
  3. waits for the Supabase pooler and checks the app can connect.

  .venv/bin/python scripts/set_runtime_password.py
"""
import getpass
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from backend.runtime_role import apply, scram_verifier, verify  # noqa: E402

ENV = ROOT / '.local' / 'hosted.env'


def read_env():
    values = {}
    for line in ENV.read_text().splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            k, v = line.split('=', 1)
            values[k.strip()] = v.strip()
    return values


def main():
    if not ENV.is_file(): raise SystemExit('Missing .local/hosted.env (copy deploy/hosted.env.example first).')
    env = read_env()
    owner, runtime = env.get('MIGRATION_DATABASE_URL', ''), env.get('DATABASE_URL', '')
    if not owner.startswith('postgresql+psycopg://'): raise SystemExit('MIGRATION_DATABASE_URL must start with postgresql+psycopg://')
    if not runtime.startswith('postgresql+psycopg://'): raise SystemExit('DATABASE_URL must be filled in first (the Transaction pooler string, user crm_app.<project-ref>).')
    url = make_url(runtime)
    if not (url.username or '').startswith('crm_app.'): raise SystemExit('DATABASE_URL must use the user crm_app.<project-ref>.')

    password = getpass.getpass('New crm_app password (24+ letters and numbers, hidden): ')
    if len(password) < 24 or not re.fullmatch(r'[A-Za-z0-9]+', password): raise SystemExit('Use at least 24 letters and numbers, no symbols. Nothing changed.')
    if password != getpass.getpass('Type it again: '): raise SystemExit('The two did not match. Nothing changed.')

    engine = create_engine(owner, hide_parameters=True)
    try:
        with engine.begin() as db:
            db.exec_driver_sql(f"ALTER ROLE \"crm_app\" PASSWORD '{scram_verifier(password)}'")
            apply(db, 'crm_app')
            failed = [name for name, ok in verify(db, 'crm_app').items() if not ok]
    finally:
        engine.dispose()
    if failed: raise SystemExit('Permission check failed: ' + ', '.join(failed))
    print('1/3 Password set on crm_app; permissions checked.')

    new_url = url.set(password=password).render_as_string(hide_password=False)
    lines = [('DATABASE_URL=' + new_url) if l.startswith('DATABASE_URL=') else l for l in ENV.read_text().splitlines()]
    ENV.write_text('\n'.join(lines) + '\n'); ENV.chmod(0o600)
    print('2/3 DATABASE_URL updated in .local/hosted.env.')

    for attempt in range(1, 7):
        time.sleep(10)
        try:
            e = create_engine(new_url, connect_args={'prepare_threshold': None, 'connect_timeout': 10}, hide_parameters=True)
            with e.connect() as c: ok = c.execute(text('select count(*) from crm_state')).scalar() == 1
            e.dispose()
            print('3/3 crm_app can connect:', ok); return
        except Exception as problem:
            print(f'   waiting for the pooler ({attempt}/6): {type(problem).__name__}')
    raise SystemExit('3/3 Could not connect yet. Wait a minute and run the check again.')


if __name__ == '__main__':
    main()
