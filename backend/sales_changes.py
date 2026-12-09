"""Recent changes (9 Dec 2026, owner: "the recent changes, view only, like Google Sheets' edit history").

Every change made on the sales pages is added to sales_changes as it is saved: Pipeline disposition, value, week of
closure, the Zoho disposition (a stage form, or a change made in Zoho itself), targets, the Master Sheet's own cells, a
closure. Nothing here changes anything back.

GET /api/sales/changes?limit=   the newest first; a sales manager sees only changes on their own leads.
"""
from fastapi import Request
from sqlalchemy import select, text

LIMIT = 300
PULL = 'zoho-pull'
SHEET = 'google-sheet'  # the sales managers' pipeline sheet (grip_sync)


def shown(v):
    if v is None or v == '':
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v)


def log(db, by, what, after, before=None, deal_id=None):
    """One change, in the same transaction as the save; nothing is kept when the value did not change."""
    before, after = shown(before), shown(after)
    if before == after:
        return
    db.execute(text('insert into sales_changes (by, deal_id, what, before, after) values (:b, :d, :w, :x, :y)'),
               {'b': by, 'd': deal_id, 'w': what, 'x': before, 'y': after})


def register(app, engine, access, team):
    @app.get('/api/sales/changes')
    def changes(request: Request, limit: int = 100):
        user, _ = access(request, own=True)
        with engine.connect() as db:
            params = {'n': max(1, min(limit, LIMIT))}
            mine = ''
            if user.get('sm'):  # their own leads only
                params['owner'] = team(db).get(user['sm'])
                mine = """ and c.deal_id in (select id from zoho_records where module = 'Deals' and data->'Owner'->>'id' = :owner)"""
            rows = db.execute(text("""select c.id, c.at, c.by, c.deal_id, c.what, c.before, c.after,
                                             coalesce(d.data->>'Deal_Name', d.title) as client, d.data->'Owner'->>'name' as sm
                                      from sales_changes c left join zoho_records d on d.module = 'Deals' and d.id = c.deal_id
                                      where true""" + mine + ' order by c.at desc, c.id desc limit :n'), params).all()
            names = people(db, {r.by for r in rows})
        return {'changes': [{'id': r.id, 'at': r.at.isoformat(), 'by': names.get(r.by, r.by), 'dealId': r.deal_id, 'client': r.client,
                             'sm': r.sm, 'what': r.what, 'before': r.before, 'after': r.after} for r in rows]}


def people(db, ids):
    """A readable name for each user id: their sales manager tab or workspace name, else their email; Zoho for a pull."""
    from .models import credentials, state
    out = {PULL: 'Zoho', SHEET: 'Google Sheet'}
    ids = [i for i in ids if i and i not in out]
    if not ids:
        return out
    out.update({r.user_id: r.email.split('@')[0] for r in db.execute(select(credentials.c.user_id, credentials.c.email).where(credentials.c.user_id.in_(ids)))})
    payload = db.execute(select(state.c.payload).where(state.c.id == 1)).scalar() or {}
    for m in (payload.get('sunroof') or {}).get('members', []):
        if m.get('userId') in ids and (m.get('staffId') or m.get('name')):
            out[m['userId']] = m.get('staffId') or m.get('name')
    return out
