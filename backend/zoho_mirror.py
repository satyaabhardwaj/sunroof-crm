"""Zoho as a database: pull Zoho CRM records into PostgreSQL (zoho_records), read only on the Zoho side.

    python -m backend.zoho_mirror pull --since 2026-09-07            every module, records changed since that day
    python -m backend.zoho_mirror pull --modules Deals,Orders_V2      only these (since the last pull)
    python -m backend.zoho_mirror status                              what is in the mirror

Each pull asks Zoho only for what changed (If-Modified-Since = the newest Modified_Time already pulled), lists the
ids first (200 a page), then fetches whole records 100 at a time with their fields in groups of 50 (Zoho's limits).
Nothing here writes to Zoho; the push lives in backend/zoho_push.py.
"""
import argparse
import json
import os
import sys
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from measurement.backend.connection import Connection, configuration, endpoint
from measurement.backend.mapping import ZohoError

ROOT = Path(__file__).resolve().parents[1]
ENV = Path(os.environ.get('SUNROOOF_ZOHO_ENV') or ROOT / '.local' / 'zoho.env')
# The modules that make up Sunrooof's Zoho. The old Orders module (CustomModule2) is left out on purpose:
# the brief says Orders V2 is the live source and the old one holds duplicates.
MODULES = ['Deals', 'Orders_V2', 'Payment_Milestones', 'Leads', 'Contacts', 'Accounts', 'Quotes', 'Quotations', 'Products',
           'Sub_Orders', 'Qualification_Rooms', 'Slot_Modules', 'Sunroof_Attendance', 'Tasks', 'Calls']
TITLE_FIELDS = ['Deal_Name', 'Name', 'Full_Name', 'Account_Name', 'Subject', 'Product_Name', 'Last_Name']
SKIP_TYPES = {'subform', 'fileupload', 'imageupload', 'profileimage', 'RRULE', 'ALARM', 'multi_module_lookup', 'formula_currency'}
_connection = Connection(lambda: configuration(ENV))


def database_url():
    url = os.environ.get('DATABASE_URL') or ''
    if not url:
        for name in ('pg.env', 'supabase.env'):  # local PostgreSQL without Docker first, then local Supabase
            env = ROOT / '.local' / name
            if env.is_file() and not url:
                for line in env.read_text().splitlines():
                    if line.startswith('DATABASE_URL='):
                        url = line.split('=', 1)[1].strip().strip('"')
    if not url:
        raise SystemExit('Set DATABASE_URL (or run scripts/configure_supabase_local.py).')
    return url.replace('postgresql+psycopg://', 'postgresql://')


