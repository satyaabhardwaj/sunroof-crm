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


def test_check_needs_what_zoho_needs():
    with pytest.raises(HTTPException) as e:
        S.check('Stalled', {})
    assert 'Follow Up Date/Time' in e.value.detail
    fields, note = S.check('Stalled', {'Follow_Up_Date_Time': '2026-12-10T11:00'})
    assert fields == {'Follow_Up_Date_Time': '2026-12-10T11:00:00+05:30'} and note is None


def test_check_refuses_what_zoho_would_refuse():
    lost = {'Opportunity_Disposition': 'Not Interested', 'Dead_Reason': 'DND', S.NOTES: 'Asked not to call'}
    fields, note = S.check('Lost', lost)
    assert note == 'Asked not to call' and S.NOTES not in fields
    for bad in ({'Dead_Reason': 'Because'}, {'Surprise': 'x'}):
        with pytest.raises(HTTPException):
            S.check('Lost', dict(lost, **bad))
    with pytest.raises(HTTPException):
        S.check('Design Discussion', {'Opportunity_Disposition': 'Stalled', 'Closing_Date': 'soon', 'Follow_Up_Date_Time': '2026-12-10T11:00'})


def test_a_move_zoho_asks_nothing_on_takes_no_answers():
    assert S.check('Qualified Lead', None) == ({}, None)


def test_a_note_on_a_crm_made_deal_waits_for_its_link():
    q = {'zoho_id': None, 'payload': {'Note_Content': 'x', 'Parent_Id': {'module': {'api_name': 'Deals'}, 'id': 'crm-1'}}}
    assert P.waits_for_deal(q)
    assert not P.waits_for_deal({'zoho_id': None, 'payload': {'Parent_Id': {'id': '123'}}})
