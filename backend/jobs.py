"""Scheduled jobs for a hosted CRM (Vercel + Supabase; owner, 9 Dec 2026: "Vercel + Supabase").

On this Mac the backend keeps its own clocks (threads): the scheduled Zoho read every ZOHO_PULL_MINUTES (start_clock here), the Grip sheet pull every
GRIP_SYNC_MINUTES, the Zoho send batch (once a minute it looks whether a batch hour has passed) and the month-end opening
capture (every 10 minutes). A Vercel function lives only for one request, so those threads cannot run there. Hosted, the
clocks are switched off (PSM_PULL_MINUTES=0, GRIP_SYNC_MINUTES=0, ZOHO_PUSH_CLOCK=0, OPENINGS_CLOCK=0) and Vercel Cron calls
GET /api/jobs/<name> on the schedule in vercel.json instead, with `Authorization: Bearer <CRON_SECRET>`.

Each job does what one round of its clock did, and is safe to run twice: the Zoho pull and the Grip pull take their own
advisory locks, a send batch takes its slot in zoho_push_runs, an opening is one row per sales manager and month. Without
CRON_SECRET set every job answers 404 (nothing to call on this Mac).
"""
import hmac
import os
import sys
import threading
import time

from fastapi import HTTPException, Request
from sqlalchemy import text

# Lock numbers: zoho-pull shares the PSM dashboard puller's lock, so a local clock and a job never pull at the same time.
ZOHO_PULL_LOCK = 90919
PULL_MODULES = ['Calls', 'Leads', 'Deals', 'Tasks']


def authorised(request: Request) -> bool:
    secret = os.environ.get('CRON_SECRET') or ''
    given = request.headers.get('authorization') or ''
    return len(secret) >= 16 and hmac.compare_digest(given.encode(), ('Bearer ' + secret).encode())


def zoho_pull(engine):
    """An incremental Zoho pull (GET only) of the modules the sales and PSM pages read."""
    from . import zoho_mirror
    with engine.connect() as db:
        if not db.execute(text('select pg_try_advisory_lock(:k)'), {'k': ZOHO_PULL_LOCK}).scalar():
            return {'busy': True}
        try:
            lines = []
            zoho_mirror.pull(modules=PULL_MODULES, log=lines.append, scheduled=True)  # only the modules due (zoho_pull_plan.json)
            return {'modules': PULL_MODULES, 'log': [str(x) for x in lines][-8:]}
        finally:
            db.execute(text('select pg_advisory_unlock(:k)'), {'k': ZOHO_PULL_LOCK})


def register(app, jobs):
    """jobs: {name: callable() -> dict}. GET /api/jobs/<name> runs one (Vercel Cron), answers what it did."""
    @app.get('/api/jobs/{name}')
    def run(name: str, request: Request):
        if not authorised(request) or name not in jobs:
            raise HTTPException(404, 'Not found.')
        started = time.monotonic()
        result = jobs[name]()
        return {'job': name, 'seconds': round(time.monotonic() - started, 1),
                'result': result if isinstance(result, (dict, list, str, int, float, type(None))) else str(result)}


def start_clock(engine):
    """This Mac: run the scheduled Zoho read every ZOHO_PULL_MINUTES (the plan decides which modules are due); unset or 0 =
    off. Replaces the PSM dashboard's own 5-minute full read (set PSM_PULL_MINUTES=0). Never under the tests."""
    minutes = float(os.environ.get('ZOHO_PULL_MINUTES') or 0)
    if minutes <= 0 or 'pytest' in sys.modules:
        return

    def loop():
        while True:
            try:
                zoho_pull(engine)
            except Exception as e:  # noqa: BLE001 — a network hiccup must not stop the clock
                print('zoho read:', type(e).__name__, e, file=sys.stderr)
            time.sleep(minutes * 60)
    threading.Thread(target=loop, name='zoho-read', daemon=True).start()
