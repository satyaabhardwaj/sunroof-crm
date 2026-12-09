"""Sales payments on a closed deal's CRM order (8 Dec 2026), from CRM-CLAUDE's accounts flow.

The order is the one a closure on Sameer's sheet opens: `crm-deal-<deal id>` in the Sunrooof workspace (sales_sheet.open_order).
All amounts are integer paise, like the rest of the Sunrooof workspace.

GET  /api/sales/orders/{deal}/money                          value, plan, split (bank + GST / management), ledger, receipts, dues
POST /api/sales/orders/{deal}/money                          OBV, bank %, free accessories %, success fees %, plan
POST /api/sales/orders/{deal}/payments                       add a payment (Requested): where it goes = bank or management (md)
POST /api/sales/orders/{deal}/payments/{id}/approve          the Sales Head / SM approval (CRM-CLAUDE: the plan's approver)
GET  /api/sales/orders/{deal}/pi?share=Booking               a proforma invoice for one plan share (CRM-CLAUDE piMaths)

Flow: Sales adds a payment -> Sales Head approves it here -> Accounts confirms it on the Accounts screen
(/api/sunroof/orders/{id}/receipts/{id}/review, same order['receipts'] list). Only confirmed money counts.
"""
import re
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, text

from . import sales_changes as changes, sales_ids, sunroof_rules as R
from . import zoho_push
from .models import state

IST = timezone(timedelta(hours=5, minutes=30))

MODES = ('Bank transfer', 'UPI', 'Cheque', 'PDC', 'Cash', 'Card', 'Other')  # PDC: what Sales calls a cash payment (owner, 8 Dec 2026)
SHARES = ('booking', 'production', 'rafter', 'dispatch')
GST = 0.18


def now():
    return datetime.now(timezone.utc).isoformat()


# ------------------------------------------------------------------ pure maths (tested on its own)

def kind_of(receipt):
    """'md' for management money, 'bank' for everything else (CRM-CLAUDE's receipt kind)."""
    return 'md' if receipt.get('destination') == 'management' else 'bank'


def status_of(receipt):
    """Requested -> Approved (by the Sales Head) -> Confirmed (by Accounts), or Rejected at either step."""
    s = receipt.get('status')
    if s == 'confirmed':
        return 'Confirmed'
    if s == 'rejected' or receipt.get('smApproved') is False:
        return 'Rejected'
    return 'Approved' if receipt.get('smApproved') else 'Requested'


def received(order):
    """Confirmed money by where it went, in paise. Money Sales collected before Design counts as bank."""
    out = {'bank': order.get('receivedBeforeDesign') or 0, 'md': 0}
    for r in order.get('receipts', []):
        if r.get('status') == 'confirmed':
            out[kind_of(r)] += r['amount']
    return out


def parts(order):
    """Bank and management totals: CRM-CLAUDE's split when OBV and bank % are set, otherwise all of the value through
    the bank with GST inside it."""
    s = R.split(order)
    if s:
        return s
    value = order.get('value') or 0
    base = round(value / (1 + GST))
    return {'obv': None, 'bankPct': None, 'faPct': 0, 'archPct': 0, 'bankBase': base, 'gst': value - base, 'bank': value,
            'managementDiscount': 0, 'freeAccessories': 0, 'management': 0, 'total': value, 'successFees': 0, 'net': value - (value - base)}


def share_pct(plan, share):
    """Cumulative % of the plan up to and including this share (CRM-CLAUDE gatePct: payable at this stage)."""
    shares = R.PLANS.get(plan or '') or R.PLANS['SM']
    names = [n.casefold() for n, _ in shares]
    if share.casefold() not in names:
        raise ValueError('That plan has no %s share.' % share)
    return sum(p for _, p in shares[:names.index(share.casefold()) + 1])


def pi_number(order, share, day):
    """PI-<order reference digits>-<share initial>-<yyyymmdd>, as CRM-CLAUDE numbers them."""
    ref = re.sub(r'\D', '', str(order.get('reference') or order.get('id') or '')) or '0'
    return 'PI-%s-%s-%s' % (ref, share[:1].upper(), day.replace('-', ''))


