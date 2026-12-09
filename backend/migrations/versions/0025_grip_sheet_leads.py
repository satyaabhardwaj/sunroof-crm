"""Rows of the pipeline sheet that no Zoho deal matches become CRM-only leads (9 Dec 2026, owner: "leave zoho out first,
migrate all of the latest grip sheet data into our CRM"): grip_sheet_rows.matched may also be 'sheet', and 'loose'
(found in that sales manager's deals by name, contact or account; "match everything with Zoho"). backend/grip_sync.py.
The leads themselves are Deals in zoho_records with a crm-g id and Source_CRM 'Grip sheet'; nothing new is needed for them.
"""
from alembic import op

revision = '0025'
down_revision = '0024'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    alter table grip_sheet_rows drop constraint grip_sheet_rows_matched_check;
    alter table grip_sheet_rows add constraint grip_sheet_rows_matched_check check (matched in ('number', 'name', 'only-one', 'loose', 'sheet'));
    create index if not exists zoho_records_grip_tab on zoho_records ((data->>'Grip_Tab')) where module = 'Deals' and data ? 'Grip_Tab';
    """)


def downgrade():
    op.execute("""
    drop index if exists zoho_records_grip_tab;
    update grip_sheet_rows set matched = null, deal_id = null where matched in ('sheet', 'loose');
    alter table grip_sheet_rows drop constraint grip_sheet_rows_matched_check;
    alter table grip_sheet_rows add constraint grip_sheet_rows_matched_check check (matched in ('number', 'name', 'only-one'));
    """)
