"""The Zoho outbox also carries files: a lead's file as an attachment on its Zoho record (zoho_push.queue_file)."""
from alembic import op

revision = '0015'
down_revision = '0014'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    alter table zoho_outbox drop constraint zoho_outbox_action_check;
    alter table zoho_outbox add constraint zoho_outbox_action_check check (action in ('create', 'update', 'attach'));
    """)


def downgrade():
    op.execute("""
    delete from zoho_outbox where action = 'attach';
    alter table zoho_outbox drop constraint zoho_outbox_action_check;
    alter table zoho_outbox add constraint zoho_outbox_action_check check (action in ('create', 'update'));
    """)
