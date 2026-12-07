"""Zoho as a database (7 Dec 2026): a mirror of Zoho CRM records, searchable, plus the outbox of changes to push back.

zoho_records  one row per Zoho record (module + id), the whole record as JSONB, a full-text search column.
zoho_sync     per module: the newest Modified_Time pulled, so each pull asks Zoho only for what changed.
zoho_outbox   what the CRM wants to send to Zoho (order closure, stage changes). Sent in batches every few hours;
              while ZOHO_PUSH is not "live" a batch is only recorded as "dry_run" and nothing reaches Zoho.
"""
from alembic import op

revision = '0008'
down_revision = '0007'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table zoho_records (
        module text not null,
        id text not null,
        modified_time timestamptz,
        created_time timestamptz,
        owner_name text,
        title text,
        data jsonb not null,
        pulled_at timestamptz not null default now(),
        search tsvector generated always as (
            setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
            setweight(to_tsvector('simple', coalesce(owner_name, '') || ' ' || module), 'B') ||
            setweight(jsonb_to_tsvector('simple', data, '["string", "numeric"]'), 'C')
        ) stored,
        primary key (module, id)
    );
    create index zoho_records_search on zoho_records using gin (search);
    create index zoho_records_modified on zoho_records (module, modified_time desc);
    create index zoho_records_title_trgm on zoho_records (lower(title));

    create table zoho_sync (
        module text primary key,
        last_modified timestamptz,
        last_run timestamptz,
        last_count integer not null default 0,
        last_error text
    );

    create table zoho_outbox (
        id bigserial primary key,
        module text not null,
        zoho_id text,
        crm_ref text not null,
        action text not null check (action in ('create', 'update')),
        payload jsonb not null,
        reason text not null,
        queued_at timestamptz not null default now(),
        batch_at timestamptz,
        status text not null default 'queued' check (status in ('queued', 'dry_run', 'sent', 'failed')),
        response jsonb
    );
    create index zoho_outbox_status on zoho_outbox (status, queued_at);
    """)


def downgrade():
    op.execute("drop table zoho_outbox; drop table zoho_sync; drop table zoho_records;")
