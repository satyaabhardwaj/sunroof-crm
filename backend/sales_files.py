"""Files on a lead (8 Dec 2026, owner's meeting): the payment receipt that goes with the closure form's booking money
(Zoho's own form asks for it), and the photo or screenshot of where the client wants the sunroof (Design Discussion), so
the designer knows where to work.

PUT    /api/sales/files/{deal}?kind=receipt|site&name=…   the file's bytes as the body (src/lib/api-client uploadFile)
GET    /api/sales/files/{deal}                      the lead's files
GET    /api/sales/files/{deal}/{id}                 one file (pictures and PDFs open in the browser, others download)
DELETE /api/sales/files/{deal}/{id}                 remove one (whoever added it, the Sales Head or an admin)

Only pictures and PDFs, checked by their first bytes, not their name; at most FILE_LIMIT a lead per kind and MAX_BYTES
each. Kept in the CRM's private file storage (backend/storage.py), never served by path; a sales manager reaches only
their own leads' files. Each file is queued for Zoho as an attachment on the deal (zoho_push.queue_file): sent in the
batches only once sending is live.
"""
import re
import uuid
from urllib.parse import quote

from fastapi import HTTPException, Request
from fastapi.responses import Response
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from core.server import safe_name

from . import zoho_push
from .storage import Attachments

KINDS = ('receipt', 'site', 'closure')  # payment receipt, where the sunroof goes, the order closure form
MAX_BYTES = 15 * 1024 * 1024
FILE_LIMIT = 10
OWNER_PREFIX = 'sales-deal-'
# What a file really is, from its first bytes: (signature, offset, content type, extension).
SIGNATURES = [
    (b'%PDF', 0, 'application/pdf', 'pdf'),
    (b'\x89PNG\r\n\x1a\n', 0, 'image/png', 'png'),
    (b'\xff\xd8\xff', 0, 'image/jpeg', 'jpg'),
    (b'GIF8', 0, 'image/gif', 'gif'),
    (b'WEBP', 8, 'image/webp', 'webp'),
    (b'ftypheic', 4, 'image/heic', 'heic'),
    (b'ftypheix', 4, 'image/heic', 'heic'),
    (b'ftypmif1', 4, 'image/heif', 'heif'),
]
INLINE = {'application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'}


def sniff(data):
    """(content type, extension) of a picture or PDF, else None."""
    for sig, at, ctype, ext in SIGNATURES:
        if data[at:at + len(sig)] == sig:
            return ctype, ext
    return None


def owner_of(deal_id):
    """The lead's folder in the file storage: letters, digits and dashes only (deal ids are digits or crm-<hex>)."""
    return OWNER_PREFIX + re.sub(r'[^A-Za-z0-9-]', '_', deal_id)


