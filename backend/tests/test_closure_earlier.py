"""The closure form starts from everything already entered on the lead (sales_sheet.earlier_values), and asks no TDS."""
from backend import sales_sheet as S


def test_no_tds_in_the_closure_form():
    assert 'TDS' not in S.closure_fields()


def test_the_closure_form_starts_from_the_deal_the_quote_the_value_and_the_plan():
    deal = {'Deal_Name': 'satya', 'Mobile': '9876543210', 'Shipping_Address_City': 'Delhi', 'Region': 'Delhi NCR',
            'Layout_Link': 'https://example.com/plan', 'Architect_Refferal': {'id': '887064000001234567', 'name': 'A. Rao'}}
    quote = {'rooms': [{'style': 'Classical White'}, {'style': 'Fluted Minimalist Grey'}],
             'totals': {'beforeTax': 500000, 'afterDiscount': 450000, 'transport': 50000, 'gstPct': 18}}
    v = S.earlier_values(deal, quote)
    assert v['Name'] == 'satya' and v['Mobile'] == '9876543210' and v['Billing_Address_City'] == 'Delhi' and v['Region'] == 'Delhi NCR'
    assert v['Billing_Name'] == 'satya' and v['Quotation_Link'] == 'https://example.com/plan'
    assert v['Architect_Refferal'] == '887064000001234567' and v['Architect'] == 'A. Rao' and v['Architect_Involved'] == 'Yes'
    assert v['Product_Names'] == ['Classical', 'Minimilist']
    assert v['Order_Amount'] == 450000 and v['Details_Offer_Price'] == 500000 and v['Details_Discount'] == 50000
    assert v['Details_Final_Price'] == 450000 and v['Freight'] == 50000 and v['Details_GST'] == 0  # no Tax chosen yet: no GST
    # The value the Sales Head set on the sheet beats the quote; the Payment Awaited plan beats both.
    assert S.earlier_values(deal, quote, mark=480000)['Order_Amount'] == 480000
    plan = {'plan': '50 · 50', 'value': 470000, 'managementDiscount': 20000, 'accessoriesPct': 6}
    p = S.earlier_values(deal, quote, plan, mark=480000)
    assert p['Order_Amount'] == 470000 and p['Selected_Milestone'] == '50 · 50' and p['Management_Discount'] == 20000 and p['Accessories'] == 6
    assert p['Details_Discount'] == 30000 and p['Details_Reqd_Dispatch'] == 0  # 50 · 50: nothing left for dispatch


def test_nothing_entered_gives_only_what_the_deal_has():
    assert S.earlier_values({'Deal_Name': 'x'}) == {'Name': 'x', 'Billing_Name': 'x'}


def test_the_price_breakdown_is_worked_out_as_the_form_shows_it():
    # Same example as src/lib/__tests__/closure-money.test.ts.
    f = {'Details_Offer_Price': 500000, 'Order_Amount': 450000, 'Management_Discount': 50000, 'Tax_Type': 'TAX@18', 'Selected_Milestone': '25 · 25 · 25 · 25'}
    assert S.money_flow(f) == {'Details_Final_Price': 450000, 'Details_Discount': 50000, 'Details_GST': 72000,
                               'Details_Prod_Payment': 118000, 'Details_Reqd_Dispatch': 236000}
    assert S.money_flow({'Order_Amount': 100000, 'Tax_Type': 'No Tax'})['Details_GST'] == 0
    assert all(S.closure_fields()[k].get('auto') for k in S.money_flow(f))
