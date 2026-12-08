"""The bin (8 Dec 2026, owner: "an option to delete and to recover"; the prototype's rule: deleting never removes data,
it moves to the bin, and Restore puts it back).

What can be deleted, and what the bin keeps of it (crm_bin.data):
  lead   a lead on the sales pages: hidden everywhere in the CRM (sheet, SM pages, incentives, calendar). A lead made in
         the CRM (crm-…) also takes its not-yet-sent Zoho rows with it, so nothing about it goes to Zoho while it is in
         the bin; Zoho's own leads are only hidden here (Zoho itself is never touched).
  event  a calendar entry: its whole row.
  file   a file on a lead: its row (the stored bytes stay where they are) and its unsent Zoho attachment.
Restore puts the rows back as they were (same ids) and marks the bin line restored; the line stays as a record.

GET  /api/sales/bin                 what is in the bin (newest first), and what came back
POST /api/sales/bin/{id}/restore    put it back
Only the Sales Head and admins see the bin and restore; deleting follows each thing's own rule.
"""
import json
import uuid

from fastapi import HTTPException, Request
from sqlalchemy import text

KINDS = ('lead', 'event', 'file')
# Leads in the bin: every lead query on the sales pages leaves these out.
HIDDEN_LEADS = "(select ref from crm_bin where kind = 'lead' and restored_at is null)"


def rows_of(db, table, where, params):
    """Whole rows of a table as JSON, to keep in the bin and put back as they were."""
    return [r[0] for r in db.execute(text('select to_jsonb(t) from %s t where %s' % (table, where)), params)]


def put_back(db, table, rows):
    for row in rows:
        db.execute(text('insert into %s select * from jsonb_populate_record(null::%s, cast(:r as jsonb)) on conflict do nothing' % (table, table)),
                   {'r': json.dumps(row)})


def put(db, kind, ref, title, data, by):
    """Move something to the bin (the caller has already taken it out of its own table)."""
    assert kind in KINDS
    return str(db.execute(text("""insert into crm_bin (kind, ref, title, data, deleted_by) values (:k, :r, :t, cast(:d as jsonb), :b) returning id"""),
                          {'k': kind, 'r': ref, 't': title[:200] or kind, 'd': json.dumps(data, default=str), 'b': by}).scalar())


def is_hidden(db, deal_id):
    return bool(db.execute(text("select 1 from crm_bin where kind = 'lead' and ref = :r and restored_at is null"), {'r': deal_id}).first())


def register(app, engine, access):
    @app.post('/api/sales/leads/{deal_id}/delete')
    def delete_lead(deal_id: str, request: Request):
        """A lead to the bin (the Sales Head; a sales manager may not delete leads)."""
        user, _ = access(request, change=True, deal=deal_id)
        with engine.begin() as db:
            title = db.execute(text("select coalesce(data->>'Deal_Name', title) from zoho_records where module = 'Deals' and id = :i"), {'i': deal_id}).scalar()
            if title is None:
                raise HTTPException(404, 'Unknown lead.')
            if is_hidden(db, deal_id):
                raise HTTPException(409, 'That lead is already in the bin.')
            outbox = []
            if deal_id.startswith('crm-'):  # nothing about a lead made here goes to Zoho while it is in the bin
                where = "status = 'queued' and (zoho_id = :d or crm_ref = :d)"
                outbox = rows_of(db, 'zoho_outbox', where, {'d': deal_id})
                db.execute(text('delete from zoho_outbox where ' + where), {'d': deal_id})
            bid = put(db, 'lead', deal_id, title, {'outbox': outbox}, user['id'])
        return {'ok': True, 'binId': bid}

    @app.get('/api/sales/bin')
    def bin_list(request: Request):
        """What is in the bin. The Sales Head and admins see everything and restore; a sales manager sees, view only, what
        was deleted on their own leads or by them (owner, 9 Dec 2026: "viewable and not recoverable")."""
        user, can = access(request, own=True)
        sm = user.get('sm')
        with engine.connect() as db:
            rows = db.execute(text("""select b.id, b.kind, b.ref, b.title, b.deleted_by, b.deleted_at, b.restored_by, b.restored_at from crm_bin b
                                      where cast(:sm as text) is null or b.deleted_by = :u
                                         or coalesce(b.data->>'dealId', case when b.kind = 'lead' then b.ref end) in
                                            (select id from zoho_records where module = 'Deals' and data->'Owner'->>'name' = :sm)
                                      order by b.restored_at is not null, b.deleted_at desc limit 300"""), {'sm': sm, 'u': user['id']})
            return {'items': [{'id': str(r.id), 'kind': r.kind, 'ref': r.ref, 'title': r.title, 'deletedBy': r.deleted_by,
                               'deletedAt': r.deleted_at.isoformat(), 'restoredBy': r.restored_by,
                               'restoredAt': r.restored_at.isoformat() if r.restored_at else None} for r in rows],
                    'canRestore': bool(can) and not sm}

    @app.post('/api/sales/bin/{bin_id}/restore')
    def restore(bin_id: str, request: Request):
        user, _ = access(request, change=True)
        try:
            uuid.UUID(bin_id)
        except ValueError:
            raise HTTPException(404, 'Not in the bin.') from None
        with engine.begin() as db:
            item = db.execute(text('select * from crm_bin where id = cast(:i as uuid) for update'), {'i': bin_id}).first()
            if not item:
                raise HTTPException(404, 'Not in the bin.')
            if item.restored_at:
                raise HTTPException(409, 'Already restored.')
            data = item.data or {}
            put_back(db, 'zoho_outbox', data.get('outbox', []))
            if item.kind == 'event':
                put_back(db, 'sales_events', [data['row']])
            elif item.kind == 'file':
                put_back(db, 'sales_deal_files', [data['row']])
            db.execute(text('update crm_bin set restored_at = now(), restored_by = :u where id = :i'), {'u': user['id'], 'i': item.id})
        return {'ok': True, 'kind': item.kind, 'ref': item.ref}
