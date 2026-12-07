"""Sales payments (backend/sales_payments.py): CRM-CLAUDE's split, statuses, PI maths and validation. No database."""
from datetime import date, timedelta

import pytest

from backend import sales_payments as S


def order(**extra):
    o = {'id': 'crm-deal-1', 'reference': 'SR-0007', 'client': 'Test client', 'plan': 'SM',
         'obv': 10_00_000_00, 'bankPct': 70, 'faPct': 10, 'archPct': 0, 'value': 11_56_000_00, 'receipts': []}
    o.update(extra)
    return o


def test_status_follows_sales_head_then_accounts():
    assert S.status_of({'status': 'requested'}) == 'Requested'
    assert S.status_of({'status': 'requested', 'smApproved': True}) == 'Approved'
    assert S.status_of({'status': 'requested', 'smApproved': False}) == 'Rejected'
    assert S.status_of({'status': 'confirmed', 'smApproved': True}) == 'Confirmed'
    assert S.status_of({'status': 'rejected'}) == 'Rejected'


def test_received_splits_bank_and_management():
    o = order(receivedBeforeDesign=1_000_00, receipts=[
        {'amount': 5_00_000_00, 'status': 'confirmed', 'destination': 'bank'},
        {'amount': 1_00_000_00, 'status': 'confirmed', 'destination': 'management'},
        {'amount': 9_99_999_00, 'status': 'requested', 'destination': 'bank'}])
    assert S.received(o) == {'bank': 5_01_000_00, 'md': 1_00_000_00}


def test_share_pct_is_cumulative():
    assert S.share_pct('SM', 'Booking') == 50
    assert S.share_pct('SM', 'production') == 80
    assert S.share_pct('Founder', 'EHOD') == 100
    with pytest.raises(ValueError):
        S.share_pct('SM', 'EPT')


def test_pi_booking_share():
    o = order(receipts=[{'amount': 2_00_000_00, 'status': 'confirmed', 'destination': 'bank'}])
    p = S.pi(o, 'Booking', '2026-12-08')
    assert p['no'] == 'PI-0007-B-20261208'
    assert p['bank'] == 8_26_000_00 and p['gst'] == 1_26_000_00   # GST 18% on the bank part only
    assert p['due'] == 4_13_000_00                                 # 50% of the bank amount
    assert p['net'] == 2_13_000_00 and p['netBase'] + p['netGst'] == p['net']
    assert p['management'] == 3_30_000_00 and p['managementDue'] == 3_30_000_00


def test_pi_without_a_split_takes_all_through_the_bank():
    p = S.pi({'id': 'x', 'reference': 'SR-1', 'plan': 'SM', 'value': 1_18_000_00, 'receipts': []}, 'Booking', '2026-12-08')
    assert p['bank'] == 1_18_000_00 and p['bankBase'] == 1_00_000_00 and p['management'] == 0


def test_payment_validation():
    o = order(receipts=[{'reference': 'UTR1', 'status': 'requested'}, {'reference': 'UTR2', 'status': 'rejected'}])
    today = date.today().isoformat()
    assert S.check_payment(o, {'reference': 'utr1', 'date': today}) == 'This payment reference is already recorded.'
    assert S.check_payment(o, {'reference': 'UTR2', 'date': today}) == ''
    assert 'future' in S.check_payment(o, {'reference': 'N', 'date': (date.today() + timedelta(days=2)).isoformat()})
    assert S.check_payment(o, {'reference': 'N', 'date': '2026-02-31'}) == 'Enter a valid date received.'


def test_money_view_shows_dues():
    v = S.money_view(order(receipts=[{'id': 'r', 'amount': 1_00_000_00, 'status': 'confirmed', 'destination': 'management', 'milestone': 'booking'}]))
    assert v['due'] == {'bank': 8_26_000_00, 'md': 2_30_000_00}
    assert v['receipts'][0]['kind'] == 'md' and v['receipts'][0]['status'] == 'Confirmed'
