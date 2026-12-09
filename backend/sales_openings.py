"""The opening bucket (owner, 9 Dec 2026): on the last day of a month, each sales manager's leads marked Confirmed whose
week of closure falls in the next month are registered as that month's opening, static: written once (sales_openings has
no update path), so whatever happens on the sheet afterwards, the opening shows what stood on that day. Rule and capture
time: sales_sheet.json → openings.

The capture runs on its own clock (start_clock, every 10 minutes): on the last day of a month from captureHour (IST), and,
if the server was off then, within catchUpDays of the new month (marked late).
"""
import json
import os
import sys
import threading
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import text

IST = timezone(timedelta(hours=5, minutes=30))


def next_month(day):
    first = (day.replace(day=1) + timedelta(days=32)).replace(day=1)
    return first.strftime('%Y-%m')


def due(now, cfg):
    """(month to capture, late?) at this moment, or (None, False): the next month from captureHour on a month's last day;
    this month, late, in its first catchUpDays."""
    today = now.astimezone(IST)
    last_day = (today.date() + timedelta(days=1)).month != today.month
    if last_day and today.hour >= cfg['captureHour']:
        return next_month(today.date()), False
    if today.day <= cfg['catchUpDays']:
        return today.strftime('%Y-%m'), True
    return None, False


def confirmed_for(db, month, team, cfg):
    """Each sales manager's leads with the opening's disposition and a week of closure in `month`, as the sheet shows
    them now: {sm_id: [(deal id, value)]}."""
    from .sales_incentive import week_month
    from .sales_sheet import sheet_row
    owners = set(team.values())
    out = {sm_id: [] for sm_id in owners}
    rows = db.execute(text("""select m.deal_id, m.value, m.closure_week, d.data from sales_marks m
                              join zoho_records d on d.module = 'Deals' and d.id = m.deal_id
                              where m.pipeline_disposition = :disp"""), {'disp': cfg['disposition']})
    for r in rows:
        owner = (r.data.get('Owner') or {}).get('id')
        if owner not in owners:
            continue
        shown = sheet_row(r.data, r)
        if week_month(shown['Closure_Week']) == month:
            out[owner].append((r.deal_id, float(shown['Value'] or 0)))
    return out


def capture(engine, team_of, cfg, now=None):
    """Register the due month's opening for every sales manager who has none yet. Returns the month captured, or None."""
    month, late = due(now or datetime.now(timezone.utc), cfg)
    if not month:
        return None
    with engine.begin() as db:
        team = team_of(db)
        for sm_id, deals in confirmed_for(db, month, team, cfg).items():
            db.execute(text("""insert into sales_openings (sm_id, month, value, leads, deals, late)
                               values (:s, :m, :v, :n, cast(:d as jsonb), :late) on conflict (sm_id, month) do nothing"""),
                       {'s': sm_id, 'm': month, 'v': sum(v for _, v in deals), 'n': len(deals),
                        'd': json.dumps([{'dealId': d, 'value': v} for d, v in deals]), 'late': late})
    return month


def openings(db, team):
    """{sheet tab: {month: {value, leads, capturedAt, late}}} for the given sales managers."""
    names = {sm_id: tab for tab, sm_id in team.items()}
    out = {}
    for r in db.execute(text('select sm_id, month, value, leads, captured_at, late from sales_openings where sm_id = any(:ids)'), {'ids': list(names)}):
        out.setdefault(names[r.sm_id], {})[r.month] = {'value': float(r.value), 'leads': r.leads, 'capturedAt': r.captured_at.isoformat(), 'late': r.late}
    return out


def start_clock(engine, team_of, cfg):
    """Look every 10 minutes whether an opening is due (one row per sales manager and month: running twice is harmless)."""
    if os.environ.get('OPENINGS_CLOCK', '1') == '0':
        return

    def loop():
        while True:
            try:
                capture(engine, team_of, cfg)
            except Exception as e:  # noqa: BLE001 — the clock must never take the server down; the next round retries
                print('openings clock:', type(e).__name__, e, file=sys.stderr)
            time.sleep(600)
    threading.Thread(target=loop, name='sales-openings', daemon=True).start()

