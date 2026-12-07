"""What the CRM sends to Zoho (backend/zoho_push.py, 8 Dec 2026): bank money only, the right milestone, every 3 hours.
A stand-in database: no network, no real data."""
import json
import types
from datetime import datetime, timezone

from backend import zoho_push as P


class FakeDB:
    """Answers the milestone lookup with `milestones` and records every other statement (the mirror update, the outbox)."""

    def __init__(self, milestones=()):
        self.milestones = [types.SimpleNamespace(id=i, data=json.loads(json.dumps(d))) for i, d in milestones]  # a copy per test
        self.writes = []

    def execute(self, sql, params=None):
        q = str(sql)
        if q.startswith('select id, data from zoho_records'):
            return types.SimpleNamespace(fetchall=lambda: [m for m in self.milestones if m.data['Order_Name']['id'] == params['o']])
        self.writes.append((q, params))
        if 'update zoho_records' in q:  # the mirror keeps the new amount, as the real update does
            m = next(m for m in self.milestones if m.id == params['i'])
            m.data.update(json.loads(params['p']))
        return types.SimpleNamespace(rowcount=1)

    def queued(self):
        return [p for q, p in self.writes if q.lstrip().startswith('insert into zoho_outbox')]


ORDER = {'id': 'zoho-order-9', 'zohoId': '9'}
MILESTONES = [('m1', {'Order_Name': {'id': '9'}, 'Milestone_Number': 'Order Booking Amount', 'Amount_To_Be_Paid': 100000, 'Amount_Received': 0}),
              ('m2', {'Order_Name': {'id': '9'}, 'Milestone_Number': 'Before Production', 'Amount_To_Be_Paid': 50000, 'Amount_Received': 0})]


def receipt(**kw):
    return dict({'amount': 4000000, 'destination': 'bank', 'milestone': 'booking', 'date': '2026-12-08', 'reference': 'UTR1', 'mode': 'Cheque'}, **kw)


def test_management_money_is_never_sent():
    db = FakeDB(MILESTONES)
    assert P.queue_payment(db, ORDER, receipt(destination='management')) is None
    assert db.writes == []


def test_a_bank_payment_updates_its_milestone_and_two_add_up():
    db = FakeDB(MILESTONES)
    assert P.queue_payment(db, ORDER, receipt()) == 'm1'
    first = json.loads(db.queued()[0]['p'])
    assert first == {'Amount_Received': 40000.0, 'Payment_Status': 'Partially Confirmed', 'Confirmed_By_Accounts': True,
                     'Amount_Received_Date': '2026-12-08', 'Reference_No': 'UTR1', 'Mode_of_Payment': 'Cheque Deposit'}
    P.queue_payment(db, ORDER, receipt(amount=6000000, reference='UTR2'))
    second = json.loads(db.queued()[1]['p'])
    assert second['Amount_Received'] == 100000.0 and second['Payment_Status'] == 'Paid/Confirmed'


def test_no_zoho_order_or_no_matching_milestone_sends_nothing():
    assert P.queue_payment(FakeDB(MILESTONES), {'id': 'crm-deal-1', 'zohoId': None}, receipt()) is None
    assert P.queue_payment(FakeDB(MILESTONES), ORDER, receipt(milestone='dispatch')) is None


def test_the_closure_form_leaves_the_management_discount_out():
    assert P.closure_payload({'Name': 'X', 'Order_Amount': 100, 'Management_Discount': 5}) == {'Name': 'X', 'Order_Amount': 100}


def test_the_order_amount_sent_is_the_bank_part():
    db = FakeDB()
    order = {'id': 'zoho-order-9', 'zohoId': '9', 'obv': 1_00_000_00, 'bankPct': 50, 'faPct': 0, 'archPct': 0}
    assert P.queue_order_amount(db, order, 'acc') is True
    sent = json.loads(db.queued()[0]['p'])
    assert sent == {'Order_Amount': 59000.0}  # half of ₹1,00,000 in the bank + 18% GST on it; the management half stays here
    assert P.queue_order_amount(FakeDB(), dict(order, zohoId=None)) is False


def test_batches_fall_every_three_hours():
    now = datetime(2026, 12, 8, 4, 40, tzinfo=timezone.utc)  # 10:10 IST
    assert P.due_slot(datetime(2026, 12, 8, 2, 0, tzinfo=timezone.utc), now).hour == 9  # last batch 07:30 IST → the 09:00 slot is due
    assert P.due_slot(datetime(2026, 12, 8, 3, 35, tzinfo=timezone.utc), now) is None  # 09:05 IST already ran it


def test_an_imported_payment_confirms_its_own_milestone_without_adding_again():
    """Receipts the Zoho import made carry their milestone id and are already counted in Zoho (booking ones are filed
    under 'production' by the import, so the share must not decide the milestone)."""
    db = FakeDB(MILESTONES)
    db.milestones[0].data['Amount_Received'] = 40000
    assert P.queue_payment(db, ORDER, receipt(id='zoho-order-receipt-m1', milestone='production')) == 'm1'
    sent = json.loads(db.queued()[0]['p'])
    assert sent['Amount_Received'] == 40000.0 and sent['Confirmed_By_Accounts'] is True
