"""What Zoho's blueprint asks on a lead's stage move (backend/stage_form.py), checked before it is queued for Zoho."""
import pytest
from fastapi import HTTPException

from backend import stage_form as S
from backend import zoho_push as P


def test_the_saved_catalogue_comes_from_zoho():
    cat = S.catalogue()
    assert [f['api'] for f in cat['Stalled']['fields']] == ['Follow_Up_Date_Time']
    assert {'Dead_Reason', S.NOTES} <= {f['api'] for f in cat['Lost']['fields']}
    assert cat['Payment Awaited']['zohoScreen'] and not cat['Payment Awaited']['fields']


def test_shape_keeps_zohos_questions_and_drops_none():
    t = {'next_field_value': 'Lost', 'name': 'Not Interested', 'fields': [
        {'api_name': 'Dead_Reason', 'display_label': 'Dead Reason', 'data_type': 'picklist', '$optional': False,
         'pick_list_values': [{'display_value': '-None-'}, {'display_value': 'DND'}]},
        {'data_type': 'notes', 'mandatory': True}]}
    out = S.shape([t])['Lost']
    assert out['fields'][0] == {'api': 'Dead_Reason', 'label': 'Dead Reason', 'type': 'picklist', 'required': True, 'options': ['DND']}
    assert out['fields'][1]['api'] == S.NOTES and not out['zohoScreen']
    assert S.shape([{'next_field_value': 'Raw Quote', 'fields': [{'data_type': 'widget'}]}])['Raw Quote'] == {'fields': [], 'zohoScreen': True, 'action': None}


def test_every_move_needs_a_note_and_the_owners_must_fill():
    """Owner, 8 Dec 2026: a note on every move; Stalled also needs the follow-up."""
    with pytest.raises(HTTPException) as e:
        S.check('Stalled', {})
    assert 'Follow Up Date/Time' in e.value.detail and 'Notes' in e.value.detail
    fields, note = S.check('Stalled', {'Follow_Up_Date_Time': '2026-12-10T11:00', S.NOTES: 'Call after Diwali'})
    assert fields == {'Follow_Up_Date_Time': '2026-12-10T11:00:00+05:30'} and note == 'Call after Diwali'


def test_price_discussion_asks_the_owners_three_and_sets_tax_for_an_indian_number():
    indian = {'Mobile': '+91 98100 12345'}
    spec = S.form('Price Discussion', indian)
    must = {f['api'] for f in spec['fields'] if f['required']}
    assert must == {'Discount', 'Follow_Up_Date_Time', S.NOTES}
    assert spec['auto'] == {'Tax_Type': 'TAX@18'} and 'Tax_Type' not in {f['api'] for f in spec['fields']}
    fields, _ = S.check('Price Discussion', {'Discount': '15', 'Follow_Up_Date_Time': '2026-12-10T11:00', S.NOTES: 'At 15%'}, indian)
    assert fields['Tax_Type'] == 'TAX@18' and fields['Discount'] == 15


def test_a_number_outside_india_is_asked_its_tax():
    spec = S.form('Price Discussion', {'Mobile': '971506874844'})
    tax = next(f for f in spec['fields'] if f['api'] == 'Tax_Type')
    assert tax['required'] and spec['auto'] == {}


def test_design_discussion_drops_the_disposition():
    apis = {f['api'] for f in S.form('Design Discussion')['fields']}
    assert 'Opportunity_Disposition' not in apis and {'Follow_Up_Date_Time', S.NOTES} <= apis


def test_indian_numbers():
    assert S.indian('919850844414') and S.indian('+91-98100-12345') and S.indian('9810012345')
    assert not S.indian('971506874844') and not S.indian('12345') and not S.indian(None)


def test_check_refuses_what_zoho_would_refuse():
    lost = {'Dead_Reason': 'DND', S.NOTES: 'Asked not to call'}  # the disposition is optional now
    fields, note = S.check('Lost', lost)
    assert note == 'Asked not to call' and S.NOTES not in fields
    for bad in ({'Dead_Reason': 'Because'}, {'Surprise': 'x'}):
        with pytest.raises(HTTPException):
            S.check('Lost', dict(lost, **bad))
    with pytest.raises(HTTPException):
        S.check('Design Discussion', {'Closing_Date': 'soon', 'Follow_Up_Date_Time': '2026-12-10T11:00', S.NOTES: 'x'})


def test_a_move_zoho_asks_nothing_on_still_takes_a_note():
    assert S.check('Qualified Lead', {S.NOTES: 'Back to new'}) == ({}, 'Back to new')
    with pytest.raises(HTTPException):
        S.check('Qualified Lead', None)


def test_a_note_on_a_crm_made_deal_waits_for_its_link():
    q = {'zoho_id': None, 'payload': {'Note_Content': 'x', 'Parent_Id': {'module': {'api_name': 'Deals'}, 'id': 'crm-1'}}}
    assert P.waits_for_deal(q)
    assert not P.waits_for_deal({'zoho_id': None, 'payload': {'Parent_Id': {'id': '123'}}})


def test_the_form_does_not_start_from_a_past_follow_up_or_a_zero():
    follow = {'api': 'Follow_Up_Date_Time', 'type': 'datetime'}
    assert not S.worth_prefilling(follow, '2020-01-01T10:00:00+05:30')
    assert S.worth_prefilling(follow, '2099-01-01T10:00:00+05:30')
    assert not S.worth_prefilling({'api': 'Discount', 'type': 'double'}, 0)
    assert S.worth_prefilling({'api': 'Tax_Type', 'type': 'picklist'}, 'TAX@18')
    assert not S.worth_prefilling({'api': S.NOTES, 'type': 'notes'}, 'old note')


def test_a_quote_room_on_a_crm_made_deal_waits_for_its_link():
    assert P.waits_for_deal({'zoho_id': None, 'payload': {'Name': 'Area 1', 'Opportunity': {'id': 'crm-1'}}})


def test_a_follow_up_goes_to_zoho_with_indias_offset():
    assert S.zoho_datetime('2026-12-10T11:00', 'Follow-up') == '2026-12-10T11:00:00+05:30'
    with pytest.raises(HTTPException):
        S.zoho_datetime('tomorrow', 'Follow-up')
