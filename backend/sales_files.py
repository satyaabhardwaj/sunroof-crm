"""Files on a lead (8 Dec 2026, owner's meeting): the payment receipt that goes with the closure form's booking money
(Zoho's own form asks for it), and the photo or screenshot of where the client wants the sunroof (Design Discussion), so
the designer knows where to work.

PUT    /api/sales/files/{deal}?kind=receipt|site|closure|layout&name=…   the file's bytes as the body (src/lib/api-client uploadFile)
GET    /api/sales/files/{deal}                      the lead's files
GET    /api/sales/files/{deal}/{id}                 one file (pictures and PDFs open in the browser, others download)
DELETE /api/sales/files/{deal}/{id}                 remove one (whoever added it, the Sales Head or an admin)

Only pictures and PDFs, checked by their first bytes, not their name; at most FILE_LIMIT a lead per kind and MAX_BYTES
each. The layout (Lead Qualification Form, owner 8 Dec 2026: "any type of document if not a link") takes any file up to
LAYOUT_MAX_BYTES (drawings, CAD, Word, Excel…); anything that is not a picture or PDF by its bytes only ever downloads. Kept in the CRM's private file storage (backend/storage.py), never served by path; a sales manager reaches only
their own leads' files. Each file is queued for Zoho as an attachment on the deal (zoho_push.queue_file): sent in the
batches only once sending is live.
"""
import mimetypes
import re
import uuid
from urllib.parse import quote

from fastapi import HTTPException, Request
from fastapi.responses import Response
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from core.server import safe_name

from . import crm_bin, zoho_push
from .storage import Attachments

KINDS = ('receipt', 'site', 'closure', 'layout')  # payment receipt, where the sunroof goes, the order closure form, the site layout
ANY_TYPE = ('layout',)  # kinds that take any document, not only pictures and PDFs
MAX_BYTES = 15 * 1024 * 1024
MAX_BYTES_FOR = {'layout': 25 * 1024 * 1024}  # drawings and CAD files run larger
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


def any_document(name):
    """(content type, extension) for a file that is not a picture or PDF: from its name, but never one a browser would show inline."""
    ext = name.rsplit('.', 1)[-1].lower() if '.' in name else ''
    ext = ext if re.fullmatch(r'[a-z0-9]{1,10}', ext) else 'bin'
    ctype = mimetypes.guess_type('x.' + ext)[0] or 'application/octet-stream'
    return ('application/octet-stream' if ctype in INLINE or ctype.startswith(('text/html', 'image/svg')) else ctype), ext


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
        most = MAX_BYTES_FOR.get(kind, MAX_BYTES)
        if len(data) > most:
            raise HTTPException(413, 'A file can be at most %d MB.' % (most // 1024 // 1024))
        found = sniff(data) or (any_document(name) if kind in ANY_TYPE else None)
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
            return {'files': [row_out(r, user) for r in rows], 'kinds': list(KINDS), 'limit': FILE_LIMIT, 'maxBytes': MAX_BYTES,
                    'maxBytesFor': MAX_BYTES_FOR, 'anyType': list(ANY_TYPE)}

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
            # To the bin, not gone: the row and its unsent Zoho attachment are kept, the stored bytes stay; Restore puts them back.
            row = crm_bin.rows_of(db, 'sales_deal_files', 'id = :i', {'i': r.id})
            where = "status = 'queued' and action = :a and payload->>'file' = :f"
            outbox = crm_bin.rows_of(db, 'zoho_outbox', where, {'a': zoho_push.ATTACH, 'f': str(r.id)})
            db.execute(text('delete from sales_deal_files where id = :i'), {'i': r.id})
            db.execute(text('delete from zoho_outbox where ' + where), {'a': zoho_push.ATTACH, 'f': str(r.id)})
            bid = crm_bin.put(db, 'file', str(r.id), r.name, {'row': row[0], 'outbox': outbox, 'dealId': deal_id}, user['id'])
        return {'ok': True, 'binId': bid}
