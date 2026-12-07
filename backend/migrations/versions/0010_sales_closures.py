"""Order closure forms filled on Sameer's sheet (7 Dec 2026): one per Zoho deal, kept in the CRM and queued for Zoho."""
from alembic import op

revision = '0010'
down_revision = '0009'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table sales_closures (
        deal_id text primary key,
        fields jsonb not null,
        closed_by text not null,
        closed_at timestamptz not null default now()
    );
    """)


def downgrade():
    op.execute('drop table sales_closures;')
