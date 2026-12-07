"""SM incentive slabs and payout (sales_sheet.json → incentive)."""
from backend import sales_incentive as I


def test_slabs_follow_the_sheet():
    assert I.rate_for(49.9) is None
    assert I.rate_for(50) == (50, 1.0)
    assert I.rate_for(59.9) == (50, 1.0)
    assert I.rate_for(75) == (70, 1.6)
    assert I.rate_for(99.9) == (90, 2.2)
    assert I.rate_for(130) == (100, 2.5)


def test_half_paid_at_half_collected_all_at_full():
    assert I.payout_share(10) == 0
    assert I.payout_share(50) == 50
    assert I.payout_share(99) == 50
    assert I.payout_share(100) == 100


def test_sheet_example_40_lakh_of_80():
    # Target 80 lakh, achieved 40 lakh (50%) -> 1% = 40,000; half collected -> 20,000 now.
    floor, rate = I.rate_for(40_00_000 / 80_00_000 * 100)
    assert 40_00_000 * rate / 100 == 40_000
    assert 40_000 * I.payout_share(50) / 100 == 20_000


def test_closure_week_month():
    assert I.week_month('FY26/27 Q3 Week 7 (November)') == '2026-11'
    assert I.week_month('FY26/27 Q4 Week 2 (January)') == '2027-01'
    assert I.week_month('') is None
