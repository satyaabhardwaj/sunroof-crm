"""Files on a lead (8 Dec 2026): the payment receipt with the closure form's booking money, and the photo or screenshot of
where the client wants the sunroof (Design Discussion). The bytes sit in the CRM's private file storage under `owner`;
this table says which lead, what kind, who added them."""
from alembic import op

revision = '0014'
down_revision = '0013'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table sales_deal_files (
        id uuid primary key default gen_random_uuid(),
        deal_id text not null,
        kind text not null check (kind in ('receipt', 'site')),
        name text not null check (length(name) between 1 and 200),
        owner text not null,
        stored text not null,
        size integer not null check (size > 0),
        content_type text not null,
        uploaded_by text not null,
        uploaded_at timestamptz not null default now()
    );
    create index sales_deal_files_deal on sales_deal_files (deal_id, kind);
    """)


def downgrade():
    op.execute('drop table sales_deal_files;')
