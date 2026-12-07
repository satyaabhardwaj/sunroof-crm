"""CRM-CLAUDE's money split and the plan ledger (sunroof_rules.split / ledger)."""
from backend import sunroof_rules as R


def test_split_matches_the_accounts_sheet():
    # OBV 10 lakh, 70% through the bank, 10% free accessories on the management part, 2% success fees.
    order = {'obv': 10_00_000_00, 'bankPct': 70, 'faPct': 10, 'archPct': 2}
    s = R.split(order)
    assert s['bankBase'] == 7_00_000_00
    assert s['gst'] == 1_26_000_00          # 18% on the bank part only
    assert s['bank'] == 8_26_000_00
    assert s['managementDiscount'] == 3_00_000_00
    assert s['freeAccessories'] == 30_000_00
    assert s['management'] == 3_30_000_00
    assert s['total'] == 11_56_000_00
    assert s['successFees'] == 20_000_00
    assert s['net'] == 11_56_000_00 - 1_26_000_00 - 20_000_00


def test_split_needs_obv_and_bank_pct():
    assert R.split({'obv': 100}) is None
    assert R.split({'bankPct': 50}) is None


def test_ledger_fills_shares_in_order_and_adds_up():
    order = {'value': 10_00_000_01, 'plan': 'SM', 'receipts': [{'amount': 6_00_000_00, 'status': 'confirmed', 'milestone': 'production'}]}
    rows = R.ledger(order)
    assert [r['name'] for r in rows] == ['Booking', 'Production', 'PDI']
    assert sum(r['amount'] for r in rows) == order['value']
    assert rows[0]['due'] == 0 and rows[1]['paid'] == 1_00_000_00 and rows[2]['paid'] == 0
