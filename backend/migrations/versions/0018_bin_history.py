"""The bin and the sheet's history (8 Dec 2026, owner: "delete and recover in the whole CRM; view only, not recoverable;
the Google Sheet's history").

crm_bin: whatever was deleted (a lead, a calendar event, a lead's file), kept whole so Restore puts it back; nothing is
removed for good. restored_at is set when it comes back (the line stays, as a record).

sales_history: the Master Sheet as it stood, one row per day (kind 'day', refreshed through the day while the sheet is
open), plus the state saved just before an Admin recovers a day (kind 'before-recover'). sheet = what the sheet showed;
own = the CRM's own sheet data (sales_marks, sales_targets, sheet_edits) that a recover puts back.
"""
from alembic import op

revision = '0018'
down_revision = '0017'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table crm_bin (
        id uuid primary key default gen_random_uuid(),
        kind text not null check (kind in ('lead', 'event', 'file')),
        ref text not null,
        title text not null,
        data jsonb not null,
        deleted_by text not null,
        deleted_at timestamptz not null default now(),
        restored_by text,
        restored_at timestamptz
    );
    create index crm_bin_open on crm_bin (kind, ref) where restored_at is null;
    create table sales_history (
        id bigserial primary key,
        day date not null,
        kind text not null default 'day' check (kind in ('day', 'before-recover')),
        sheet jsonb not null,
        own jsonb not null,
        saved_at timestamptz not null default now(),
        saved_by text
    );
    create unique index sales_history_one_a_day on sales_history (day) where kind = 'day';
    """)


def downgrade():
    op.execute('drop table sales_history; drop table crm_bin;')
