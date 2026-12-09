"""Customer → Project → Order (owner, 9 Dec 2026: "cust ID → project ID 1, project ID 2 → order ID 1, order ID 2").

A customer is one client, found again by their Zoho contact, then their mobile, then their email. A project is one site,
which is one Zoho Deal: a client with a home and an office has two. An order is one room or area of a project, the unit
the factory makes and ships; a project gains orders at any time (Sales "Add an order", Design "Add area"). Codes follow
sales_sheet.json → ids: C-0012, C-0012-P1, C-0012-P1-O2. Orders live in the workspace and carry customerId, projectId
and orderCode.

    python -m backend.sales_ids backfill     give every order that has a Zoho deal its customer, project and order code
"""
import json
import re
import sys
from pathlib import Path

from sqlalchemy import text

IDS = json.loads((Path(__file__).with_name('sales_sheet.json')).read_text(encoding='utf-8'))['ids']


def mobile_key(v):
    """The last ten digits of a phone number (+91 98… and 098… are the same client), or None."""
    digits = re.sub(r'\D', '', str(v or ''))
    return digits[-10:] if len(digits) >= 10 else None


def _contact_id(deal):
    c = deal.get('Contact_Name')
    return str(c['id']) if isinstance(c, dict) and c.get('id') else None


def _client_name(deal):
    c = deal.get('Contact_Name')
    return (c.get('name') if isinstance(c, dict) else None) or deal.get('Deal_Name') or 'Unnamed client'


def customer_for(db, deal):
    """The client's customer code: found by Zoho contact, mobile, then email; made with the next number otherwise."""
    contact, mobile, email = _contact_id(deal), mobile_key(deal.get('Mobile') or deal.get('Phone')), (deal.get('Email') or '').strip().lower() or None
    for sql, v in (('zoho_contact_id = :v', contact), ('mobile = :v', mobile), ('lower(email) = :v', email)):
        if v:
            code = db.execute(text('select code from crm_customers where ' + sql + ' order by n limit 1'), {'v': v}).scalar()
            if code:
                if contact:  # remember the Zoho contact for next time, if it was found another way
                    db.execute(text('update crm_customers set zoho_contact_id = :c where code = :code and zoho_contact_id is null'), {'c': contact, 'code': code})
                return code
    n = db.execute(text("select nextval('crm_customer_seq')")).scalar()
    code = IDS['customer'].format(n=n)
    db.execute(text('insert into crm_customers (code, n, name, mobile, email, zoho_contact_id) values (:code, :n, :name, :m, :e, :c)'),
               {'code': code, 'n': n, 'name': _client_name(deal), 'm': mobile, 'e': email, 'c': contact})
    return code


def project_for(db, deal_id, deal):
    """The deal's project code: one per deal, the customer's next project number when it is new."""
    code = db.execute(text('select code from crm_projects where deal_id = :d'), {'d': deal_id}).scalar()
    if code:
        return code
    customer = customer_for(db, deal)
    db.execute(text('select 1 from crm_customers where code = :c for update'), {'c': customer})  # one new project at a time per customer
    n = 1 + (db.execute(text('select coalesce(max(n), 0) from crm_projects where customer = :c'), {'c': customer}).scalar() or 0)
    code = IDS['project'].format(customer=customer, n=n)
    site = ', '.join(x for x in (deal.get('Shipping_Address_City') or deal.get('Mailing_City'), deal.get('Mailing_State')) if x) or None
    db.execute(text('insert into crm_projects (code, customer, n, deal_id, name, site) values (:code, :c, :n, :d, :name, :site)'),
               {'code': code, 'c': customer, 'n': n, 'd': deal_id, 'name': deal.get('Deal_Name') or code, 'site': site})
    return code


def order_n(code):
    m = re.search(r'(\d+)$', code or '')
    return int(m.group(1)) if m else 0


def next_order_code(root, orders):
    """The next order code in the root order's project (None while the project has no code)."""
    project = root.get('projectId')
    if not project:
        return None
    n = 1 + max([order_n(o.get('orderCode')) for o in orders if o.get('projectId') == project] or [0])
    return IDS['order'].format(project=project, n=n)


