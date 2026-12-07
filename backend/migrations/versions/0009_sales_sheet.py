"""Sameer's dashboard (7 Dec 2026): what the CRM keeps next to the Zoho mirror for the Pipeline Grip sheet.

sales_marks    per Zoho deal: the Sales Head's Pipeline disposition (never from Zoho) and any CRM correction of the
               week of closure or value.
sales_targets  monthly target per sales manager (Zoho user id), month = YYYY-MM.
sheet_edits    the sheet's own cells changed in the CRM (a value or a formula), by tab and cell.
"""
from alembic import op

revision = '0009'
down_revision = '0008'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table sales_marks (
        deal_id text primary key,
        pipeline_disposition text,
        closure_week text,
        value numeric,
        updated_by text,
        updated_at timestamptz not null default now()
    );
    create table sales_targets (
        sm_id text not null,
        month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
        amount numeric not null check (amount >= 0),
        updated_by text,
        updated_at timestamptz not null default now(),
        primary key (sm_id, month)
    );
    create table sheet_edits (
        tab text not null,
        ref text not null check (ref ~ '^[A-Z]{1,3}[0-9]{1,5}$'),
        value text not null,
        updated_by text,
        updated_at timestamptz not null default now(),
        primary key (tab, ref)
    );
    """)


def downgrade():
    op.execute('drop table sheet_edits; drop table sales_targets; drop table sales_marks;')
