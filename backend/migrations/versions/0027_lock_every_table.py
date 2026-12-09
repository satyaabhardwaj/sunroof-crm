"""Every CRM table locked from Supabase's public API (10 Dec 2026). The tables added since 0006 (sales, Zoho copy, PSM, bin,
customers, Grip sheet…) were created without row-level security, and Supabase grants its `anon` and `authenticated` roles on
new tables in `public`: anyone with the project's public key could have read them through the REST API. This turns RLS on
for every table in `public` (no policy = no rows for those roles; the CRM's own runtime role gets `crm_runtime` from
backend.runtime_role) and revokes the two roles' grants, now and for tables made later. Harmless where those roles do not
exist (this Mac's PostgreSQL); the table owner, which the local backend and the migrations use, is not affected by RLS.
"""
from alembic import op

revision = '0027'
down_revision = '0026'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    do $$
    declare t record;
    begin
      for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relkind in ('r', 'p') loop
        execute format('alter table public.%I enable row level security', t.relname);
      end loop;
      if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on all tables in schema public from anon, authenticated;
        revoke all on all sequences in schema public from anon, authenticated;
        alter default privileges in schema public revoke all on tables from anon, authenticated;
        alter default privileges in schema public revoke all on sequences from anon, authenticated;
      end if;
    end $$;
    """)


def downgrade():
    pass  # never unlock