def codes_for(db, deal_id, deal):
    """(customer code, project code) of a deal, made when new."""
    project = project_for(db, deal_id, deal)
    return db.execute(text('select customer from crm_projects where code = :p'), {'p': project}).scalar(), project


def apply_codes(root, orders, customer, project, rev=None):
    """Give a project's orders their codes: the root order first (O1), then its rooms in the order they were added.
    Codes already given are kept. rev: the workspace revision to stamp on changed orders. Returns whether anything changed."""
    family = [root] + [o for o in orders if o.get('parentId') == root['id']]
    changed = []
    for o in family:
        if not o.get('orderCode') and (o.get('projectId') != project or o.get('customerId') != customer):
            o['projectId'], o['customerId'] = project, customer  # an order that has its code keeps it, and its project
            changed.append(o)
    for o in family:
        if not o.get('orderCode'):
            o['orderCode'] = next_order_code(root, orders)
            changed.append(o)
    if rev is not None:
        for o in changed:
            o['rev'] = rev
    return bool(changed)


def view(db, deal_id, orders, journey, own_only=False):
    """The customer, their projects and this project's orders, for the lead panel. own_only (a sales manager): only the
    projects on leads owned by the same sales manager, so nobody learns of another's lead."""
    project = db.execute(text('select p.code, p.customer, p.name, p.site from crm_projects p where p.deal_id = :d'), {'d': deal_id}).first()
    if not project:
        return {'customer': None, 'projects': [], 'orders': []}
    customer = db.execute(text('select code, name, mobile, email from crm_customers where code = :c'), {'c': project.customer}).first()
    projects = db.execute(text('''select p.code, p.deal_id, p.name, p.site from crm_projects p
                                   left join zoho_records d on d.module = 'Deals' and d.id = p.deal_id
                                   where p.customer = :c and (not :own or p.deal_id = :deal or d.data->'Owner'->>'id' =
                                         (select data->'Owner'->>'id' from zoho_records where module = 'Deals' and id = :deal))
                                   order by p.n'''), {'c': project.customer, 'own': own_only, 'deal': deal_id}).all()
    mine = sorted((o for o in orders if o.get('projectId') == project.code), key=lambda o: order_n(o.get('orderCode')))
    return {
        'customer': dict(customer._mapping),
        'projects': [{'code': p.code, 'dealId': p.deal_id, 'name': p.name, 'site': p.site, 'current': p.code == project.code} for p in projects],
        'orders': [{'id': o['id'], 'code': o.get('orderCode'), 'reference': o.get('reference'), 'room': o.get('area') or 'Main order',
                    'stage': journey(o)['label'], 'value': o.get('value'), 'deliverTogether': o.get('shipWithParent', True) if o.get('parentId') else None}
                   for o in mine],
    }


def backfill(engine):
    """Every workspace order with a Zoho deal gets its customer, project and order code (existing codes are kept)."""
    from sqlalchemy import select
    from .models import state
    with engine.begin() as db:
        rev, payload = db.execute(select(state.c.rev, state.c.payload).where(state.c.id == 1).with_for_update()).first()
        orders = (payload.get('sunroof') or {}).get('orders') or []
        roots = [o for o in orders if o.get('dealId') and not o.get('parentId')]
        deals = {r.id: r.data for r in db.execute(text("select id, data from zoho_records where module = 'Deals' and id = any(:i)"),
                                                  {'i': [o['dealId'] for o in roots]})}
        done = 0
        for root in roots:
            deal = deals.get(root['dealId']) or {'Deal_Name': root.get('client'), 'Mobile': root.get('phone'), 'Email': root.get('email')}
            done += apply_codes(root, orders, *codes_for(db, root['dealId'], deal), rev=rev + 1)
        if done:
            db.execute(state.update().where(state.c.id == 1).values(rev=rev + 1, payload=payload))
    return done


if __name__ == '__main__':
    if (sys.argv[1:] or [''])[0] != 'backfill':
        sys.exit(__doc__)
    from sqlalchemy import create_engine
    from .zoho_mirror import database_url
    print('%d projects numbered' % backfill(create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1))))
