"""The Zoho mirror for the screens (7 Dec 2026): search everything, open one record, see what was pulled and pushed.

GET  /api/zoho/search?q=&module=&limit=   full-text search over every mirrored Zoho record (Postgres tsvector)
GET  /api/zoho/records/{module}/{id}      one record as Zoho sent it
GET  /api/zoho/status                     per module: records, newest change, last pull; outbox counts and mode
POST /api/zoho/pull                       admin: pull what changed since the last pull (runs in the background)
Workspace users only (admin and reader); assigned users never see the whole of Zoho.
"""
import threading

from fastapi import HTTPException, Request
from sqlalchemy import text

from . import zoho_push

LABELS = {'Deals': 'Qualified lead', 'Orders_V2': 'Order', 'Payment_Milestones': 'Payment milestone', 'Leads': 'Raw lead',
          'Contacts': 'Contact', 'Accounts': 'Account', 'Quotes': 'Quote', 'Quotations': 'Quotation', 'Products': 'Product',
          'Sub_Orders': 'Sub order', 'Qualification_Rooms': 'Qualification room', 'Slot_Modules': 'Slot',
          'Sunroof_Attendance': 'Roster', 'Tasks': 'Task', 'Calls': 'Call'}
# A few fields that tell a record apart at a glance in a result list.
GLANCE = ['Stage', 'Order_Status', 'Amount', 'Grand_Total', 'Mobile', 'Phone', 'City', 'Region', 'Lead_Source', 'Status',
          'Milestone_Status', 'Call_Type', 'Due_Date', 'Closing_Date']
_pulling = threading.Lock()


def register(app, engine, who):
    def reader(request):
        with engine.connect() as db:
            user = who(db, request)
        if user['role'] not in ('admin', 'reader'):
            raise HTTPException(403, 'Zoho search needs workspace access.')
        return user

    def glance(data):
        out = {}
        for k in GLANCE:
            v = data.get(k)
            if isinstance(v, dict):
                v = v.get('name')
            if v not in (None, '', []):
                out[k] = v
            if len(out) == 4:
                break
        return out

    @app.get('/api/zoho/search')
    def search(request: Request, q: str = '', module: str = '', limit: int = 30):
        reader(request)
        q, limit = q.strip()[:200], max(1, min(int(limit), 100))
        if len(q) < 2:
            return {'q': q, 'total': 0, 'byModule': {}, 'results': []}
        # Words match whole tokens; a phone number or id also matches as a prefix inside the text.
        where = "(search @@ websearch_to_tsquery('simple', :q) or lower(title) like :like)"
        params = {'q': q, 'like': '%' + q.lower() + '%', 'limit': limit}
        if module:
            where += ' and module = :module'
            params['module'] = module
        with engine.connect() as db:
            counts = {r[0]: r[1] for r in db.execute(text(
                "select module, count(*) from zoho_records where (search @@ websearch_to_tsquery('simple', :q) or lower(title) like :like) group by module"), params)}
            rows = db.execute(text(f"""select module, id, title, owner_name, modified_time, data,
                                       ts_rank(search, websearch_to_tsquery('simple', :q)) + case when lower(title) like :like then 1 else 0 end as rank
                                       from zoho_records where {where} order by rank desc, modified_time desc nulls last limit :limit"""), params)
            results = [{'module': r.module, 'kind': LABELS.get(r.module, r.module), 'id': r.id, 'title': r.title, 'owner': r.owner_name,
                        'modified': r.modified_time.isoformat() if r.modified_time else None, 'glance': glance(r.data)} for r in rows]
        return {'q': q, 'total': sum(counts.values()), 'byModule': {LABELS.get(k, k): v for k, v in counts.items()},
                'modules': {LABELS.get(k, k): k for k in counts}, 'results': results}

    @app.get('/api/zoho/records/{module}/{record_id}')
    def record(module: str, record_id: str, request: Request):
        reader(request)
        with engine.connect() as db:
            r = db.execute(text('select module, id, title, owner_name, modified_time, pulled_at, data from zoho_records where module = :m and id = :i'),
                           {'m': module, 'i': record_id}).first()
        if not r:
            raise HTTPException(404, 'Not in the Zoho mirror.')
        return {'module': r.module, 'kind': LABELS.get(r.module, r.module), 'id': r.id, 'title': r.title, 'owner': r.owner_name,
                'modified': r.modified_time.isoformat() if r.modified_time else None, 'pulled': r.pulled_at.isoformat(), 'data': r.data}

    @app.get('/api/zoho/status')
    def status(request: Request):
        reader(request)
        with engine.connect() as db:
            mods = [{'module': r[0], 'kind': LABELS.get(r[0], r[0]), 'records': r[1], 'newest': r[2].isoformat() if r[2] else None,
                     'lastPull': r[3].isoformat() if r[3] else None, 'error': r[4]} for r in db.execute(text(
                """select r.module, count(*), max(r.modified_time), s.last_run, s.last_error from zoho_records r
                   left join zoho_sync s using (module) group by r.module, s.last_run, s.last_error order by count(*) desc"""))]
            outbox = {r[0]: r[1] for r in db.execute(text("select status, count(*) from zoho_outbox where crm_ref <> '-' group by status"))}
        return {'modules': mods, 'outbox': outbox, 'pushMode': 'live' if zoho_push.live() else 'dry_run',
                'batchHours': zoho_push.MAP['batch']['hours'], 'pulling': _pulling.locked()}

    @app.post('/api/zoho/pull')
    def pull(request: Request):
        with engine.connect() as db:
            if who(db, request)['role'] != 'admin':
                raise HTTPException(403, 'Only an admin can pull from Zoho.')
        if not _pulling.acquire(blocking=False):
            return {'started': False, 'message': 'A pull is already running.'}

        def run():
            try:
                from .zoho_mirror import pull as do_pull
                do_pull(log=lambda *_: None)
            finally:
                _pulling.release()
        threading.Thread(target=run, name='zoho-pull', daemon=True).start()
        return {'started': True}
