"""Labelled sample orders, so the Sunrooof screens can be shown with something in them.

  .venv/bin/python scripts/sunrooof_sample_orders.py --target hosted                            look only (changes nothing)
  .venv/bin/python scripts/sunrooof_sample_orders.py --target hosted --add --confirm-hosted     add the sample orders
  .venv/bin/python scripts/sunrooof_sample_orders.py --target hosted --remove --confirm-hosted  remove them again, nothing else

  --target local uses this Mac's database (DATABASE_URL from .env.local; must be localhost).
  --target hosted uses DATABASE_URL from .local/hosted.env (the live site) and needs --confirm-hosted to write.

Everything it adds is marked: ids start with "sample-", orders carry "source": "sample", references start with
"SAMPLE-" and client names end with "(sample)". While they exist the workspace shows its "Sample data" badge.
It refuses to add when the workspace already holds real orders, so samples never mix with live work, and --remove
deletes only marked records. Sample designers and visit people are added only when the workspace has none.
The owner asked for sample orders on the live site on 17 Nov 2026; the other seed scripts stay local-only.
"""
import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from sqlalchemy import create_engine, select, update  # noqa: E402
from backend.models import state  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
MARK = 'sample-'


def env_value(path, name):
    if not path.is_file():
        raise SystemExit(f'Missing {path.relative_to(ROOT)}.')
    for line in path.read_text(encoding='utf-8').splitlines():
        if line.strip().startswith(name + '='):
            return line.split('=', 1)[1].strip().strip('"').strip("'")
    raise SystemExit(f'{name} is not set in {path.relative_to(ROOT)}.')


def database_url(target):
    if target == 'hosted':
        url = env_value(ROOT / '.local/hosted.env', 'DATABASE_URL')
        if urlsplit(url).hostname in ('localhost', '127.0.0.1'):
            raise SystemExit('Refused: .local/hosted.env points at this computer; use --target local.')
        return url
    url = env_value(ROOT / '.env.local', 'DATABASE_URL')
    # A socket inside this project's .local folder (pgserver, scripts/local_pg.py) is on this computer too.
    on_socket = urlsplit(url).hostname is None and ('host=' + str(ROOT / '.local')) in url
    if urlsplit(url).hostname not in ('localhost', '127.0.0.1') and not on_socket:
        raise SystemExit('Refused: --target local needs a database on this computer.')
    return url


