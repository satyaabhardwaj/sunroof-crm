"""Set the Sunrooof measurement team from the owner's meeting of 17 Nov 2026 (who goes where).

  .venv/bin/python scripts/sunrooof_measurement_team.py --target hosted                          look only
  .venv/bin/python scripts/sunrooof_measurement_team.py --target hosted --apply --confirm-hosted  save it
  --sqlite PATH instead of --target tests against a throwaway SQLite copy.

Measurement executives (in-house, proper measurement): Rahul and Amit for Delhi NCR, Sohail and Anas for Mumbai.
Installation managers by area: Anand (Pune, rest of Maharashtra, Hyderabad and Telangana), Girdhar (Bangalore,
Karnataka), Merson (Tamil Nadu, Kerala), Vishal (Gujarat), Ashish (Punjab, Himachal, Rajasthan, UP), Deepak (Bangalore
and the area around it, shared with Girdhar; owner, 17 Nov). Anywhere else: an installation manager or a vendor, arranged by hand.
Everyone else on the visit list is taken off (active False): kept on their old visits, hidden from every picker.
Matching is by first name, so Zoho records ("GIRIDHAR KUMAR") are reused; Anas, who is not in Zoho, is added.
"""
import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from sqlalchemy import create_engine, select, update  # noqa: E402
from backend.models import state  # noqa: E402
from scripts.sunrooof_sample_orders import database_url  # noqa: E402

TEAM = (
    # first name, kind, in-house region, areas
    ('Rahul', 'executive', 'Delhi NCR', ['Delhi NCR']),
    ('Amit', 'executive', 'Delhi NCR', ['Delhi NCR']),
    ('Sohail', 'executive', 'Mumbai', ['Mumbai']),
    ('Anas', 'executive', 'Mumbai', ['Mumbai']),
    ('Anand', 'installation_manager', '', ['Pune', 'Maharashtra', 'Hyderabad', 'Telangana']),
    ('Girdhar', 'installation_manager', '', ['Bangalore', 'Bengaluru', 'Karnataka']),
    ('Merson', 'installation_manager', '', ['Tamil Nadu', 'Chennai', 'Kerala']),
    ('Vishal', 'installation_manager', '', ['Gujarat', 'Ahmedabad', 'Surat', 'Vadodara']),
    ('Ashish', 'installation_manager', '', ['Punjab', 'Chandigarh', 'Himachal', 'Rajasthan', 'Jaipur', 'Uttar Pradesh', 'Lucknow']),
    ('Deepak', 'installation_manager', '', ['Bangalore', 'Bengaluru', 'Karnataka']),  # owner, 17 Nov: Bangalore and the area around it
)
first = lambda name: (name or '').split()[0].casefold().replace('giridhar', 'girdhar')  # noqa: E731


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument('--target', choices=('local', 'hosted'))
    target.add_argument('--sqlite')
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--confirm-hosted', action='store_true')
    args = parser.parse_args()
    if args.apply and args.target == 'hosted' and not args.confirm_hosted:
        raise SystemExit('Refused: writing to the live site needs --confirm-hosted as well.')
    url = 'sqlite:///' + str(Path(args.sqlite).resolve()) if args.sqlite else database_url(args.target)
    extra = {'connect_args': {'prepare_threshold': None}} if url.startswith('postgresql') else {}
    engine = create_engine(url, hide_parameters=True, **extra)
    with engine.begin() as db:
        row = db.execute(select(state).where(state.c.id == 1)).mappings().first()
        if not row: raise SystemExit('This database has no workspace yet.')
        rev, payload = row['rev'], dict(row['payload'])
        data = dict(payload.get('sunroof') or {})
        workers = [dict(w) for w in data.get('workers') or []]
        keep = {}
        for name, kind, region, areas in TEAM:
            w = next((x for x in workers if first(x['name']) == first(name)), None)
            if not w:
                w = {'id': 'team-' + name.casefold(), 'name': name, 'location': '', 'source': 'meeting-2026-11-17'}
                workers.append(w)
            w.update(kind=kind, region=region, areas=areas, active=True)
            keep[w['id']] = w
        off = [w for w in workers if w['id'] not in keep]
        for w in off: w['active'] = False
        for name, kind, region, areas in TEAM:
            w = next(x for x in keep.values() if first(x['name']) == first(name))
            print(f"{'Measurement executive' if kind == 'executive' else 'Installation manager':22} {w['name']:16} {', '.join(areas) or 'area to confirm'}")
        print('Taken off the list (kept on old visits):', ', '.join(w['name'] for w in off) or 'nobody')
        if not args.apply:
            print('Looked only; nothing changed.'); return
        data['workers'] = workers
        data['sharedRev'] = rev + 1
        payload['sunroof'] = data
        if db.execute(update(state).where(state.c.id == 1, state.c.rev == rev).values(rev=rev + 1, payload=payload)).rowcount != 1:
            raise SystemExit('Someone saved at the same moment; nothing changed. Run it again.')
        print(f'Saved. Revision is now {rev + 1}.')


if __name__ == '__main__':
    main()
