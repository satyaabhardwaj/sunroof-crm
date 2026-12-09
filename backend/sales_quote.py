"""A lead's own stage forms (8 Dec 2026, owner's meeting): the Lead Qualification Form (Zoho's Raw Quote) and the Payment Awaited plan.

Lead Qualification Form (Zoho's stage Raw Quote, renamed on the sales pages; between New and Design Discussion): Zoho's Lead
Qualification Form made short. Rooms (type, floor, design style, consoles) are priced at Zoho's own console rate for that
style; one remote per room; transport; GST for Indian clients only (sales_sheet.json → stageRules.tax). The totals and
answers go to the Deal's Qualification_* fields, each room as a Zoho Qualification_Rooms record (queued; dry run until
sending is live). Saved in sales_deal_forms ('quote').

Payment Awaited: how the client pays. A payment plan (Zoho's milestone splits), the management discount (the cash part)
and the accessories % on it (usually 6%), shown as each milestone's amount. Kept in the CRM only ('plan'): the
management discount never goes to Zoho (owner, 8 Dec 2026). The closure form starts from it.

Everything that comes from Zoho is in raw_quote.json, made by:

    python -m backend.sales_quote refresh     console rates, room types and floors from Zoho's Qualification_Rooms
                                              (the mirror), the questions' choices from Zoho's Deal fields (GET only)
"""
import json
import re
import sys
from collections import Counter
from datetime import date, datetime
from pathlib import Path

from fastapi import HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from . import stage_form, zoho_push

HERE = Path(__file__).resolve().parent
FILE = HERE / 'raw_quote.json'
CLOSURE = json.loads((HERE / 'closure_form.json').read_text(encoding='utf-8'))


def config():
    return json.loads(FILE.read_text(encoding='utf-8'))


def money(n):
    return round(float(n or 0), 2)


MAX_SIDE = 20  # consoles along one side of a grid
GRID_MAX = {'across': 8, 'along': 3}  # the frame's width × length in consoles (raw_quote.json gridMax; length never above 3)


def room_record(r, n, deal_id, cfg):
    """One room of the form as Zoho's Qualification_Rooms record: the grid goes in its name (Zoho has no grid field), the
    console count as its Tentative_Package when Zoho has that package, the size in Zoho's own size fields."""
    rec = {'Name': 'Area %d - %s (%d × %d)' % (n, r['room'], r['across'], r['along']), 'Room_Number': n, 'Room_Type': r['room'],
           'Floor': r['floor'] or None, 'Qualification_Design_Style': r['style'], 'Qualification_Console_Count': r['consoles'],
           'Qualification_Console_Rate': cfg['styles'][r['style']], 'Tentative_Price': r['consoles'] * cfg['styles'][r['style']],
           'Tentative_Package': '%d Consoles' % r['consoles'] if r['consoles'] in cfg['packages'] else None,
           'Opportunity': {'id': deal_id}, 'Qualification_Key': 'crm:%s:%d' % (deal_id, n)}
    size = r.get('size')
    if size:
        rec.update({'Measurement_Unit': size['unit'], 'Length': size['length'], 'Width': size['width'], 'Height': size.get('height'),
                    'Length_Inches': size.get('lengthIn'), 'Width_Inches': size.get('widthIn'), 'Height_Inches': size.get('heightIn')})
    return {k: v for k, v in rec.items() if v is not None}


def quote_totals(rooms, cfg, indian):
    """The quote's sums, the way Zoho's qualification form works them out: consoles × the style's rate, one remote per
    room, transport (a base up to some consoles, then per extra console), an optional exceptional discount on the total
    before tax, and GST for Indian clients only."""
    p = cfg['pricing']
    rates = cfg['styles']
    consoles = sum(int(r['consoles']) for r in rooms)
    console_cost = sum(int(r['consoles']) * rates[r['style']] for r in rooms)
    remotes = len(rooms) * p['remotesPerRoom']
    remote_cost = remotes * p['remoteRate']
    transport = p['transportBase'] + max(0, consoles - p['transportBaseConsoles']) * p['transportPerExtraConsole'] if rooms else 0
    before_tax = console_cost + remote_cost + transport
    return {'consoles': consoles, 'consoleCost': money(console_cost), 'remotes': remotes, 'remoteCost': money(remote_cost),
            'transport': money(transport), 'beforeTax': money(before_tax), 'gstPct': p['gstPct'] if indian else 0}


