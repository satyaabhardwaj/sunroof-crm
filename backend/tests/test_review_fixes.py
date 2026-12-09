"""Regression tests for the gstack review of 8 Dec 2026: each one failed (or was unguarded) before its fix."""
import json
import urllib.error

import pytest
from fastapi import HTTPException
from sqlalchemy import select, update

from backend import sales_payments as S
from backend import zoho_push as P
from backend.models import state
from backend.sales_sheet import sheet_amount
from backend.tests.test_api import api, sign_in  # noqa: F401  (fixture)
from backend.tests.test_sunroof import post, prepare


# ---- a typed "nan" used to be stored and then broke GET /api/sales/sheet for everyone

@pytest.mark.parametrize('typed', ['nan', 'NaN', 'inf', '-inf', '-5', '1e12'])
def test_sheet_value_refuses_nan_inf_negative(typed):
    with pytest.raises(HTTPException) as e:
        sheet_amount(typed)
    assert e.value.status_code == 422


def test_sheet_value_reads_rupees():
    assert sheet_amount('₹1,50,000') == 150000.0
    assert sheet_amount('0') == 0.0


# ---- Sales may not rewrite money Accounts owns

def test_split_locked_for_zoho_orders_and_after_a_confirmed_payment():
    assert S.split_lock({'source': 'zoho', 'receipts': []})
    assert S.split_lock({'source': 'crm-closure', 'receipts': [{'status': 'confirmed'}]})
    assert S.split_lock({'source': 'crm-closure', 'receipts': [{'status': 'requested'}]}) is None


# ---- Accounts confirms a Sales payment only after the Sales Head approved it

def test_accounts_cannot_confirm_a_sales_payment_the_sales_head_has_not_approved(api):  # noqa: F811
    c = prepare(api)
    _, engine, _ = api

    def put_receipt(sm_approved):
        with engine.begin() as db:
            payload = db.scalar(select(state.c.payload))
            o = next(x for x in payload['sunroof']['orders'] if x['id'] == 'one')
            o['receipts'] = [{'id': 'r1', 'amount': 40000, 'milestone': 'production', 'reference': 'SALES-1', 'status': 'requested',
                              'destination': 'bank', 'source': 'sales', 'smApproved': sm_approved, 'submittedAt': '2026-12-08T00:00:00Z'}]
            db.execute(update(state).values(payload=payload))

    put_receipt(None)
    sign_in(c, 'accounts')
    refused = post(c, 'orders/one/receipts/r1/review', approve=True)
    assert refused.status_code == 422 and 'Sales Head' in refused.text
    put_receipt(True)
    assert post(c, 'orders/one/receipts/r1/review', approve=True).status_code == 200


# ---- live send: a network error or a short answer must not leave rows queued (they would be sent twice)

class FakeZoho:
    base = 'https://zoho.invalid/crm/v8/'
    config = {}

    class c:
        @staticmethod
        def access_token(_):
            return 'token'


def requests(n):
    return [{'module': 'Orders_V2', 'action': 'create', 'zoho_id': None, 'payload': {'Name': str(i)}, 'ids': [i]} for i in range(n)]


def test_send_marks_failed_on_a_network_error(monkeypatch):
    import backend.zoho_mirror as M
    monkeypatch.setattr(M, 'Zoho', FakeZoho)

    def boom(*a, **k):
        raise urllib.error.URLError('timed out')
    monkeypatch.setattr('urllib.request.urlopen', boom)
    out = P.send(requests(3))
    # No answer on a create: 'unknown' (Zoho may have made it), never sent again before the mirror is checked.
    assert {k: v[0] for k, v in out.items()} == {0: 'unknown', 1: 'unknown', 2: 'unknown'}
    assert P.outcome('update', out[0][1]) == 'retry'  # the same values again are harmless for an update


def test_send_answers_every_row_even_when_zoho_answers_short(monkeypatch):
    import backend.zoho_mirror as M
    monkeypatch.setattr(M, 'Zoho', FakeZoho)

    class Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self, *a):
            return json.dumps({'data': [{'status': 'success', 'details': {'id': '9'}}]}).encode()
    monkeypatch.setattr('urllib.request.urlopen', lambda *a, **k: Resp())
    out = P.send(requests(3))
    assert set(out) == {0, 1, 2}
    assert out[0][0] == 'sent' and out[1][0] == 'failed' and out[2][0] == 'failed'
