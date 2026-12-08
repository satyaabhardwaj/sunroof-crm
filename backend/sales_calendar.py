"""A sales manager's calendar (8 Dec 2026, owner: "a calendar view so I can see my meetings and upcoming things, and
double-tap to add an event").

GET /api/sales/calendar?sm=&start=&end=    what is on between two days (the person's own days, YYYY-MM-DD):
    events       their own entries (sales_events), added on the calendar
    followUps    their leads' next follow-up (Zoho's Follow_Up_Date_Time, also set by every stage move)
    calls        wellness specialist calls (Zoho's WS_Call_Date / WS_Call_Time)
POST   /api/sales/calendar/events               add one
DELETE /api/sales/calendar/events/{id}          remove one (whoever added it, or the Sales Head)

A sales manager sees and adds only their own; the Sales Head picks the sales manager. Kept in the CRM, not sent to Zoho.
"""
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from . import crm_bin
from .crm_bin import HIDDEN_LEADS

IST = timezone(timedelta(hours=5, minutes=30))
MAX_DAYS = 62  # a month view with its leading and trailing weeks


def day(value, name):
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        raise HTTPException(422, name + ' must be a date like 2026-12-01.') from None


def register(app, engine, access, team):
    def whose(request, sm, change=False):
        user, can = access(request, own=True, change=change)
        if user.get('sm'):
            return user, user['sm']  # a sales manager's own login: always their own calendar
        if change and not can:
            raise HTTPException(403, 'Only the Sales Head and the sales manager add to this calendar.')
        if not sm:
            raise HTTPException(422, 'Choose a sales manager.')
        return user, sm

    @app.get('/api/sales/calendar')
    def calendar(request: Request, start: str, end: str, sm: str = ''):
        user, sm = whose(request, sm)
        a, b = day(start, 'start'), day(end, 'end')
        if b < a or (b - a).days > MAX_DAYS:
            raise HTTPException(422, 'Ask for at most %d days.' % MAX_DAYS)
        lo = datetime.combine(a, datetime.min.time(), IST)
        hi = datetime.combine(b + timedelta(days=1), datetime.min.time(), IST)
        with engine.connect() as db:
            owner = team(db).get(sm)
            events = [{'id': str(r.id), 'title': r.title, 'at': r.starts_at.astimezone(IST).isoformat(), 'minutes': r.minutes,
                       'dealId': r.deal_id, 'note': r.note, 'mine': r.created_by == user['id']}
                      for r in db.execute(text("""select id, title, starts_at, minutes, deal_id, note, created_by from sales_events
                                                  where sm = :s and starts_at >= :lo and starts_at < :hi order by starts_at"""),
                                          {'s': sm, 'lo': lo, 'hi': hi})]
            follow, calls = [], []
            if owner:
                for r in db.execute(text("""select id, data->>'Deal_Name' as name, data->>'Stage' as stage, data->>'Follow_Up_Date_Time' as at
                                            from zoho_records where module = 'Deals' and data->'Owner'->>'id' = :o and id not in """ + HIDDEN_LEADS + """
                                            and data->>'Follow_Up_Date_Time' >= :a and data->>'Follow_Up_Date_Time' < :b
                                            order by data->>'Follow_Up_Date_Time'"""),
                                    {'o': owner, 'a': lo.isoformat()[:10], 'b': (b + timedelta(days=2)).isoformat()}):
                    at = datetime.fromisoformat(r.at)
                    if lo <= at < hi:
                        follow.append({'dealId': r.id, 'client': r.name, 'stage': r.stage, 'at': at.astimezone(IST).isoformat()})
                for r in db.execute(text("""select id, data->>'Deal_Name' as name, data->>'WS_Call_Date' as call_day, data->>'WS_Call_Time' as call_time
                                            from zoho_records where module = 'Deals' and data->'Owner'->>'id' = :o and id not in """ + HIDDEN_LEADS + """
                                            and data->>'WS_Call_Date' between :a and :b"""),
                                    {'o': owner, 'a': a.isoformat(), 'b': b.isoformat()}):
                    calls.append({'dealId': r.id, 'client': r.name, 'day': r.call_day, 'time': r.call_time})
        return {'sm': sm, 'events': events, 'followUps': follow, 'calls': calls}

    class Event(BaseModel):
        model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
        sm: str = Field(default='', max_length=80)
        title: str = Field(min_length=1, max_length=200)
        at: datetime
        minutes: int = Field(default=30, ge=5, le=1440)
        dealId: str | None = Field(default=None, max_length=40)
        note: str | None = Field(default=None, max_length=2000)

    @app.post('/api/sales/calendar/events')
    def add_event(body: Event, request: Request):
        user, sm = whose(request, body.sm, change=True)
        at = body.at if body.at.tzinfo else body.at.replace(tzinfo=IST)  # a time without a zone is the person's own (India)
        with engine.begin() as db:
            if body.dealId:
                owner = team(db).get(sm)
                lead = db.execute(text("select data->'Owner'->>'id' from zoho_records where module = 'Deals' and id = :i"), {'i': body.dealId}).scalar()
                if not owner or lead != owner:
                    raise HTTPException(422, 'That lead is not one of %s\'s.' % sm)
            eid = db.execute(text("""insert into sales_events (sm, deal_id, title, starts_at, minutes, note, created_by)
                                     values (:s, :d, :t, :a, :m, :n, :u) returning id"""),
                             {'s': sm, 'd': body.dealId, 't': body.title, 'a': at, 'm': body.minutes, 'n': body.note, 'u': user['id']}).scalar()
        return {'id': str(eid)}

    @app.delete('/api/sales/calendar/events/{event_id}')
    def remove_event(event_id: str, request: Request):
        user, can = access(request, own=True, change=True)
        with engine.begin() as db:
            row = db.execute(text('select sm, title, created_by from sales_events where id = cast(:i as uuid)'), {'i': event_id}).first() if _uuid(event_id) else None
            if not row or (user.get('sm') and row.sm != user['sm']) or (not user.get('sm') and not can):
                raise HTTPException(404, 'Unknown event.')
            # To the bin, not gone: the Sales Head can restore it.
            whole = crm_bin.rows_of(db, 'sales_events', 'id = cast(:i as uuid)', {'i': event_id})
            db.execute(text('delete from sales_events where id = cast(:i as uuid)'), {'i': event_id})
            bid = crm_bin.put(db, 'event', event_id, row.title, {'row': whole[0]}, user['id'])
        return {'ok': True, 'binId': bid}


def _uuid(value):
    import uuid
    try:
        uuid.UUID(value)
        return True
    except ValueError:
        return False