def with_discount(totals, pct):
    after = totals['beforeTax'] * (1 - (pct or 0) / 100)
    return dict(totals, discountPct=pct or 0, afterDiscount=money(after), total=money(after * (1 + totals['gstPct'] / 100)))


def plan_breakdown(value, plan, mgmt, accessories_pct, cfg, indian):
    """Payment Awaited: the order value split into the bank part (with GST for Indian clients) and the management part
    (the cash, plus its accessories %), the bank part shared out over the plan's milestones; the management part sits
    on the first milestone, as in Zoho's milestone form."""
    shares = [int(x) for x in re.findall(r'\d+', plan)]
    if not shares or sum(shares) != 100:
        raise HTTPException(422, 'Choose one of the payment plans.')
    gst = cfg['pricing']['gstPct'] if indian else 0
    accessories = money(mgmt * accessories_pct / 100)
    bank = money(max(0.0, value - mgmt) * (1 + gst / 100))
    names = cfg['milestones']
    rows = []
    for i, share in enumerate(shares):
        rows.append({'name': names[i] if i < len(names) else 'Milestone %d' % (i + 1), 'pct': share,
                     'bank': money(bank * share / 100), 'management': money(mgmt + accessories) if i == 0 else 0.0})
    return {'value': money(value), 'managementDiscount': money(mgmt), 'accessoriesPct': accessories_pct, 'accessories': accessories,
            'managementTotal': money(mgmt + accessories), 'bankWithGst': bank, 'gstPct': gst, 'milestones': rows,
            'total': money(bank + mgmt + accessories)}


