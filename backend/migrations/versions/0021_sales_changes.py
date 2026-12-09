"""Recent changes on the sales pages (9 Dec 2026, owner: "see the recent changes, not change them, like Google Sheets").

sales_changes: one row per change, as it was made: when, who (a user id, or 'zoho-pull' for a change made in Zoho), the
lead it was on (if any), what changed and its value before and after. Only ever added to; the screen reads it.
"""
from alembic import op

revision = '0021'
down_revision = '0020'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table sales_changes (
        id bigserial primary key,
        at timestamptz not null default now(),
        by text not null,
        deal_id text,
        what text not null,
        before text,
        after text
    );
    create index sales_changes_at on sales_changes (at desc);
    create index sales_changes_deal on sales_changes (deal_id, at desc);
    """)


def downgrade():
    op.execute('drop table sales_changes;')