class Zoho:
    """A thin read-only client: GET only, one token reused for its hour, a retry after a 401."""

    def __init__(self, connection=None):
        self.c = connection or _connection
        self.config = self.c.config()
        self.base = endpoint(self.config.get('ZOHO_API_DOMAIN', 'https://www.zohoapis.in'), 'api') + '/crm/v8/'
        self.calls = 0

    def get(self, path, params=None, headers=None):
        url = self.base + path + ('?' + urllib.parse.urlencode(params) if params else '')
        for attempt in range(3):
            h = {'Authorization': 'Zoho-oauthtoken ' + self.c.access_token(self.config)}
            h.update(headers or {})
            status, payload = self.c.transport(url, headers=h)
            self.calls += 1
            if status == 401 and attempt == 0:
                self.c.expires = 0
                continue
            if status == 429:
                time.sleep(5 * (attempt + 1))
                continue
            return status, payload
        return status, payload

    def download(self, path, params=None, limit=40 * 1024 * 1024):
        """A file's bytes (GET only): (content type, bytes). Zoho's files and attachments, read only."""
        import urllib.request
        import urllib.error
        url = self.base + path + ('?' + urllib.parse.urlencode(params) if params else '')
        for attempt in range(2):
            req = urllib.request.Request(url, headers={'Authorization': 'Zoho-oauthtoken ' + self.c.access_token(self.config)})
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    self.calls += 1
                    body = r.read(limit + 1)
                    if len(body) > limit:
                        raise ZohoError('That file is larger than 40 MB; open it in Zoho.')
                    return r.headers.get('Content-Type') or 'application/octet-stream', body
            except urllib.error.HTTPError as error:
                self.calls += 1
                if error.code == 401 and attempt == 0:
                    self.c.expires = 0
                    continue
                raise ZohoError('Zoho would not send the file (' + str(error.code) + ').') from None
            except (urllib.error.URLError, TimeoutError, OSError):
                raise ZohoError('Cannot reach Zoho. Check the network and retry.') from None
        raise ZohoError('Zoho would not send the file.')

    def fields(self, module):
        status, payload = self.get('settings/fields', {'module': module})
        if status != 200:
            raise ZohoError('Zoho would not list the fields of ' + module + ' (' + str(status) + ').')
        return [f['api_name'] for f in payload.get('fields', []) if f.get('data_type') not in SKIP_TYPES and f.get('api_name')]

    def changed_ids(self, module, since):
        """Ids and Modified_Time of every record changed since `since`, oldest first."""
        out, page, token = [], 1, None
        headers = {'If-Modified-Since': since} if since else {}
        while True:
            params = {'fields': 'id,Modified_Time', 'per_page': 200, 'sort_by': 'Modified_Time', 'sort_order': 'asc'}
            if token:
                params['page_token'] = token
            else:
                params['page'] = page
            status, payload = self.get(module, params, headers)
            if status in (204, 304):
                break
            if status != 200:
                raise ZohoError('Zoho would not list ' + module + ' (' + str(status) + ').')
            out += payload.get('data', [])
            info = payload.get('info') or {}
            if not info.get('more_records'):
                break
            token = info.get('next_page_token')
            page += 1
            if not token and page > 10:
                break  # Zoho serves 2000 records by page number; past that it hands out a page token
        return out

    def records(self, module, ids, field_names):
        """Whole records for up to 100 ids, fields fetched in groups of 50 and merged."""
        merged = {}
        for i in range(0, len(field_names), 49):
            chunk = ['id'] + [f for f in field_names[i:i + 49] if f != 'id']
            status, payload = self.get(module, {'ids': ','.join(ids), 'fields': ','.join(chunk)})
            if status == 204:
                continue
            if status != 200:
                raise ZohoError('Zoho would not return ' + module + ' records (' + str(status) + ').')
            for r in payload.get('data', []):
                merged.setdefault(str(r['id']), {}).update(r)
        return list(merged.values())


def ts(value):
    try:
        return datetime.fromisoformat(value) if value else None
    except ValueError:
        return None


def title_of(r):
    for k in TITLE_FIELDS:
        v = r.get(k)
        if isinstance(v, dict):
            v = v.get('name')
        if v:
            return str(v)
    name = ' '.join(x for x in (r.get('First_Name'), r.get('Last_Name')) if x)
    return name or str(r.get('id'))


# The CRM's stage writes keep the stage Zoho last reported in _zoho_stage (until the next pull), so a pull can tell a
# change made in Zoho from a CRM change Zoho has not received yet.
KEEP_ZOHO_STAGE = "(case when data ? '_zoho_stage' then '{}'::jsonb else jsonb_build_object('_zoho_stage', data->'Stage') end)"