def register(app, engine, access, settings):
    store = Attachments(settings)

    def read(file_id):
        """A file for the Zoho batch: (name, content type, bytes), or None once it is gone."""
        with engine.connect() as db:
            r = db.execute(text('select name, content_type, owner, stored from sales_deal_files where id = cast(:i as uuid)'), {'i': file_id}).first()
        return (r.name, r.content_type, store.get(r.owner, r.stored)) if r else None
    zoho_push.set_file_reader(read)

    def row_out(r, user):
        return {'id': str(r.id), 'kind': r.kind, 'name': r.name, 'size': r.size, 'type': r.content_type, 'at': r.uploaded_at.isoformat(),
                'mine': r.uploaded_by == user['id']}

    def one(db, deal_id, file_id):
        try:
            uuid.UUID(file_id)
        except ValueError:
            raise HTTPException(404, 'Unknown file.') from None
        r = db.execute(text('select * from sales_deal_files where id = cast(:i as uuid) and deal_id = :d'), {'i': file_id, 'd': deal_id}).first()
        if not r:
            raise HTTPException(404, 'Unknown file.')
        return r

    @app.put('/api/sales/files/{deal_id}')
    async def add_file(deal_id: str, kind: str, request: Request, name: str = ''):
        user, _ = access(request, change=True, deal=deal_id, sm_may=True)
        if kind not in KINDS:
            raise HTTPException(422, 'kind must be one of: ' + ', '.join(KINDS))
        name = safe_name(name)[:200] or kind
        data = await request.body()
        if not data:
            raise HTTPException(422, 'The file is empty.')
        if len(data) > MAX_BYTES:
            raise HTTPException(413, 'A file can be at most %d MB.' % (MAX_BYTES // 1024 // 1024))
        found = sniff(data)
        if not found:
            raise HTTPException(415, 'Only pictures (JPG, PNG, WebP, HEIC) and PDFs.')
        ctype, ext = found
        with engine.begin() as db:
            if not db.execute(text("select 1 from zoho_records where module = 'Deals' and id = :d"), {'d': deal_id}).first():
                raise HTTPException(404, 'That lead is not in the Zoho mirror.')
            count = db.execute(text('select count(*) from sales_deal_files where deal_id = :d and kind = :k'), {'d': deal_id, 'k': kind}).scalar()
            if count >= FILE_LIMIT:
                raise HTTPException(422, 'At most %d files of this kind on a lead.' % FILE_LIMIT)
            owner, stored = owner_of(deal_id), '%s.%s' % (uuid.uuid4().hex, ext)
            r = db.execute(text("""insert into sales_deal_files (deal_id, kind, name, owner, stored, size, content_type, uploaded_by)
                                   values (:d, :k, :n, :o, :s, :z, :t, :u) returning *"""),
                           {'d': deal_id, 'k': kind, 'n': name, 'o': owner, 's': stored, 'z': len(data), 't': ctype, 'u': user['id']}).first()
            zoho_push.queue_file(db, deal_id, str(r.id), name, kind, user['id'])  # sent only when sending to Zoho is live
            # The bytes last: if storing fails, the row and the queued attachment roll back with it.
            await run_in_threadpool(store.put, owner, stored, data, overwrite=False)
        return row_out(r, user)

    @app.get('/api/sales/files/{deal_id}')
    def list_files(deal_id: str, request: Request):
        user, _ = access(request, deal=deal_id)
        with engine.connect() as db:
            rows = db.execute(text('select * from sales_deal_files where deal_id = :d order by uploaded_at'), {'d': deal_id})
            return {'files': [row_out(r, user) for r in rows], 'kinds': list(KINDS), 'limit': FILE_LIMIT, 'maxBytes': MAX_BYTES}

    @app.get('/api/sales/files/{deal_id}/{file_id}')
    def get_file(deal_id: str, file_id: str, request: Request):
        access(request, deal=deal_id)
        with engine.connect() as db:
            r = one(db, deal_id, file_id)
        data = store.get(r.owner, r.stored)
        inline = r.content_type in INLINE  # HEIC and the rest download: no file runs as a page here
        return Response(data, media_type=r.content_type if inline else 'application/octet-stream',
                        headers={'Content-Disposition': ('inline' if inline else 'attachment') + "; filename*=UTF-8''" + quote(r.name),
                                 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=600'})

    @app.delete('/api/sales/files/{deal_id}/{file_id}')
    def remove_file(deal_id: str, file_id: str, request: Request):
        user, can = access(request, change=True, deal=deal_id, sm_may=True)
        with engine.begin() as db:
            r = one(db, deal_id, file_id)
            if r.uploaded_by != user['id'] and (user.get('sm') or not can):
                raise HTTPException(403, 'Only whoever added it, or the Sales Head, removes it.')
            db.execute(text('delete from sales_deal_files where id = :i'), {'i': r.id})
            db.execute(text("delete from zoho_outbox where status = 'queued' and action = :a and payload->>'file' = :f"), {'a': zoho_push.ATTACH, 'f': str(r.id)})
        store.delete(r.owner, r.stored)
        return {'ok': True}