def pi(order, share, day=None):
    """The figures of one PI: bank amount payable at this stage (with GST 18% on the bank part only), less what came in
    through the bank; the management part is shown beside it (discount approved = management received)."""
    day = day or date.today().isoformat()
    p, got = parts(order), received(order)
    pct = share_pct(order.get('plan'), share)
    due = round(p['bank'] * pct / 100)
    net = max(0, due - got['bank'])
    net_base = round(net / (1 + GST))
    return {'no': pi_number(order, share, day), 'date': day, 'share': share, 'pct': pct,
            'obv': p['obv'], 'bankBase': p['bankBase'], 'gst': p['gst'], 'bank': p['bank'],
            'managementDiscount': p['managementDiscount'], 'freeAccessories': p['freeAccessories'], 'management': p['management'],
            'managementReceived': got['md'], 'managementDue': max(0, p['management'] - got['md']),
            'due': due, 'received': got['bank'], 'net': net, 'netBase': net_base, 'netGst': net - net_base,
            'client': order.get('client'), 'billingName': order.get('billingName') or order.get('client'),
            'address': order.get('shippingAddress') or '', 'city': order.get('city') or '', 'phone': order.get('phone') or '',
            'reference': order.get('reference'), 'plan': order.get('plan') or 'SM'}


def split_lock(order):
    """Why Sales may not change this order's money, or None. Accounts owns the money of orders brought in from Zoho,
    and of any order once a payment on it is confirmed (the gates count against it)."""
    if order.get('source') == 'zoho':
        return 'Accounts manages the money of orders brought in from Zoho.'
    if any(r.get('status') == 'confirmed' for r in order.get('receipts', [])):
        return 'A payment is already confirmed, so Accounts changes the money from now on.'
    return None


def money_view(order):
    p, got = parts(order), received(order)
    receipts = sorted(order.get('receipts', []), key=lambda r: r.get('submittedAt') or '', reverse=True)
    return {'orderId': order['id'], 'reference': order.get('reference'), 'client': order.get('client'), 'stage': order.get('stage'),
            'value': order.get('value'), 'plan': order.get('plan'), 'plans': {k: v for k, v in R.PLANS.items()},
            'obv': order.get('obv'), 'bankPct': order.get('bankPct'), 'faPct': order.get('faPct'), 'archPct': order.get('archPct'),
            'split': R.split(order), 'parts': p, 'ledger': R.ledger(order), 'splitLocked': split_lock(order),
            'received': got, 'due': {'bank': max(0, p['bank'] - got['bank']), 'md': max(0, p['management'] - got['md'])},
            'receipts': [{'id': r['id'], 'amount': r['amount'], 'date': r.get('date'), 'mode': r.get('mode'), 'kind': kind_of(r),
                          'share': r.get('milestone'), 'reference': r.get('reference'), 'note': r.get('note') or '', 'source': r.get('source') or 'accounts', 'files': r.get('files') or [],
                          'status': status_of(r), 'by': r.get('submittedBy'), 'at': r.get('submittedAt'),
                          'approvedBy': r.get('smBy'), 'approvedAt': r.get('smAt'), 'reason': r.get('reason') or r.get('smReason') or '',
                          'reviewedAt': r.get('reviewedAt')} for r in receipts]}


def check_payment(order, body):
    """Validation a new payment must pass; returns the problem or ''."""
    if order.get('stage') == 'cancelled':
        return 'This order is cancelled.'
    if any(r.get('reference', '').casefold() == body['reference'].casefold() for r in order.get('receipts', []) if r.get('status') != 'rejected'):
        return 'This payment reference is already recorded.'
    try:
        if date.fromisoformat(body['date']) > datetime.now(IST).date():  # India's day, not the server's (UTC) one
            return 'The date received cannot be in the future.'
    except (TypeError, ValueError):
        return 'Enter a valid date received.'
    return ''


# ------------------------------------------------------------------ routes

