"""Indexes for the JSON lookups the sales pages make on every open (8 Dec 2026).

Without them each Master Sheet load, incentive page and lead journey read every Deals / Calls / Tasks / Payment
Milestones / Orders V2 record in full. Partial expression indexes, matching the exact expressions in
sales_sheet.py, sales_incentive.py and zoho_journey.py.
"""
from alembic import op

revision = '0012'
down_revision = '0011'
branch_labels = None
depends_on = None

INDEXES = {
    'zoho_deals_owner': "((data->'Owner'->>'id')) where module = 'Deals'",
    'zoho_activity_what': "(module, (data->'What_Id'->>'id')) where module in ('Calls', 'Tasks')",
    'zoho_milestones_deal': "((data->'Opportunity_Name'->>'id')) where module = 'Payment_Milestones'",
    'zoho_orders_deal': "((data->'Opportunity'->>'id'), modified_time desc) where module = 'Orders_V2'",
}


def upgrade():
    for name, spec in INDEXES.items():
        on, where = spec.split(' where ')
        op.execute(f'create index if not exists {name} on zoho_records {on} where {where};')
    op.execute('analyze zoho_records;')


def downgrade():
    for name in INDEXES:
        op.execute(f'drop index if exists {name};')