def upsert(db, module, rows, merge=False):
    """merge: a read of only some fields (zoho_pull_plan.json) adds to the record the mirror holds, never empties the rest."""
    ids = [str(r['id']) for r in rows]
    before = dict(db.execute("select id, coalesce(data->>'_zoho_stage', data->>'Stage') from zoho_records where module = 'Deals' and id = any(%s)",
                             (ids,)).fetchall()) if module == 'Deals' and rows else {}
    with db.cursor() as cur:
        cur.executemany(
            """insert into zoho_records (module, id, modified_time, created_time, owner_name, title, data, pulled_at)
               values (%s, %s, %s, %s, %s, %s, %s, now())
               on conflict (module, id) do update set modified_time = excluded.modified_time, owner_name = excluded.owner_name,
                 title = excluded.title, data = """ + ('zoho_records.data || excluded.data' if merge else 'excluded.data') + """, pulled_at = now()""",
            [(module, str(r['id']), ts(r.get('Modified_Time')), ts(r.get('Created_Time')),
              (r.get('Owner') or {}).get('name') if isinstance(r.get('Owner'), dict) else None, title_of(r), Jsonb(r)) for r in rows])
        if module == 'Deals' and rows:
            # A stage set in the CRM (sheet disposition, Closed) that Zoho has not received yet (queued, or dry run) stays:
            # a pull must not quietly undo it. Zoho wins only when its record changed after the CRM's change.
            cur.execute(
                """update zoho_records r set data = jsonb_set(r.data, '{Stage}', o.stage) || jsonb_build_object('_zoho_stage', r.data->'Stage')
                   from (select distinct on (zoho_id) zoho_id, payload->'Stage' as stage, queued_at from zoho_outbox
                         where module = 'Deals' and action = 'update' and status in ('queued', 'dry_run') and payload ? 'Stage'
                         order by zoho_id, queued_at desc) o
                   where r.module = 'Deals' and r.id = o.zoho_id and r.id = any(%s)
                     and (r.modified_time is null or r.modified_time < o.queued_at)""",
                (ids,))
    if before:
        # A deal whose stage changed in Zoho: its Pipeline disposition follows (owner's flow, 9 Dec 2026). Only deals the
        # mirror already had; nothing is queued for Zoho, so nothing echoes back.
        moved = {i: s for i, s in ((str(r['id']), r.get('Stage')) for r in rows) if i in before and s and s != before[i]}  # what Zoho itself says
        if moved:
            from .sales_sheet import disposition_of_zoho
            from .sales_sheet import page_stage
            marks = [(i, disposition_of_zoho(s)) for i, s in moved.items()]
            old = dict(db.execute('select deal_id, pipeline_disposition from sales_marks where deal_id = any(%s)', (list(moved),)).fetchall())
            with db.cursor() as cur:  # kept in the recent changes as made by Zoho
                cur.executemany("insert into sales_changes (by, deal_id, what, before, after) values ('zoho-pull', %s, %s, %s, %s)",
                                [(i, 'Zoho disposition', page_stage(before[i]) if before[i] else None, page_stage(s)) for i, s in moved.items()]
                                + [(i, 'Pipeline disposition', old.get(i), d) for i, d in marks if d and d != old.get(i)])
                cur.executemany("""insert into sales_marks (deal_id, pipeline_disposition, updated_by) values (%s, %s, 'zoho-pull')
                                   on conflict (deal_id) do update set pipeline_disposition = excluded.pipeline_disposition,
                                   updated_by = excluded.updated_by, updated_at = now()""", [m for m in marks if m[1]])


def fresh(db, module, ids):
    """Drop the ids the mirror already holds at that Modified_Time. Zoho's If-Modified-Since includes the newest record of the
    last pull, so without this every quiet 5-minute pull fetched it again: about 21 Zoho calls a run for nothing (10 Dec 2026)."""
    if not ids:
        return ids
    have = {r[0]: r[1] for r in db.execute("""select id, modified_time from zoho_records where module = %s and id = any(%s)""",
                                           (module, [str(x['id']) for x in ids]))}
    return [x for x in ids if str(x['id']) not in have or have[str(x['id'])] is None or ts(x.get('Modified_Time')) != have[str(x['id'])]]


PLAN = json.loads((ROOT / 'backend' / 'zoho_pull_plan.json').read_text())
IST = timezone(timedelta(hours=5, minutes=30))


def due(module, last_run, now=None):
    """Whether a scheduled read of this module is due (zoho_pull_plan.json: every N minutes in working hours, M outside)."""
    every = PLAN['every'].get(module)
    if not every or last_run is None:
        return True
    now = now or datetime.now(timezone.utc)
    t = now.astimezone(IST).strftime('%H:%M')
    start, end = PLAN['workingHours']
    minutes = every[0] if start <= t < end else every[1]
    return (now - last_run).total_seconds() >= minutes * 60 - 60  # a minute's slack: the scheduler is not to the second


