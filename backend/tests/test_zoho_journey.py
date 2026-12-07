"""Shaping a deal's Zoho journey (no network)."""
from datetime import datetime, timezone

from backend import zoho_journey as J


def test_history_oldest_first_with_days():
    rows = [{'Stage': 'Closed', 'Modified_Time': '2026-11-10T10:00:00+05:30', 'Modified_By': {'name': 'A'}},
            {'Stage': 'Payment Awaited', 'Modified_Time': '2026-11-03T10:00:00+05:30', 'Modified_By': {'name': 'B'}}]
    out = J.shape_history(rows, now=datetime(2026, 11, 12, 4, 30, tzinfo=timezone.utc))
    assert [h['stage'] for h in out] == ['Payment Awaited', 'Closed']
    assert out[0]['days'] == 7.0 and out[0]['by'] == 'B'
    assert out[1]['days'] == 2.0 and out[1]['now']
    assert out[0]['group'] == 'Payment Awaited' and out[1]['group'] == 'Closed'


def test_blueprint_moves():
    payload = {'blueprint': {'process_info': {'name': 'Deal Stage Wise', 'field_value': 'Price Discussion'},
                             'transitions': [{'name': 'Payment Awaited', 'next_field_value': 'Payment Awaited', 'fields': [{'display_label': 'Amount', 'data_type': 'currency'}]},
                                             {'name': 'Closure', 'next_field_value': 'Closed', 'fields': [{'data_type': 'widget'}]}]}}
    bp = J.shape_blueprint(payload)
    assert bp['current'] == 'Price Discussion'
    assert bp['transitions'][0]['fields'] == ['Amount']
    assert bp['transitions'][1]['needs'] == ['widget']


def test_stage_map_orders_from_the_start_and_marks_the_path():
    t = [{'from': 'New', 'to': 'Design Discussion'}, {'from': 'Design Discussion', 'to': 'Price Discussion'},
         {'from': 'Price Discussion', 'to': 'Lost'}, {'from': 'Design Discussion', 'to': 'Lost'}]
    m = J.stage_map(t, {'New', 'Design Discussion', 'Odd'}, 'Design Discussion')
    assert [s['stage'] for s in m] == ['New', 'Design Discussion', 'Price Discussion', 'Lost', 'Odd']
    assert m[1]['current'] and m[0]['visited'] and not m[2]['visited']


def test_activity_newest_first_and_payments_summed():
    acts = J.shape_activity([('Calls', {'Call_Start_Time': '2026-11-01T10:00', 'Subject': 'Call', 'Call_Type': 'Outbound'}),
                             ('Tasks', {'Due_Date': '2026-11-05', 'Subject': 'Follow up', 'Status': 'Not Started'})])
    assert [a['kind'] for a in acts] == ['task', 'call']
    pay = J.shape_payments([{'Milestone_Number': 'Order Booking Amount', 'Final_Amount': 100, 'Amount_Received': 100, 'Payment_Status': 'Paid/Confirmed', 'Serial_Number': 1},
                            {'Milestone_Number': 'Before Production', 'Final_Amount': 200, 'Payment_Status': 'Unpaid', 'Serial_Number': 2}])
    assert pay['owed'] == 300 and pay['received'] == 100 and pay['items'][0]['name'] == 'Order Booking Amount'


def test_saved_blueprint_is_readable():
    assert any(t['to'] == 'Closure' for t in J.blueprint_transitions())
