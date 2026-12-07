"""Local PostgreSQL without Docker (7 Dec 2026): pgserver keeps a database in .local/pgdata and leaves it running.

    .venv/bin/python scripts/local_pg.py        start it (or reuse it) and write DATABASE_URL to .local/pg.env
Used while Docker Desktop (local Supabase) is unavailable; uploads then go to the filesystem storage backend.
"""
from pathlib import Path
import pgserver

ROOT = Path(__file__).resolve().parents[1]
data = ROOT / '.local' / 'pgdata'
data.mkdir(parents=True, exist_ok=True)
server = pgserver.get_server(data, cleanup_mode=None)
uri = server.get_uri()
url = uri.replace('postgresql://', 'postgresql+psycopg://', 1)
(ROOT / '.local' / 'pg.env').write_text('DATABASE_URL=%s\nMIGRATION_DATABASE_URL=%s\nCRM_STORAGE_BACKEND=filesystem\n' % (url, url))
print('Local PostgreSQL ready; DATABASE_URL written to .local/pg.env')
