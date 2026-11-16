"""Create the empty Sunrooof workspace in a new database (once, after the migrations).

Without it the CRM answers "Configure an isolated Sunroof database first". It never overwrites: if a workspace
already exists it says so and changes nothing. Same safety rules as backend.provision_user (a hosted database needs
exported configuration and --confirm-target HOST/DATABASE).

  python -m backend.sunroof_init --confirm-target "HOST/DATABASE"
"""
import argparse
import os
from sqlalchemy import create_engine, select, update
from sqlalchemy.engine import make_url
from .config import Settings
from .local import load
from .models import state
from .repository import import_snapshot

EMPTY = {'orders': [], 'designers': [], 'workers': [], 'members': [], 'notifications': []}


def init(engine):
    """Returns True when it created the workspace, False when one was already there."""
    with engine.begin() as db:
        row = db.execute(select(state.c.payload).where(state.c.id == 1)).first()
        if row is None:
            import_snapshot(db, {'rev': 0, 'clients': []})
            payload = {'sunroof': dict(EMPTY)}
            db.execute(update(state).where(state.c.id == 1).values(payload=payload))
            return True
        payload = row[0] or {}
        if 'sunroof' in payload: return False
        payload['sunroof'] = dict(EMPTY)
        db.execute(update(state).where(state.c.id == 1).values(payload=payload, rev=state.c.rev + 1))
        return True


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--confirm-target', help='Required outside development: exact database host/database (no password)')
    args = parser.parse_args()
    explicit_hosted = os.environ.get('CRM_ENV') in ('production', 'preview')
    if not explicit_hosted and not os.environ.get('VERCEL'):
        load()
    url = os.environ.get('MIGRATION_DATABASE_URL') or Settings.load().database_url
    if explicit_hosted:
        target = make_url(url)
        if args.confirm_target != f'{target.host}/{target.database}':
            parser.error('Confirm the independently verified target with --confirm-target HOST/DATABASE.')
    engine = create_engine(url, hide_parameters=True)
    try:
        print('Sunrooof workspace created.' if init(engine) else 'A Sunrooof workspace already exists. Nothing changed.')
    finally:
        engine.dispose()


if __name__ == '__main__':
    main()
