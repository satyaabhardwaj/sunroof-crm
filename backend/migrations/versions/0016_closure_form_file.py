"""A lead's files also hold the order closure form uploaded in the CRM (Zoho's closure asks for it), beside the payment
receipt and the photo of where the sunroof goes."""
from alembic import op

revision = '0016'
down_revision = '0015'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    alter table sales_deal_files drop constraint sales_deal_files_kind_check;
    alter table sales_deal_files add constraint sales_deal_files_kind_check check (kind in ('receipt', 'site', 'closure'));
    """)


def downgrade():
    op.execute("""
    delete from sales_deal_files where kind = 'closure';
    alter table sales_deal_files drop constraint sales_deal_files_kind_check;
    alter table sales_deal_files add constraint sales_deal_files_kind_check check (kind in ('receipt', 'site'));
    """)
