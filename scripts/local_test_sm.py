"""This Mac only: a test login for a sales manager's own page (8 Dec 2026).

Creates sm-test@project-crm-final.local (role 'assigned'), links it as department 'sales-manager' to one sheet tab
(default Ankul Sama) and writes the password to .local/test-logins.txt (git-ignored). Prints no password.
Run again to re-link to another tab:  .venv/bin/python scripts/local_test_sm.py "Agha Faize"
"""
import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from sqlalchemy import create_engine, select  # noqa: E402
from backend.models import credentials  # noqa: E402
from backend.provision_user import provision  # noqa: E402
from backend.sunroof_member import link  # noqa: E402
from backend.zoho_mirror import database_url  # noqa: E402

EMAIL = 'sm-test@project-crm-final.local'
tab = sys.argv[1] if len(sys.argv) > 1 else 'Ankul Sama'
engine = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))
with engine.connect() as db:
    exists = db.scalar(select(credentials.c.user_id).where(credentials.c.email == EMAIL))
if not exists:
    word = 'Sm-' + secrets.token_hex(3) + '-' + secrets.token_hex(3)
    provision(engine, EMAIL, word, 'assigned')
    with open(ROOT / '.local' / 'test-logins.txt', 'a') as f:
        f.write(f'\nTest sales manager (local only, linked to a sheet tab)\nemail: {EMAIL}\npassword: {word}\n')
    print('created', EMAIL, '(password in .local/test-logins.txt)')
link(engine, EMAIL, 'sales-manager', tab)
print('linked to', tab)
