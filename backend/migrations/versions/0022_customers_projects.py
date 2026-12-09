"""Customer → Project → Order (9 Dec 2026, owner: "cust ID → project ID 1, 2 → order ID 1, 2").

crm_customers: one per client (matched by their Zoho contact, mobile or email), code like C-0012.
crm_projects:  one per site, which is one Zoho Deal; code like C-0012-P1 (the customer's first project).
Orders keep living in the workspace (one per room or area); each carries customerId, projectId and orderCode
(C-0012-P1-O2). Formats are in sales_sheet.json → ids.
"""
from alembic import op

revision = '0022'
down_revision = '0021'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create sequence crm_customer_seq;
    create table crm_customers (
        code text primary key,
        n int not null unique,
        name text not null,
        mobile text,
        email text,
        zoho_contact_id text unique,
        created_at timestamptz not null default now()
    );
    create index crm_customers_mobile on crm_customers (mobile);
    create index crm_customers_email on crm_customers (lower(email));
    create table crm_projects (
        code text primary key,
        customer text not null references crm_customers (code),
        n int not null,
        deal_id text not null unique,
        name text not null,
        site text,
        created_at timestamptz not null default now(),
        unique (customer, n)
    );
    """)


def downgrade():
    op.execute('drop table crm_projects; drop table crm_customers; drop sequence crm_customer_seq;')
