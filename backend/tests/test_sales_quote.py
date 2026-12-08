"""The lead's own stage forms (backend/sales_quote.py), the closure form's split and the sales pages' stage (8 Dec 2026)."""
import pytest
from fastapi import HTTPException

from backend import sales_quote as Q
from backend import sales_sheet as SS

CFG = Q.config()


def room(style='Fluted Minimalist Bronze', consoles=6, name='Dining Area'):
    return {'room': name, 'floor': 'Fifth Floor', 'style': style, 'consoles': consoles}


def test_a_quote_matches_zohos_own_qualification_figures():
    """Zoho's record for 6 consoles at ₹49,500: consoles 2,97,000 + remote 11,000 + transport 50,000 = 3,58,000; with 18% GST 4,22,440."""
    t = Q.with_discount(Q.quote_totals([room()], CFG, indian=True), 0)
    assert (t['consoleCost'], t['remoteCost'], t['transport'], t['beforeTax']) == (297000, 11000, 50000, 358000)
    assert t['total'] == 422440


def test_transport_grows_past_the_base_consoles_and_each_room_has_a_remote():
    t = Q.quote_totals([room(consoles=10), room(consoles=10, name='Kitchen')], CFG, indian=True)
    p = CFG['pricing']
    assert t['transport'] == p['transportBase'] + (20 - p['transportBaseConsoles']) * p['transportPerExtraConsole']
    assert t['remotes'] == 2


def test_no_tax_for_a_client_outside_india_and_the_exceptional_discount_comes_before_tax():
    t = Q.with_discount(Q.quote_totals([room()], CFG, indian=False), 10)
    assert t['gstPct'] == 0 and t['afterDiscount'] == 358000 * 0.9 and t['total'] == t['afterDiscount']


def test_every_design_style_has_zohos_rate():
    assert CFG['styles']['Classical White'] == 49000 and CFG['styles']['French Window White'] == 60500
    assert all(isinstance(v, int) and v > 0 for v in CFG['styles'].values())


def test_the_payment_plan_shares_the_bank_part_and_puts_the_management_part_first():
    """Zoho's milestone form: ₹30,000 management discount + 6% accessories = ₹31,800 on the first milestone."""
    out = Q.plan_breakdown(1060000, '25 · 25 · 25 · 25', 30000, 6, CFG, indian=True)
    assert out['managementTotal'] == 31800 and out['bankWithGst'] == 1030000 * 1.18
    assert [m['pct'] for m in out['milestones']] == [25, 25, 25, 25]
    assert out['milestones'][0]['management'] == 31800 and all(m['management'] == 0 for m in out['milestones'][1:])
    assert out['milestones'][0]['name'] == CFG['milestones'][0]
    assert round(sum(m['bank'] for m in out['milestones']), 2) == out['bankWithGst']


def test_a_plan_that_does_not_add_up_is_refused():
    with pytest.raises(HTTPException):
        Q.plan_breakdown(100000, '50 · 40', 0, 6, CFG, indian=True)


def test_floors_in_building_order():
    floors = ['First Floor', 'Basement', 'Ground Floor', 'Basement Level 2', 'Others', 'Tenth Floor', 'Basement Level 1']
    assert sorted(floors, key=Q.floor_order) == ['Basement Level 2', 'Basement Level 1', 'Basement', 'Ground Floor', 'First Floor', 'Tenth Floor', 'Others']


def test_the_sales_pages_show_raw_quote_on_its_own_and_the_master_sheet_does_not():
    assert SS.page_stage('Validate Quote by SM') == 'Raw Quote' and SS.page_stage('Ringing No Response') == 'Stalled'
    assert 'Raw Quote' not in SS.sheet_choices() and 'Design Discussion' in SS.sheet_choices()
    assert SS.CFG['stageChoices'][:3] == ['New', 'Raw Quote', 'Design Discussion']
    assert all(s in SS.CFG['stageTones'] for s in SS.CFG['stageChoices'])


def test_the_closure_form_has_no_full_or_split_and_asks_zohos_closure_needs():
    keys = SS.closure_fields()
    assert 'Order_Type' not in keys
    for k in ('Order_Type_Customer_Type', 'Billing_Address_City', 'Expected_Rafter_Installation_Date', 'Express_delivery_needed'):
        assert keys[k].get('required'), k
    assert set(SS.CLOSURE['dealFields']) <= set(keys) and set(SS.CLOSURE['crmOnly']) <= set(keys)


def test_booking_money_becomes_the_first_payment_pdc_as_management_money():
    f = {'Details_Advance_Paid': 50000.0, 'Booking_Payment_Date': '2026-12-08', 'Booking_Payment_Mode': 'PDC', 'Booking_Payment_Reference': 'R1'}
    r = SS.booking_receipt(f, 'u1', '2026-12-08T10:00:00+00:00')
    assert r['amount'] == 5000000 and r['destination'] == 'management' and r['milestone'] == 'booking' and r['status'] == 'requested'
    assert SS.booking_receipt(dict(f, Booking_Payment_Mode='UPI'), 'u1', 'now')['destination'] == 'bank'
    assert SS.booking_receipt({}, 'u1', 'now') is None
