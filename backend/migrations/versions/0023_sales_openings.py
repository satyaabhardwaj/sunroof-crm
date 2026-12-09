"""The opening bucket (9 Dec 2026, owner: "on 31 December, each sales manager's Confirmed cases closing in January become
January's opening; static: once registered it never changes, whatever happens on the sheet after").

sales_openings: one row per sales manager and month, written once (never updated): the value and number of leads marked
Confirmed whose week of closure falls in that month, as they stood on the last day of the month before. late = captured
after that day (the server was off then), from the leads as they stood at that later moment. deals keeps which leads and
values made it up.
"""
from alembic import op

revision = '0023'
down_revision = '0022'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table sales_openings (
        sm_id text not null,
        month text not null check (month ~ '^\\d{4}-\\d{2}$'),
        value numeric not null,
        leads int not null,
        deals jsonb not null,
        captured_at timestamptz not null default now(),
        late boolean not null default false,
        primary key (sm_id, month)
    );
    """)


def downgrade():
    op.execute('drop table sales_openings;')
