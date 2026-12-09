"""Zoho's field list kept per module for a day (10 Dec 2026, owner: fewer Zoho API calls): zoho_sync.fields, fields_at.
backend/zoho_mirror.py, backend/zoho_pull_plan.json."""
from alembic import op

revision = '0026'
down_revision = '0025'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('alter table zoho_sync add column if not exists fields jsonb, add column if not exists fields_at timestamptz')


def downgrade():
    op.execute('alter table zoho_sync drop column if exists fields, drop column if exists fields_at')
