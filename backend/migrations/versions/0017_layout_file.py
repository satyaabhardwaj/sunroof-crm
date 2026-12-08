"""A lead's files also hold the site layout from the Lead Qualification Form: any document, when there is no link."""
from alembic import op

revision = '0017'
down_revision = '0016'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    alter table sales_deal_files drop constraint sales_deal_files_kind_check;
    alter table sales_deal_files add constraint sales_deal_files_kind_check check (kind in ('receipt', 'site', 'closure', 'layout'));
    """)


def downgrade():
    op.execute("""
    delete from sales_deal_files where kind = 'layout';
    alter table sales_deal_files drop constraint sales_deal_files_kind_check;
    alter table sales_deal_files add constraint sales_deal_files_kind_check check (kind in ('receipt', 'site', 'closure'));
    """)