def register(app, engine, access, deal_row, page_stage):
    def indian_deal(d):
        tax = stage_form.RULES['tax']
        return any(stage_form.indian(d.get(k)) for k in tax['phoneFields'] if d.get(k))

    def saved(db, deal_id, form):
        row = db.execute(text('select data, updated_at from sales_deal_forms where deal_id = :d and form = :f'), {'d': deal_id, 'f': form}).first()
        return (dict(row.data, savedAt=row.updated_at.isoformat()) if row else None)

    def keep(db, deal_id, form, data, by):
        db.execute(text("""insert into sales_deal_forms (deal_id, form, data, updated_by) values (:d, :f, cast(:j as jsonb), :u)
                           on conflict (deal_id, form) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = now()"""),
                   {'d': deal_id, 'f': form, 'j': json.dumps(data), 'u': by})

    def move(db, deal_id, stage, fields, note, why, stay=False, by=''):
        """The stage move itself, like any other on the sheet: mirror at once, Zoho in the next batch, the note as a Note.
        stay: a form revisited on a lead that is already past it (a closed lead's qualification form): its answers are
        saved and sent, the lead keeps its stage (owner, 9 Dec 2026: "revisit each and every stage")."""
        change = dict(fields) if stay else dict(fields, Stage=stage)
        before = db.execute(text("select data->>'Stage' from zoho_records where module = 'Deals' and id = :i"), {'i': deal_id}).scalar()
        from .zoho_mirror import KEEP_ZOHO_STAGE
        db.execute(text("update zoho_records set data = data || cast(:p as jsonb) || " + KEEP_ZOHO_STAGE + " where module = 'Deals' and id = :i"),
                   {'p': json.dumps(change), 'i': deal_id})
        zoho_push.enqueue(db, 'Deals', deal_id, deal_id, 'update', change, why)
        if note:
            zoho_push.queue_note(db, deal_id, note, why)
        if not stay:
            from .sales_sheet import stage_moved
            stage_moved(db, deal_id, before, page_stage(stage), by)

    # ---- Lead Qualification Form (Zoho's Raw Quote) -------------------------------------------------------------------------------------------------------

    @app.get('/api/sales/quote/{deal_id}')
    def quote_form(deal_id: str, request: Request):
        access(request, deal=deal_id)
        cfg = config()
        with engine.connect() as db:
            d = deal_row(db, deal_id)
            prev = saved(db, deal_id, 'quote')
        answers = {q['api']: d.get(q['api']) for g in cfg['questions'] for q in g['fields'] if d.get(q['api']) not in (None, '', '-None-')}
        return {'dealId': deal_id, 'client': d.get('Deal_Name'), 'indian': indian_deal(d), 'config': cfg,
                'saved': prev, 'answers': (prev or {}).get('answers') or answers}

    class Size(BaseModel):
        """The room's size as Zoho keeps it: a unit and length, width, height (with inches for Feet & Inches)."""
        model_config = ConfigDict(extra='forbid')
        unit: str = Field(min_length=1, max_length=40)
        length: float = Field(ge=0, le=100000)
        width: float = Field(ge=0, le=100000)
        height: float | None = Field(default=None, ge=0, le=100000)
        lengthIn: float | None = Field(default=None, ge=0, lt=12)
        widthIn: float | None = Field(default=None, ge=0, lt=12)
        heightIn: float | None = Field(default=None, ge=0, lt=12)

    class Room(BaseModel):
        """One room: its sunroof as a grid of consoles, across (width) × along (length): 3 × 2 = 6 consoles."""
        model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
        room: str = Field(min_length=1, max_length=60)
        floor: str = Field(default='', max_length=40)
        style: str = Field(min_length=1, max_length=80)
        across: int = Field(ge=1, le=MAX_SIDE)
        along: int = Field(ge=1, le=MAX_SIDE)
        size: Size | None = None

    class Quote(BaseModel):
        model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
        dealId: str = Field(min_length=1, max_length=40)
        rooms: list[Room] = Field(min_length=1, max_length=40)
        answers: dict = Field(default_factory=dict)
        discountPct: int = Field(default=0, ge=0, le=100)
        notes: str = Field(min_length=1, max_length=2000)
        stay: bool = False  # revisited: save the answers, keep the lead's stage

    @app.post('/api/sales/quote')
    def save_quote(body: Quote, request: Request):
        """Save the lead qualification form and move the lead to Zoho's Raw Quote. The rooms' styles and the answers are checked against Zoho's own
        choices; the sums are worked out here, never taken from the page."""
        user, _ = access(request, change=True, deal=body.dealId, sm_may=True)
        cfg = config()
        rooms = [dict(r.model_dump(), consoles=r.across * r.along) for r in body.rooms]
        most = cfg.get('gridMax') or GRID_MAX
        for n, r in enumerate(rooms, 1):
            if r['across'] > most['across'] or r['along'] > most['along']:
                raise HTTPException(422, 'Room %d: the grid goes up to %d wide and %d long.' % (n, most['across'], most['along']))
            if r['size'] and r['size']['unit'] not in cfg['units']:
                raise HTTPException(422, 'Room size: the unit must be one of ' + ', '.join(cfg['units']))
            if r['style'] not in cfg['styles']:
                raise HTTPException(422, 'Design style: choose one of ' + ', '.join(cfg['styles']))
            if r['room'] not in cfg['rooms']:
                raise HTTPException(422, 'Room: choose one of the room types.')
            if r['floor'] and r['floor'] not in cfg['floors']:
                raise HTTPException(422, 'Floor: choose one of the floors.')
        if body.discountPct and body.discountPct not in cfg['pricing']['discounts']:
            raise HTTPException(422, 'Exceptional discount: one of %s%%' % ', '.join(map(str, cfg['pricing']['discounts'])))
        known = {q['api']: q for g in cfg['questions'] for q in g['fields']}
        answers = {}
        for k, v in (body.answers or {}).items():
            if v in (None, ''):
                continue
            q = known.get(k)
            if not q:
                raise HTTPException(422, 'Zoho does not ask for %s here.' % k)
            v = str(v).strip()[:500]
            if q['type'] == 'pick' and v not in q['options']:
                raise HTTPException(422, '%s: choose one of %s' % (q['label'], ', '.join(q['options'])))
            if q['type'] == 'date':
                try:
                    v = date.fromisoformat(v).isoformat()
                except ValueError:
                    raise HTTPException(422, q['label'] + ': a date') from None
            if q['type'] == 'url' and not re.match(r'^https?://', v):
                raise HTTPException(422, q['label'] + ': a link starting with https://')
            answers[k] = v
        with engine.begin() as db:
            d = deal_row(db, body.dealId)
            indian = indian_deal(d)
            totals = with_discount(quote_totals(rooms, cfg, indian), body.discountPct)
            f = cfg['zohoFields']
            fields = dict(answers, **{f['consoles']: totals['consoles'], f['consoleCost']: totals['consoleCost'], f['remotes']: totals['remotes'],
                                      f['remoteCost']: totals['remoteCost'], f['transport']: totals['transport'], f['beforeTax']: totals['beforeTax'],
                                      f['total']: totals['total'], f['totalConsoles']: totals['consoles'], f['totalRemotes']: totals['remotes'],
                                      stage_form.RULES['tax']['field']: stage_form.RULES['tax']['indianValue'] if indian else cfg['pricing']['foreignTax']})
            if body.discountPct:
                fields.update({f['exceptional']: 'Yes', f['discountPct']: '%d%%' % body.discountPct, f['discounted']: totals['total']})
            keep(db, body.dealId, 'quote', {'rooms': rooms, 'answers': answers, 'discountPct': body.discountPct, 'totals': totals, 'notes': body.notes}, user['id'])
            why = 'Lead qualification form %s by %s' % (('updated' if page_stage(d.get('Stage')) == page_stage(cfg['stage']) else 'filled'), user['id'])
            move(db, body.dealId, cfg['stage'], fields, body.notes, ('Lead qualification form revisited by %s' % user['id']) if body.stay else why, body.stay, user['id'])
            # Each room as Zoho's own Qualification_Rooms record. A quote changed before the batch replaces its unsent rooms.
            db.execute(text("delete from zoho_outbox where status = 'queued' and module = :m and crm_ref = :d"), {'m': cfg['roomModule'], 'd': body.dealId})
            for n, r in enumerate(rooms, 1):
                zoho_push.enqueue(db, cfg['roomModule'], None, body.dealId, 'create', room_record(r, n, body.dealId, cfg), why)
        return {'ok': True, 'totals': totals}

    # ---- Payment Awaited -------------------------------------------------------------------------------------------------

    @app.get('/api/sales/plan/{deal_id}')
    def plan_form(deal_id: str, request: Request):
        access(request, deal=deal_id)
        cfg = config()
        with engine.connect() as db:
            d = deal_row(db, deal_id)
            prev = saved(db, deal_id, 'plan')
            quote = saved(db, deal_id, 'quote')
        value = (prev or {}).get('value') or ((quote or {}).get('totals') or {}).get('afterDiscount') or d.get('Amount') or d.get('Qualification_Before_Tax')
        return {'dealId': deal_id, 'client': d.get('Deal_Name'), 'indian': indian_deal(d), 'plans': cfg['plans'], 'milestones': cfg['milestones'],
                'accessoriesPct': cfg['pricing']['accessoriesPct'], 'gstPct': cfg['pricing']['gstPct'], 'saved': prev, 'value': value}

    class Plan(BaseModel):
        model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
        dealId: str = Field(min_length=1, max_length=40)
        plan: str = Field(min_length=1, max_length=40)
        value: float = Field(gt=0, le=1e10)
        managementDiscount: float = Field(default=0, ge=0, le=1e10)
        accessoriesPct: float = Field(default=0, ge=0, le=100)
        followUp: str | None = Field(default=None, max_length=30)
        notes: str = Field(min_length=1, max_length=2000)
        stay: bool = False  # revisited: save the plan, keep the lead's stage

    @app.post('/api/sales/plan')
    def save_plan(body: Plan, request: Request):
        user, _ = access(request, change=True, deal=body.dealId, sm_may=True)
        cfg = config()
        if body.plan not in cfg['plans']:
            raise HTTPException(422, 'Choose one of the payment plans.')
        if body.managementDiscount > body.value:
            raise HTTPException(422, 'The management discount cannot be more than the order value.')
        with engine.begin() as db:
            d = deal_row(db, body.dealId)
            out = plan_breakdown(body.value, body.plan, body.managementDiscount, body.accessoriesPct, cfg, indian_deal(d))
            keep(db, body.dealId, 'plan', dict(out, plan=body.plan), user['id'])
            fields = {cfg['followUpField']: stage_form.zoho_datetime(body.followUp, 'Follow-up')} if body.followUp else {}
            # Only the stage, the follow-up and the note reach Zoho; the plan and the management discount stay here.
            move(db, body.dealId, cfg['planStage'], fields, body.notes, 'Payment plan %s by %s' % (body.plan, user['id']), body.stay, user['id'])
        return {'ok': True, 'plan': out}


