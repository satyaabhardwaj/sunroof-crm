"""The Zoho Orders V2 id of a closure, once a live batch has created the order there (7 Dec 2026)."""
from alembic import op

revision = '0011'
down_revision = '0010'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('alter table sales_closures add column zoho_order_id text, add column linked_at timestamptz;')


def downgrade():
    op.execute('alter table sales_closures drop column zoho_order_id, drop column linked_at;')