def field_list(db, z, module):
    """Zoho's field names for a module, fetched at most once a day (kept in zoho_sync), then narrowed to the plan's own
    list where it has one (Leads)."""
    row = db.execute('select fields, fields_at from zoho_sync where module = %s', (module,)).fetchone()
    if row and row[0] and row[1] and (datetime.now(timezone.utc) - row[1]).total_seconds() < PLAN['fieldListHours'] * 3600:
        names = row[0]
    else:
        names = z.fields(module)
        db.execute("""insert into zoho_sync (module, fields, fields_at) values (%s, %s, now())
                      on conflict (module) do update set fields = excluded.fields, fields_at = now()""", (module, Jsonb(names)))
    wanted = PLAN['fields'].get(module)
    return [f for f in wanted if f in names] if wanted else names


def pull(modules=None, since=None, log=print, scheduled=False):
    """Read what changed in Zoho (GET only). scheduled: only the modules due by zoho_pull_plan.json, with its field lists."""
    z = Zoho()
    totals = {}
    with psycopg.connect(database_url()) as db:
        for module in modules or MODULES:
            started = time.time()
            try:
                row = db.execute('select last_modified, last_run from zoho_sync where module = %s', (module,)).fetchone()
                if scheduled and not since and not due(module, row[1] if row else None):
                    continue
                after = since or (row[0].isoformat() if row and row[0] else None)
                ids = fresh(db, module, z.changed_ids(module, after))
                slim = scheduled and module in PLAN['fields']
                names = (field_list(db, z, module) if scheduled else z.fields(module)) if ids else []
                newest, n = (row[0] if row else None), 0
                for i in range(0, len(ids), 100):
                    batch = z.records(module, [str(x['id']) for x in ids[i:i + 100]], names)
                    upsert(db, module, batch, merge=slim)
                    db.commit()
                    n += len(batch)
                    for r in batch:
                        m = ts(r.get('Modified_Time'))
                        if m and (newest is None or m > newest):
                            newest = m
                db.execute("""insert into zoho_sync (module, last_modified, last_run, last_count, last_error) values (%s, %s, now(), %s, null)
                              on conflict (module) do update set last_modified = excluded.last_modified, last_run = now(),
                              last_count = excluded.last_count, last_error = null""", (module, newest, n))
                db.commit()
                totals[module] = n
                log('%-22s %6d records  %4.0fs  (%d Zoho calls so far)' % (module, n, time.time() - started, z.calls))
            except ZohoError as e:
                db.rollback()
                db.execute("""insert into zoho_sync (module, last_run, last_error) values (%s, now(), %s)
                              on conflict (module) do update set last_run = now(), last_error = excluded.last_error""", (module, str(e)))
                db.commit()
                log('%-22s failed: %s' % (module, e))
    return totals


def status():
    with psycopg.connect(database_url()) as db:
        rows = db.execute("""select r.module, count(*), max(r.modified_time), s.last_run, s.last_error
                             from zoho_records r left join zoho_sync s using (module) group by r.module, s.last_run, s.last_error
                             order by count(*) desc""").fetchall()
    for m, n, newest, run, err in rows:
        print('%-22s %7d  newest %s  pulled %s%s' % (m, n, newest, run, ('  ERROR ' + err) if err else ''))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = p.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('pull')
    a.add_argument('--since', help='YYYY-MM-DD: pull everything changed since this day (first run)')
    a.add_argument('--modules', help='comma-separated Zoho module api names')
    sub.add_parser('status')
    args = p.parse_args(argv)
    if args.cmd == 'status':
        return status()
    since = (args.since + 'T00:00:00+05:30') if args.since and len(args.since) == 10 else args.since
    pull(args.modules.split(',') if args.modules else None, since)


if __name__ == '__main__':
    sys.exit(main())
