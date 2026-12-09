"""Copy the CRM's data from this Mac's database into the hosted one (owner, 10 Dec 2026: "migrate all the data and
everything"). Reads the local database only; writes the hosted one as its owner (migrations user).

  .venv/bin/python scripts/copy_to_supabase.py --target-env .local/supabase-crm.env --ref <project ref> [--skip-modules Leads,Calls,Tasks]

What moves: every CRM data table (sales marks, targets, openings, history, changes, closures, forms, files list, events,
sheet edits, bin, customers, projects, Grip sheet rows, Zoho outbox and runs, PSM roster/settings, old clients) and the
Zoho copy (zoho_records) module by module. What stays: logins and sessions (the hosted CRM has its own, with its own
realm), the audit log, and the workspace's member list (the hosted one is kept; everything else in the workspace comes
from here). Tables are emptied on the hosted side first, so running it twice gives the same result. Modules skipped (the
free Supabase plan's 500 MB) get a zoho_sync row at today, so the hourly read collects only what changes from now on.
"""
import argparse
import json
import urllib.parse

import psycopg

from backend.zoho_mirror import database_url

AUTH = {'crm_users', 'crm_credentials', 'crm_sessions', 'crm_auth_accounts', 'crm_auth_sessions', 'crm_mfa', 'crm_mfa_codes',
        'crm_mfa_challenges', 'crm_password_resets', 'crm_recovery_emails', 'crm_client_grants', 'crm_audit', 'alembic_version'}
SPECIAL = {'crm_state', 'zoho_records', 'zoho_sync', 'psm_calls'}  # psm_calls is filled by a trigger on zoho_records


def columns(db, table):
    return [r[0] for r in db.execute("""select column_name from information_schema.columns where table_schema = 'public'
        and table_name = %s and is_generated = 'NEVER' and coalesce(generation_expression, '') = '' order by ordinal_position""", (table,))]


def copy(src, dst, table, where='', params=()):
    cols = columns(dst, table)
    names = ', '.join('"%s"' % c for c in cols)
    n = 0
    with src.cursor() as a, dst.cursor() as b:
        with a.copy('COPY (SELECT %s FROM public.%s %s) TO STDOUT' % (names, table, where), params) as out, \
             b.copy('COPY public.%s (%s) FROM STDIN' % (table, names)) as into:
            for chunk in out:
                into.write(chunk)
    n = dst.execute('select count(*) from public.%s %s' % (table, where), params).fetchone()[0]
    return n


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--target-env', required=True)
    p.add_argument('--ref', required=True)
    p.add_argument('--skip-modules', default='')
    p.add_argument('--recent', default='', help='MODULE=YYYY-MM-DD,…: copy only that module\'s records changed since the day')
    a = p.parse_args()
    vals = dict(l.strip().split('=', 1) for l in open(a.target_env) if '=' in l)
    target = 'postgresql://postgres:%s@db.%s.supabase.co:5432/postgres?sslmode=require' % (urllib.parse.quote(vals['SUPABASE_DB_PASSWORD']), a.ref)
    skip = [m for m in a.skip_modules.split(',') if m]
    with psycopg.connect(database_url()) as src, psycopg.connect(target) as dst:
        tables = [r[0] for r in dst.execute("select tablename from pg_tables where schemaname = 'public' order by 1")]
        data = [t for t in tables if t not in AUTH | SPECIAL]
        # 1. the workspace: everything from here, the hosted member list kept
        here = src.execute('select payload from crm_state where id = 1').fetchone()[0]
        there = dst.execute('select payload from crm_state where id = 1').fetchone()
        members = ((there[0] or {}).get('sunroof') or {}).get('members', []) if there else []
        here.setdefault('sunroof', {})['members'] = members
        dst.execute('update crm_state set payload = %s, rev = rev + 1 where id = 1', (json.dumps(here),))
        print('workspace copied (%d orders), hosted members kept (%d)' % (len(here['sunroof'].get('orders', [])), len(members)))
        # 2. the CRM's own tables
        for t in data:
            dst.execute('delete from public.%s' % t)
            print('%-22s %7d rows' % (t, copy(src, dst, t)))
        # 3. the Zoho copy, module by module
        dst.execute('delete from psm_calls')
        dst.execute('delete from zoho_records')
        modules = [r[0] for r in src.execute('select distinct module from zoho_records order by 1') if r[0] not in skip]
        recent = dict(x.split('=') for x in a.recent.split(',') if x)
        for m in modules:
            if m in recent:
                print('zoho %-17s %7d rows (since %s)' % (m, copy(src, dst, 'zoho_records', 'where module = %s and modified_time >= %s', (m, recent[m])), recent[m]))
            else:
                print('zoho %-17s %7d rows' % (m, copy(src, dst, 'zoho_records', 'where module = %s', (m,))))
        dst.execute('delete from zoho_sync')
        cols = columns(dst, 'zoho_sync')
        rows = src.execute('select %s from zoho_sync' % ', '.join(cols)).fetchall()
        for r in rows:
            rec = dict(zip(cols, r))
            if rec['module'] in skip:  # nothing copied: read only what changes from today (set below)
                rec['last_modified'] = None
            # a module copied only from a recent day keeps its newest Modified_Time: the hourly read carries on from there
            dst.execute('insert into zoho_sync (%s) values (%s)' % (', '.join(cols), ', '.join(['%s'] * len(cols))),
                        [json.dumps(v) if isinstance(v, (dict, list)) else v for v in rec.values()])
        for m in skip:
            dst.execute("update zoho_sync set last_modified = now() where module = %s", (m,))
        # 4. sequences after explicit ids
        for (seq, table, col) in dst.execute("""select s.relname, t.relname, a.attname from pg_class s join pg_depend d on d.objid = s.oid
                join pg_class t on t.oid = d.refobjid join pg_attribute a on a.attrelid = t.oid and a.attnum = d.refobjsubid
                join pg_namespace n on n.oid = s.relnamespace where s.relkind = 'S' and n.nspname = 'public'""").fetchall():
            dst.execute("select setval(%s, coalesce((select max(\"%s\") from public.%s), 0) + 1, false)" % ('%s', col, table), ('public.' + seq,))
        dst.commit()
        print('size now:', dst.execute('select pg_size_pretty(pg_database_size(current_database()))').fetchone()[0])


if __name__ == '__main__':
    main()
