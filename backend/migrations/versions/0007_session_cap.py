"""Session start time, so activity cannot renew a session past SESSION_MAX_SECONDS (security review, 16 Nov 2026)."""
from alembic import op
import sqlalchemy as sa
revision='0007'
down_revision='0006'
branch_labels=None
depends_on=None


def upgrade():
    # Nullable: existing sessions get their start time on their next activity call.
    op.add_column('crm_sessions', sa.Column('created', sa.BigInteger, nullable=True))


def downgrade():
    op.drop_column('crm_sessions', 'created')