# ---- refresh from Zoho --------------------------------------------------------------------------------------------------

QUESTION_GROUPS = [
    ('The project', ['Project_Nature', 'Qualification_False_Ceiling', 'Project_Type', 'Qualification_Customer_Type', 'Layout_available', 'Layout_Link', 'Paste_Site_Images_Link']),
    ('The pricing talk', ['Starting_price_of_SUNROOOF_for_each_area_informed', 'Customer_okay_with_each_area_starting_price_of_2_7',
                          'Each_area_tentative_pricing_given_to_the_customer', 'Qualification_Total_Pricing_Agreed', 'Pricing_video_shared', 'Installation_video_shared']),
    ('Wellness specialist call', ['Qualification_WS_Call_Primed', 'WS_Call_Date', 'WS_Call_Time']),
    ('Concern', ['Area_of_Concern']),
]
SHORT = {  # Zoho's labels are whole questions; the form shows them shorter, same meaning
    'Starting_price_of_SUNROOOF_for_each_area_informed': 'Starting price per area told to the client',
    'Customer_okay_with_each_area_starting_price_of_2_7': 'Client okay with ₹2.7 L per area onwards',
    'Each_area_tentative_pricing_given_to_the_customer': 'Each area’s tentative price given',
    'Qualification_Total_Pricing_Agreed': 'Client agreed to the total',
    'Qualification_False_Ceiling': 'Existing false ceiling',
    'Qualification_Customer_Type': 'Client is',
    'Qualification_WS_Call_Primed': 'Client ready for a wellness specialist call',
}