def build(designers, workers):
    """Twelve orders spread over the stages. Dates are relative to today so the due filters have something to show."""
    stamp = datetime.now(timezone.utc).isoformat()
    today = datetime.now(IST).date()
    day = lambda n: (today + timedelta(days=n)).isoformat()  # noqa: E731

    def slot(n, first=10, last=12):
        base = datetime.now(IST).replace(hour=first, minute=0, second=0, microsecond=0) + timedelta(days=n)
        return base.isoformat(), base.replace(hour=last).isoformat()

    d = [x['id'] for x in designers] or ['']
    w = [x['id'] for x in workers] or ['']
    pick = lambda items, i: items[i % len(items)]  # noqa: E731

    def order(n, client, stage, city='Delhi', region='Delhi', value=1200000_00, designer=None, **extra):
        designer = pick(d, n) if designer is None else designer
        base = {'id': f'{MARK}order-{n:02d}', 'source': 'sample', 'reference': f'SAMPLE-{n:03d}', 'client': client + ' (sample)',
                'location': city, 'city': city, 'state': region, 'country': 'India', 'phone': '', 'email': '',
                'shippingAddress': 'Sample address, ' + city, 'squareFeet': 240 + n * 20, 'designerId': designer,
                'assignedAt': stamp if designer else None, 'models': [{'code': 'SAMPLE-A', 'quantity': 2}, {'code': 'SAMPLE-B', 'quantity': 1}],
                'stage': stage, 'createdAt': stamp, 'value': value, 'plan': 'SM', 'receivedBeforeDesign': value // 2,
                'clientType': 'normal', 'projectType': 'residential',
                'history': [{'at': stamp, 'by': 'sample-seed', 'text': 'Sample order for demonstration; not a real client'}]}
        base.update(extra)
        return base

    def visit(n, offset, status, kind='measurement', first=10, last=12):
        start, end = slot(offset, first, last)
        return {'id': f'{MARK}visit-{n:02d}', 'kind': kind, 'workerId': pick(w, n), 'start': start, 'end': end, 'status': status,
                'checklist': ['Site measured'] if status == 'approved' else [], 'documents': [], 'reschedules': 0, 'log': []}

    def receipt(n, amount, milestone, status='confirmed'):
        return {'id': f'{MARK}receipt-{n:02d}', 'amount': amount, 'milestone': milestone, 'reference': f'SAMPLE-REF-{n:02d}', 'date': day(-1),
                'destination': 'bank', 'mode': 'Bank transfer', 'status': status, 'submittedAt': stamp}

    def drawing(version, status='approved'):
        return {'version': version, 'cad': f'{MARK}cad-{version}', 'pdf': f'{MARK}pdf-{version}', 'note': 'Sample version', 'status': status, 'submittedAt': stamp}

    measured = lambda n: [visit(n, -4, 'approved')]  # noqa: E731
    made = {'handedOverAt': stamp, 'factoryAccepted': stamp, 'productionStartedAt': stamp}
    packed = {**made, 'productionCompletedAt': stamp, 'qcPassedAt': stamp, 'packedAt': stamp, 'qc': [{'at': stamp, 'passed': True}]}
    return [
        order(1, 'Aarav Mehta', 'assignment', city='Gurugram', region='Haryana', designer=''),
        order(2, 'Bela Kapoor', 'measurement', city='Mumbai', region='Maharashtra'),
        order(3, 'Chetan Rao', 'measurement', visits=[visit(3, 1, 'confirmed')]),
        order(4, 'Divya Nair', 'measurement', city='Pune', region='Maharashtra', visits=[visit(4, 2, 'pending', first=14, last=16)]),
        order(5, 'Esha Bose', 'drawings', visits=measured(5)),
        order(6, 'Farhan Ali', 'drawings', visits=measured(6), designStartedAt=stamp, drawings=[drawing(1, 'rejected'), drawing(2, 'ready')]),
        order(7, 'Gauri Shah', 'drawings', visits=measured(7), designStartedAt=stamp, clientApproved=True, drawings=[drawing(1)],
              receipts=[receipt(7, 150000_00, 'production', 'requested')]),
        order(8, 'Harsh Vora', 'drawings', visits=measured(8), designStartedAt=stamp, clientApproved=True, drawings=[drawing(1)],
              receipts=[receipt(8, 300000_00, 'production')], dates={'requiredDispatch': day(30), 'inauguration': day(50)}),
        order(9, 'Isha Jain', 'production', clientApproved=True, drawings=[drawing(1)], receipts=[receipt(9, 300000_00, 'production')],
              dates={'requiredDispatch': day(-2)}, **made),
        order(10, 'Jatin Gill', 'qc', clientApproved=True, drawings=[drawing(1)], receipts=[receipt(10, 300000_00, 'production')],
              dates={'requiredDispatch': day(10), 'inauguration': day(28)}, **made, productionCompletedAt=stamp),
        order(11, 'Kavya Iyer', 'dispatch', clientApproved=True, drawings=[drawing(1)], receipts=[receipt(11, 300000_00, 'production')],
              dates={'requiredDispatch': day(5), 'rafterDispatch': day(6), 'consoleDispatch': day(12), 'inauguration': day(24)}, **packed),
        order(12, 'Laksh Suri', 'dispatch', city='Mumbai', region='Maharashtra', clientApproved=True, drawings=[drawing(1)],
              receipts=[receipt(12, 300000_00, 'production'), receipt(13, 200000_00, 'rafter')],
              dates={'requiredDispatch': day(3), 'rafterDispatch': day(3), 'consoleDispatch': day(9)}, **packed,
              dispatch={'rafter': {'status': 'requested', 'at': stamp}}),
    ]


