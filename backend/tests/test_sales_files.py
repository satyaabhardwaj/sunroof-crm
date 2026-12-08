"""Files on a lead (backend/sales_files.py) and their way to Zoho as attachments (zoho_push, dry run until live)."""
from types import SimpleNamespace

from backend import sales_files as F
from backend import zoho_push as P


def test_only_pictures_and_pdfs_pass_checked_by_their_bytes():
    assert F.sniff(b'%PDF-1.7 ...') == ('application/pdf', 'pdf')
    assert F.sniff(b'\x89PNG\r\n\x1a\n....') == ('image/png', 'png')
    assert F.sniff(b'\xff\xd8\xff\xe0....') == ('image/jpeg', 'jpg')
    assert F.sniff(b'RIFF\x00\x00\x00\x00WEBPVP8 ') == ('image/webp', 'webp')
    assert F.sniff(b'\x00\x00\x00\x18ftypheic....') == ('image/heic', 'heic')
    assert F.sniff(b'<html><script>alert(1)</script>') is None  # a page renamed .png stays out
    assert F.sniff(b'MZ\x90\x00') is None


def test_a_files_place_in_storage_is_safe():
    assert F.owner_of('887064000062756116') == 'sales-deal-887064000062756116'
    assert F.owner_of('../../etc') == 'sales-deal-______etc' and F.owner_of('crm-6cd0ff5b72de') == 'sales-deal-crm-6cd0ff5b72de'


def test_two_files_go_as_two_attachments_never_merged():
    rows = [{'id': 1, 'module': 'Deals', 'zoho_id': 'D1', 'crm_ref': 'D1', 'action': P.ATTACH, 'payload': {'file': 'a'}},
            {'id': 2, 'module': 'Deals', 'zoho_id': 'D1', 'crm_ref': 'D1', 'action': P.ATTACH, 'payload': {'file': 'b'}}]
    assert [q['payload']['file'] for q in P.merged(rows)] == ['a', 'b']


def test_a_file_on_a_crm_made_deal_waits_for_its_zoho_id():
    assert P.waits_for_deal({'zoho_id': 'crm-1', 'payload': {'file': 'a'}})


def test_attach_uploads_the_file_to_the_records_attachments(monkeypatch):
    sent = {}

    def fake_call(req):
        sent.update(url=req.full_url, method=req.get_method(), body=req.data, ctype=req.headers['Content-type'])
        return {'data': [{'status': 'success', 'details': {'id': 'A1'}}]}
    monkeypatch.setattr(P, '_call', fake_call)
    P.set_file_reader(lambda fid: ('receipt.pdf', 'application/pdf', b'%PDF-1.7 bytes') if fid == 'f1' else None)
    z = SimpleNamespace(base='https://zoho/crm/v8/', config={}, c=SimpleNamespace(access_token=lambda cfg: 'T'))
    row = P._attach(z, {'module': 'Deals', 'zoho_id': 'D1', 'payload': {'file': 'f1'}})
    assert row['status'] == 'success' and sent['method'] == 'POST' and sent['url'] == 'https://zoho/crm/v8/Deals/D1/Attachments'
    assert b'%PDF-1.7 bytes' in sent['body'] and b'filename="receipt.pdf"' in sent['body'] and sent['ctype'].startswith('multipart/form-data')
    assert P._attach(z, {'module': 'Deals', 'zoho_id': 'D1', 'payload': {'file': 'gone'}})['error'] == 'missing'
    P.set_file_reader(None)


def test_a_layout_may_be_any_document_but_only_downloads():
    assert 'layout' in F.ANY_TYPE and 'receipt' not in F.ANY_TYPE
    assert F.any_document('Site plan.dwg') == ('application/octet-stream', 'dwg') or F.any_document('Site plan.dwg')[1] == 'dwg'
    assert F.any_document('plan.docx')[1] == 'docx'
    assert F.any_document('no extension') == ('application/octet-stream', 'bin')
    assert F.any_document('../../x.p/hp')[1] == 'bin'
    for risky in ('page.html', 'logo.svg', 'fake.pdf', 'fake.png'):  # not a real PDF or picture by its bytes: never shown inline
        ctype = F.any_document(risky)[0]
        assert ctype not in F.INLINE and not ctype.startswith(('text/html', 'image/svg'))
    assert F.MAX_BYTES_FOR['layout'] > F.MAX_BYTES