ROOM_MODULE = 'Qualification_Rooms'


def grids_for(packages):
    """The usual grid for each of Zoho's console packages: consoles across × along, as square as it goes (6 → 3 × 2).
    A package that is only one row (a prime: 5, 7, 11…) has none; the form's own steppers cover any other grid."""
    out = []
    for n in packages:
        pairs = [(n // a, a) for a in range(2, int(n ** 0.5) + 1) if n % a == 0]
        if pairs:
            out.append(list(pairs[-1]))
    return out


OTHER_STYLE = 'Other'  # Zoho's own Design_Style choice for anything else
ORDINALS = ['ground', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']


def floor_order(name):
    """Floors in building order: basements (deepest first), ground, first… tenth, then anything else."""
    n = name.lower()
    if n.startswith('basement'):
        level = re.findall(r'\d+', n)
        return (0, -int(level[0]) if level else 0)
    word = n.split()[0]
    return (1, ORDINALS.index(word)) if word in ORDINALS else (2, 0)


def refresh(engine):
    from .zoho_mirror import Zoho
    status, payload = Zoho().get('settings/fields', {'module': 'Deals'})
    if status != 200:
        raise SystemExit('Zoho would not answer (%s).' % status)
    zf = {f['api_name']: f for f in payload['fields']}
    kinds = {'picklist': 'pick', 'date': 'date', 'website': 'url', 'text': 'text', 'textarea': 'text'}
    groups = []
    for title, apis in QUESTION_GROUPS:
        fields = []
        for api in apis:
            f = zf[api]
            q = {'api': api, 'label': SHORT.get(api, f['field_label']), 'type': kinds.get(f['data_type'], 'text')}
            if q['type'] == 'pick':
                q['options'] = [p['display_value'] for p in f['pick_list_values'] if p['display_value'] != '-None-']
                try:  # times in the day's order, not the order they were added in Zoho
                    q['options'].sort(key=lambda t: datetime.strptime(t, '%I:%M %p').time())
                except ValueError:
                    pass
            fields.append(q)
        groups.append({'group': title, 'fields': fields})
    with engine.connect() as db:
        rows = [r[0] for r in db.execute(text("select data from zoho_records where module = 'Qualification_Rooms'"))]
    by_style, unstyled = {}, Counter()  # rooms Zoho saved without a style give the 'Other' rate
    for d in rows:
        if d.get('Qualification_Console_Rate'):
            style = d.get('Qualification_Design_Style')
            (by_style.setdefault(style, Counter()) if style else unstyled)[int(d['Qualification_Console_Rate'])] += 1
    styles = {s: c.most_common(1)[0][0] for s, c in sorted(by_style.items(), key=lambda kv: -sum(kv[1].values()))}
    if unstyled:
        styles.setdefault(OTHER_STYLE, unstyled.most_common(1)[0][0])
    # Zoho's own room lists (Qualification_Rooms fields): room types, floors, design styles, console packages, units.
    status, room_payload = Zoho().get('settings/fields', {'module': ROOM_MODULE})
    rf = {f['api_name']: f for f in (room_payload.get('fields') or [])} if status == 200 else {}
    choices = lambda api: [v['display_value'] for v in (rf.get(api) or {}).get('pick_list_values') or [] if v['display_value'] != '-None-']
    used = Counter(d.get('Room_Type') for d in rows if d.get('Room_Type'))
    rooms = sorted(choices('Room_Type'), key=lambda r: -used[r]) or [k for k, _ in used.most_common()]  # most used first
    floors = sorted(choices('Floor') or {d.get('Floor') for d in rows if d.get('Floor')}, key=floor_order)
    zoho_styles = choices('Qualification_Design_Style')
    styles = {k: v for k, v in styles.items() if not zoho_styles or k in zoho_styles}  # only styles Zoho has, with a known rate
    packages = sorted({int(m.group(1)) for m in (re.fullmatch(r'(\d+) Consoles', x) for x in choices('Tentative_Package')) if m})
    units = choices('Measurement_Unit')
    old = config() if FILE.exists() else {}
    milestones = re.findall(r'milestones: ([^)]*)\)', CLOSURE['_about'])[0].split(', ')
    plans = next(f['options'] for g in CLOSURE['groups'] for f in g['fields'] if f['key'] == 'Selected_Milestone')
    out = {
        '_about': 'Made by python -m backend.sales_quote refresh on %s from Zoho: console rate per design style (the most used rate in '
                  'Zoho\'s Qualification_Rooms), room types and floors (most used first), the questions\' choices (Zoho Deal fields). '
                  'pricing: from Zoho\'s Lead Qualification Form (₹11,000 remote per area; transport ₹50,000 up to 14 consoles + ₹1,800 '
                  'per extra console; 18%% GST) and the owner (no tax on foreign clients; accessories usually 6%% of the management '
                  'discount). Kept when refreshing.' % date.today().isoformat(),
        'stage': 'Raw Quote', 'planStage': 'Payment Awaited', 'roomModule': ROOM_MODULE, 'followUpField': 'Follow_Up_Date_Time',
        'styles': styles, 'rooms': rooms, 'floors': floors, 'questions': groups,
        'packages': packages, 'grids': old.get('grids') or grids_for(packages), 'gridMax': old.get('gridMax') or GRID_MAX, 'units': units,
        'fileFor': old.get('fileFor') or {},
        'plans': plans, 'milestones': milestones,
        'pricing': old.get('pricing') or {'remoteRate': 11000, 'remotesPerRoom': 1, 'transportBase': 50000, 'transportBaseConsoles': 14,
                                          'transportPerExtraConsole': 1800, 'gstPct': 18, 'foreignTax': 'No Tax', 'accessoriesPct': 6,
                                          'discounts': [int(x.rstrip('%')) for x in (p['display_value'] for p in zf['Qualification_Discount_Percent']['pick_list_values']) if x != '-None-']},
        'zohoFields': {'consoles': 'Qualification_Console_Count', 'consoleCost': 'Qualification_Console_Cost', 'remotes': 'Qualification_Remote_Count',
                       'remoteCost': 'Qualification_Remote_Cost', 'transport': 'Qualification_Transport_Cost', 'beforeTax': 'Qualification_Before_Tax',
                       'total': 'Qualification_Tentative_Total', 'totalConsoles': 'Total_Consoles', 'totalRemotes': 'Total_Remotes',
                       'exceptional': 'Qualification_Exceptional_Pricing', 'discountPct': 'Qualification_Discount_Percent', 'discounted': 'Qualification_Discounted_Total'},
    }
    FILE.write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    return out


if __name__ == '__main__':
    if (sys.argv[1:] or [''])[0] != 'refresh':
        sys.exit(__doc__)
    from sqlalchemy import create_engine
    from .zoho_mirror import database_url
    saved_cfg = refresh(create_engine(database_url().replace('postgresql://', 'postgresql+psycopg://', 1)))
    print(json.dumps({k: saved_cfg[k] for k in ('styles', 'rooms', 'floors', 'plans', 'milestones')}, ensure_ascii=False, indent=1))
