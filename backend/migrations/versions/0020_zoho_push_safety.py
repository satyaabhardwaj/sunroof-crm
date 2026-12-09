"""Zoho writeback made safe to retry and to run twice at once (9 Dec 2026).

zoho_outbox gains:
  claim_id, claimed_at   which run took the row and when (a run commits the claim before it calls Zoho, so the immediate
                         writeback and the scheduled batch never send the same row twice);
  attempts, next_try_at  how often it was tried, and when a failed row is tried again (null = needs a person);
  statuses 'sending' (claimed, Zoho not answered yet), 'unknown' (a create whose answer was lost: Zoho may have it, so it
  is matched against the mirror before anything is sent again) and 'superseded' (a failed update whose fields a newer
  change already carries).
zoho_push_runs: one row per scheduled slot; inserting it is how a run takes the slot (two servers, one batch).
"""
from alembic import op

revision = '0020'
down_revision = '0019'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    alter table zoho_outbox drop constraint if exists zoho_outbox_status_check;
    alter table zoho_outbox add constraint zoho_outbox_status_check
        check (status in ('queued', 'sending', 'dry_run', 'sent', 'failed', 'unknown', 'superseded'));
    alter table zoho_outbox add column if not exists claim_id text;
    alter table zoho_outbox add column if not exists claimed_at timestamptz;
    alter table zoho_outbox add column if not exists attempts int not null default 0;
    alter table zoho_outbox add column if not exists next_try_at timestamptz;
    create index if not exists zoho_outbox_ref on zoho_outbox (crm_ref, status);
    create index if not exists zoho_outbox_record on zoho_outbox (module, zoho_id, id);
    create table if not exists zoho_push_runs (
        slot timestamptz primary key,
        ran_at timestamptz not null default now(),
        result jsonb
    );
    """)


def downgrade():
    op.execute("""
    drop table if exists zoho_push_runs;
    drop index if exists zoho_outbox_record;
    drop index if exists zoho_outbox_ref;
    update zoho_outbox set status = 'failed' where status in ('sending', 'unknown');
    update zoho_outbox set status = 'dry_run' where status = 'superseded';
    alter table zoho_outbox drop column if exists next_try_at, drop column if exists attempts,
        drop column if exists claimed_at, drop column if exists claim_id;
    alter table zoho_outbox drop constraint if exists zoho_outbox_status_check;
    alter table zoho_outbox add constraint zoho_outbox_status_check check (status in ('queued', 'dry_run', 'sent', 'failed'));
    """)
