"""Sales stage forms and calendar (8 Dec 2026).

sales_deal_forms: what a sales manager filled on a lead's own stage forms, one row per deal and form: 'quote' (the Raw
Quote: rooms, consoles, totals, the qualification answers) and 'plan' (Payment Awaited: payment plan, management discount,
accessories). Kept in the CRM; the quote's Zoho fields are also queued for Zoho, the management discount never is.

sales_events: a sales manager's own calendar entries (meetings, site visits, calls), added on their page's calendar.
"""
from alembic import op

revision = '0013'
down_revision = '0012'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table sales_deal_forms (
        deal_id text not null,
        form text not null check (form in ('quote', 'plan')),
        data jsonb not null,
        updated_by text not null,
        updated_at timestamptz not null default now(),
        primary key (deal_id, form)
    );
    create table sales_events (
        id uuid primary key default gen_random_uuid(),
        sm text not null,
        deal_id text,
        title text not null check (length(title) between 1 and 200),
        starts_at timestamptz not null,
        minutes integer not null default 30 check (minutes between 5 and 1440),
        note text,
        created_by text not null,
        created_at timestamptz not null default now()
    );
    create index sales_events_sm_starts on sales_events (sm, starts_at);
    """)


def downgrade():
    op.execute('drop table sales_events; drop table sales_deal_forms;')