class Payment(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    amount: int = Field(gt=0, le=100000000000)  # paise
    date: str = Field(pattern=r'^\d{4}-\d{2}-\d{2}$')
    mode: Literal[MODES]
    kind: Literal['bank', 'md']
    share: Literal[SHARES]
    reference: str = Field(min_length=1, max_length=160)
    note: str = Field(default='', max_length=1000)


class Approval(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    approve: bool
    reason: str = Field(default='', max_length=1000)


class Money(BaseModel):
    model_config = ConfigDict(extra='forbid')
    obv: int | None = Field(default=None, ge=0, le=100000000000)
    bankPct: float | None = Field(default=None, ge=0, le=100)
    faPct: float | None = Field(default=None, ge=0, le=100)
    archPct: float | None = Field(default=None, ge=0, le=100)
    plan: Literal['SM', 'AVP', 'Founder', 'Custom'] | None = None


def register(app, engine, who, access):
    def deal_ok(deal_id):
        if not re.fullmatch(r'[\w-]{1,40}', deal_id):
            raise HTTPException(404, 'Unknown deal.')

    def find(data, deal_id):
        o = next((x for x in data.get('orders') or [] if x.get('id') == 'crm-deal-' + deal_id or (x.get('dealId') == deal_id and not x.get('parentId'))), None)
        if not o:
            raise HTTPException(404, 'This deal has no order yet. Close it with the order closure form first.')
        return o

    def read(deal_id):
        deal_ok(deal_id)
        with engine.connect() as db:
            row = db.execute(select(state.c.payload).where(state.c.id == 1)).first()
        return find(((row[0] if row else None) or {}).get('sunroof') or {}, deal_id)

    def write(deal_id, user, op, after=None):
        """Change one order under the workspace's revision lock (as sales_sheet.open_order does): `op(data, order, db)`, in
        the save's transaction. `after(db, order)` runs in the same transaction once the save has gone through (a save that
        loses the race raises, and nothing is kept)."""
        deal_ok(deal_id)
        with engine.begin() as db:
            row = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1)).first()
            if not row:
                raise HTTPException(503, 'The workspace is not set up.')
            rev, payload = row
            data = payload.setdefault('sunroof', {})
            o = find(data, deal_id)
            op(data, o, db)
            o['rev'] = rev + 1
            data['sharedRev'] = data.get('sharedRev', rev)
            moved = db.execute(state.update().where(state.c.id == 1, state.c.rev == rev).values(rev=rev + 1, payload=payload))
            if moved.rowcount != 1:
                raise HTTPException(409, 'Someone saved at the same moment. Try again.')
            if after:
                after(db, o)
        return money_view(o)

    def history(o, user, text):
        o.setdefault('history', []).append({'at': now(), 'by': user['id'], 'text': text})

    class NewOrder(BaseModel):
        model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
        room: str = Field(min_length=1, max_length=120)
        value: int | None = Field(default=None, ge=0, le=100_000_000_000)  # paise
        deliverTogether: bool = True

    @app.get('/api/sales/ids/{deal_id}')
    def ids(deal_id: str, request: Request):
        """The lead's customer, all that customer's projects, and this project's orders (rooms)."""
        user, _ = access(request, deal=deal_id)
        with engine.connect() as db:
            payload = db.execute(select(state.c.payload).where(state.c.id == 1)).scalar() or {}
            return sales_ids.view(db, deal_id, (payload.get('sunroof') or {}).get('orders') or [], R.journey, own_only=bool(user.get('sm')))

    @app.post('/api/sales/orders/{deal_id}/add')
    def add_order(deal_id: str, body: NewOrder, request: Request):
        """Sales "Add an order" (owner, 9 Dec 2026): another room or area for the same project, even after earlier orders
        are in production: its own order and workflow under the project, the next order code, the Design Head told."""
        user, _ = access(request, change=True, deal=deal_id, sm_may=True)
        added = {}

        def op(data, root, db):
            # The codes are made in the save's own transaction (a refused save leaves nothing behind); a deal missing from
            # the mirror is known by its order's client, as in the backfill.
            deal = db.execute(text("select data from zoho_records where module = 'Deals' and id = :i"), {'i': deal_id}).scalar() \
                or {'Deal_Name': root.get('client'), 'Mobile': root.get('phone'), 'Email': root.get('email')}
            customer, project = sales_ids.codes_for(db, deal_id, deal)
            orders = data.setdefault('orders', [])
            sales_ids.apply_codes(root, orders, customer, project)
            try:
                area = R.new_area(root, orders, body.room, [{'code': 'Sunrooof', 'quantity': 1}], body.value, body.deliverTogether, now(),
                                  sales_ids.next_order_code(root, orders))
            except ValueError as error:
                raise HTTPException(422, str(error)) from None
            orders.append(area)
            history(area, user, 'Order added by Sales under %s: %s' % (project, body.room))
            history(root, user, 'Order added: %s %s' % (area['orderCode'], body.room))
            data.setdefault('notifications', []).append({'id': str(uuid4()), 'to': 'dept:design-head', 'orderId': area['id'], 'reference': area['reference'],
                                                        'text': 'New order for %s: %s (%s)' % (root.get('client'), body.room, area['orderCode']), 'at': now(), 'read': False})
            added.update(area)

        write(deal_id, user, op, after=lambda db, o: changes.log(db, user['id'], 'Order added', '%s %s' % (added['orderCode'], body.room), None, deal_id))
        return {'ok': True, 'order': added['orderCode']}

    @app.get('/api/sales/zoho-sync/{deal_id}')
    def zoho_sync(deal_id: str, request: Request):
        """What became of this deal's changes for Zoho: queued, sent (Zoho confirmed), failed and retrying, or waiting
        for a check. A sales manager sees only their own deals."""
        access(request, deal=deal_id)
        return zoho_push.deal_status(engine, deal_id)

    @app.get('/api/sales/orders/{deal_id}/money')
    def money(deal_id: str, request: Request):
        user, can = access(request, deal=deal_id)
        # The Sales Head edits; a sales manager may add a payment on their own deal (the Sales Head then approves it).
        return dict(money_view(read(deal_id)), canEdit=can, canAdd=can or bool(user.get('sm')))

    @app.post('/api/sales/orders/{deal_id}/money')
    def set_money(deal_id: str, body: Money, request: Request):
        user, _ = access(request, change=True)

        def op(data, o, _db):
            locked = split_lock(o)
            if locked:
                raise HTTPException(422, locked)
            new = {k: v for k, v in body.model_dump().items() if v is not None and v != o.get(k)}
            if not new:
                raise HTTPException(422, 'Nothing changed.')
            bank[:] = [(R.split(o) or {}).get('bank')]
            o.update(new)
            s = R.split(o)
            if s:
                o['value'] = s['total']
            history(o, user, 'Money set by Sales: ' + ', '.join(new))
        bank = [None]

        def after(db, o):  # Zoho gets the bank part only, and only when it changed (a free-accessories change leaves it)
            if (R.split(o) or {}).get('bank') != bank[0]:
                zoho_push.queue_order_amount(db, o, user['id'])
        out = write(deal_id, user, op, after=after)
        zoho_push.kick(engine, deal_id)  # the split may be what makes this deal's writeback go now
        return out

    @app.post('/api/sales/orders/{deal_id}/payments')
    def add_payment(deal_id: str, body: Payment, request: Request):
        user, _ = access(request, change=True, deal=deal_id, sm_may=True)

        def op(data, o, _db):
            problem = check_payment(o, body.model_dump())
            if problem:
                raise HTTPException(422, problem)
            r = {'id': str(uuid4()), 'amount': body.amount, 'milestone': body.share, 'reference': body.reference, 'date': body.date,
                 'destination': 'management' if body.kind == 'md' else 'bank', 'mode': body.mode, 'note': body.note,
                 'status': 'requested', 'submittedAt': now(), 'submittedBy': user['id'], 'source': 'sales'}
            o.setdefault('receipts', []).append(r)
            rupees = '₹{:,.0f}'.format(body.amount / 100)
            history(o, user, 'Payment added by Sales: %s (%s, %s share)' % (rupees, 'management' if body.kind == 'md' else 'bank', body.share))
            notes = data.setdefault('notifications', [])
            notes.append({'id': str(uuid4()), 'to': 'dept:accounts', 'orderId': o['id'], 'reference': o.get('reference'),
                          'text': 'New payment from Sales: %s on %s (%s). Waiting for the Sales Head, then you' % (rupees, o.get('client'), body.reference),
                          'at': now(), 'read': False})
            del notes[:-1000]
        return write(deal_id, user, op)

    @app.post('/api/sales/orders/{deal_id}/payments/{receipt_id}/approve')
    def approve(deal_id: str, receipt_id: str, body: Approval, request: Request):
        user, _ = access(request, change=True)

        def op(data, o, _db):
            r = next((x for x in o.get('receipts', []) if x.get('id') == receipt_id), None)
            if not r or r.get('source') != 'sales':
                raise HTTPException(404, 'No such payment from Sales on this order.')  # Design's payments go straight to Accounts
            if r.get('status') != 'requested' or r.get('smApproved') is not None:
                raise HTTPException(422, 'This payment has already been decided. Refresh to see the decision.')
            if not body.approve and not body.reason:
                raise HTTPException(422, 'Give the reason for rejecting it.')
            r.update(smApproved=body.approve, smBy=user['id'], smAt=now(), smReason=body.reason)
            if not body.approve:
                r.update(status='rejected', reason=body.reason, reviewedAt=now(), reviewedBy=user['id'])
            history(o, user, 'Payment %s %s by the Sales Head%s' % (r.get('reference'), 'approved' if body.approve else 'rejected',
                                                                     '' if body.approve else ': ' + body.reason))
        return write(deal_id, user, op)

    @app.get('/api/sales/orders/{deal_id}/pi')
    def proforma(deal_id: str, request: Request, share: str = 'Booking'):
        access(request, deal=deal_id)
        o = read(deal_id)
        try:
            return pi(o, share)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