def is_sample(record):
    return str(record.get('id', '')).startswith(MARK)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--target', choices=('local', 'hosted'), required=True)
    parser.add_argument('--add', action='store_true')
    parser.add_argument('--remove', action='store_true')
    parser.add_argument('--confirm-hosted', action='store_true')
    args = parser.parse_args()
    if args.add and args.remove:
        raise SystemExit('Choose --add or --remove, not both.')
    writing = args.add or args.remove
    if writing and args.target == 'hosted' and not args.confirm_hosted:
        raise SystemExit('Refused: writing to the live site needs --confirm-hosted as well.')

    engine = create_engine(database_url(args.target), hide_parameters=True)
    with engine.begin() as db:
        row = db.execute(select(state).where(state.c.id == 1)).mappings().first()
        if not row:
            raise SystemExit('This database has no workspace yet.')
        rev, payload = row['rev'], dict(row['payload'])
        data = dict(payload.get('sunroof') or {})
        for key in ('orders', 'designers', 'workers', 'members', 'notifications'):
            data[key] = list(data.get(key) or [])
        real = [o for o in data['orders'] if not is_sample(o)]
        samples = [o for o in data['orders'] if is_sample(o)]
        print(f"{args.target}: revision {rev} · {len(real)} real orders · {len(samples)} sample orders · "
              f"{len([x for x in data['designers'] if not is_sample(x)])} designers · {len([x for x in data['workers'] if not is_sample(x)])} visit people · "
              f"sample badge {'on' if data.get('demo') else 'off'}")
        if not writing:
            print('Looked only; nothing changed.')
            return

        if args.add:
            if real:
                raise SystemExit('Refused: this workspace already has real orders. Samples are never mixed with live work.')
            if samples:
                raise SystemExit('Sample orders are already there. Use --remove first to refresh them.')
            if not data['designers']:
                skills = {k: 4 for k in ('geography', 'workload', 'residential', 'commercial', 'propertySize', 'normalClient', 'celebrity', 'hni')}
                data['designers'] = [{'id': MARK + 'designer-1', 'name': 'Sample Designer A', 'location': 'Delhi', 'payGrade': '', 'skills': skills},
                                     {'id': MARK + 'designer-2', 'name': 'Sample Designer B', 'location': 'Mumbai', 'payGrade': '', 'skills': skills}]
            if not data['workers']:
                data['workers'] = [{'id': MARK + 'executive-1', 'name': 'Sample Executive Delhi', 'location': 'Delhi', 'kind': 'executive', 'region': 'Delhi NCR'},
                                   {'id': MARK + 'manager-1', 'name': 'Sample Installation Manager', 'location': 'Pune', 'kind': 'installation_manager'}]
            new = build(data['designers'], data['workers'])
            for o in new:
                o['rev'] = rev + 1
            data['orders'] = new
            data['sampleSeed'] = {'at': datetime.now(timezone.utc).isoformat(), 'badgeWas': bool(data.get('demo'))}
            data['demo'] = True
            done = f'Added {len(new)} sample orders.'
        else:
            if not samples and not any(is_sample(x) for x in data['designers'] + data['workers']):
                print('No sample records to remove; nothing changed.')
                return
            ids = {o['id'] for o in samples}
            data['orders'] = real
            data['designers'] = [x for x in data['designers'] if not is_sample(x)]
            data['workers'] = [x for x in data['workers'] if not is_sample(x)]
            data['notifications'] = [n for n in data['notifications'] if n.get('orderId') not in ids]
            seed = data.pop('sampleSeed', None)
            if seed is not None:
                data['demo'] = seed.get('badgeWas', False)
            done = f'Removed {len(samples)} sample orders and the sample people.'

        payload['sunroof'] = data
        changed = db.execute(update(state).where(state.c.id == 1, state.c.rev == rev).values(rev=rev + 1, payload=payload))
        if changed.rowcount != 1:
            raise SystemExit('Someone saved at the same moment; nothing changed. Run it again.')
        print(done, f'Revision is now {rev + 1}.')


if __name__ == '__main__':
    main()
