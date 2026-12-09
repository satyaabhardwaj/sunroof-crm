"""The Master Sheet's history (8 Dec 2026, owner: "the Google Sheet's history button"; the prototype's rule: view only for
everyone, only Admin may recover a day).

The sheet as it stood is kept once a day (sales_history, kind 'day'): written when the Sales Head's sheet is read, at
most every RECORD_EVERY, so the row holds the day's last state; KEEP_DAYS days are kept. Beside what the sheet showed
(sheet) it keeps the CRM's own sheet data (own: sales_marks, sales_targets, sheet_edits), which is what a recover puts
back. Zoho's data is never changed by a recover (Zoho is the source; the mirror pulls it again).

GET  /api/sales/history               the days kept (newest first)
GET  /api/sales/history/{day}         the sheet that day, view only (a sales manager sees only their own tab, as live)
POST /api/sales/history/{day}/recover Admin only: saves today's state first (kind 'before-recover'), then puts that
                                      day's Pipeline disposition, values, weeks of closure, targets and cell edits back
"""
import json
import logging
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException, Request
from sqlalchemy import text

from . import zoho_push
from .crm_bin import put_back, rows_of

log = logging.getLogger(__name__)
RECORD_EVERY = timedelta(minutes=30)
KEEP_DAYS = 120
OWN_TABLES = ('sales_marks', 'sales_targets', 'sheet_edits')
IST = timezone(timedelta(hours=5, minutes=30))


def today():
    return datetime.now(IST).date()  # India's day, as the team lives it


def own_state(db):
    return {t: rows_of(db, t, 'true', {}) for t in OWN_TABLES}


def record(engine, sheet, by):
    """Keep today's copy of the sheet (at most every RECORD_EVERY). Never breaks the sheet if it fails."""
    try:
        with engine.begin() as db:
            last = db.execute(text("select saved_at from sales_history where kind = 'day' and day = :d"), {'d': today()}).scalar()
            if last and datetime.now(timezone.utc) - last < RECORD_EVERY:
                return False
            db.execute(text("""insert into sales_history (day, kind, sheet, own, saved_by) values (:d, 'day', cast(:s as jsonb), cast(:o as jsonb), :b)
                               on conflict (day) where kind = 'day' do update set sheet = excluded.sheet, own = excluded.own, saved_at = now(), saved_by = excluded.saved_by"""),
                       {'d': today(), 's': json.dumps(sheet, default=str), 'o': json.dumps(own_state(db), default=str), 'b': by})
            db.execute(text('delete from sales_history where day < :d'), {'d': today() - timedelta(days=KEEP_DAYS)})
        return True
    except Exception:  # noqa: BLE001 — history is a convenience; the live sheet must still open
        log.exception('could not keep the sheet history')
        return False


def cut_for(sheet, sm):
    """What a sales manager may see of a day: only their tab, no Pipeline disposition, no sheet edits (as on the live sheet)."""
    if not sm:
        return sheet
    out = dict(sheet)
    out['rows'] = {sm: [dict(x, Pipeline_Disposition=None) for x in sheet.get('rows', {}).get(sm, [])]}
    out['smIds'] = {k: v for k, v in sheet.get('smIds', {}).items() if k == sm}
    out['targets'] = {k: v for k, v in sheet.get('targets', {}).items() if k == sm}
    out['achieved'] = {k: v for k, v in sheet.get('achieved', {}).items() if k == sm}
    out['edits'] = {}
    out['me'] = sm
    return out


def register(app, engine, access):
    def parse_day(day):
        try:
            return date.fromisoformat(day)
        except ValueError:
            raise HTTPException(404, 'No such day.') from None

    @app.get('/api/sales/history')
    def days(request: Request):
        access(request, own=True)
        with engine.connect() as db:
            rows = db.execute(text("select day, saved_at from sales_history where kind = 'day' order by day desc"))
            return {'days': [{'day': r.day.isoformat(), 'savedAt': r.saved_at.isoformat()} for r in rows], 'keep': KEEP_DAYS}

    @app.get('/api/sales/history/{day}')
    def one_day(day: str, request: Request):
        user, _ = access(request, own=True)
        with engine.connect() as db:
            row = db.execute(text("select sheet, saved_at from sales_history where kind = 'day' and day = :d"), {'d': parse_day(day)}).first()
        if not row:
            raise HTTPException(404, 'Nothing kept for that day.')
        sheet = cut_for(row.sheet, user.get('sm'))
        return dict(sheet, canEdit=False, readOnly=True, day=day, savedAt=row.saved_at.isoformat(), canRecover=user['role'] == 'admin' and not user.get('sm'))

    @app.post('/api/sales/history/{day}/recover')
    def recover(day: str, request: Request):
        user, _ = access(request, change=True)
        if user['role'] != 'admin':
            raise HTTPException(403, 'Only an admin recovers a day.')
        d = parse_day(day)
        with engine.begin() as db:
            row = db.execute(text("select own from sales_history where kind = 'day' and day = :d"), {'d': d}).first()
            if not row:
                raise HTTPException(404, 'Nothing kept for that day.')
            # Today's state first, so the recover itself can be undone by recovering this copy.
            db.execute(text("""insert into sales_history (day, kind, sheet, own, saved_by) values (:t, 'before-recover', '{}'::jsonb, cast(:o as jsonb), :b)"""),
                       {'t': today(), 'o': json.dumps(own_state(db), default=str), 'b': user['id']})
            for table in OWN_TABLES:
                db.execute(text('delete from %s' % table))
                put_back(db, table, row.own.get(table, []))
            closed = [r['deal_id'] for r in row.own.get('sales_marks', []) if r.get('pipeline_disposition') == zoho_push.CLOSED]
        for deal_id in closed:  # a recovered Closed is an approval too: deals that now qualify are written back at once
            zoho_push.kick(engine, deal_id)
        return {'ok': True, 'day': day}
