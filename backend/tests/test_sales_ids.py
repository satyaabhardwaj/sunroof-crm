"""Customer → Project → Order (backend/sales_ids.py): one customer per client, one project per deal, an order per room,
codes that never change once given."""
import uuid

import pytest
from sqlalchemy import text

from backend import sales_ids as I
from backend import sunroof_rules as R


def test_a_mobile_is_the_same_client_however_it_is_written():
    assert I.mobile_key('+91 98765-43210') == I.mobile_key('098765 43210') == '9876543210'
    assert I.mobile_key('12345') is None and I.mobile_key(None) is None


def test_orders_are_numbered_in_their_project_and_keep_their_codes():
    root = {'id': 'r', 'reference': 'SR-0001', 'stage': 'assignment', 'client': 'Vikas Jain'}
    orders = [root]
    assert I.apply_codes(root, orders, 'C-0012', 'C-0012-P1')
    assert root['orderCode'] == 'C-0012-P1-O1'
    room = R.new_area(root, orders, 'Daughter\'s bedroom', [], 250000_00, True, 'now', I.next_order_code(root, orders))
    orders.append(room)
    assert (room['orderCode'], room['reference'], room['projectId'], room['customerId'], room['parentId']) == ('C-0012-P1-O2', 'SR-0001/2', 'C-0012-P1', 'C-0012', 'r')
    assert not I.apply_codes(root, orders, 'C-0012', 'C-0012-P1')  # nothing left to number: codes are kept
    assert not I.apply_codes(root, orders, 'C-0012', 'C-0012-P9')  # an order with its code keeps its project too
    assert root['projectId'] == room['projectId'] == 'C-0012-P1'
    root['stage'] = 'dispatched'
    with pytest.raises(ValueError):
        R.new_area(root, orders, 'Kitchen', [], None, True, 'now')


@pytest.fixture
def db():
    from sqlalchemy import create_engine
    from backend.zoho_mirror import database_url
    try:
        conn = create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1)).connect()
        conn.execute(text('select 1 from crm_projects limit 1'))
        conn.rollback()
    except Exception:
        pytest.skip('needs the local database with migration 0022')
    tx = conn.begin()
    yield conn
    tx.rollback()
    conn.close()


def test_one_client_two_sites_is_one_customer_two_projects(db):
    phone = '9' + str(uuid.uuid4().int)[:9]
    home, office = 'idtest' + uuid.uuid4().hex[:8], 'idtest' + uuid.uuid4().hex[:8]
    c1, p1 = I.codes_for(db, home, {'Deal_Name': 'Vikas Jain home', 'Mobile': '+91 ' + phone})
    c2, p2 = I.codes_for(db, office, {'Deal_Name': 'Vikas Jain office', 'Mobile': '0' + phone})
    assert c1 == c2 and p1 == c1 + '-P1' and p2 == c1 + '-P2'
    assert I.codes_for(db, home, {}) == (c1, p1)  # the same deal: the same project, always
    other, _ = I.codes_for(db, 'idtest' + uuid.uuid4().hex[:8], {'Deal_Name': 'Someone else', 'Mobile': '8' + str(uuid.uuid4().int)[:9]})
    assert other != c1
