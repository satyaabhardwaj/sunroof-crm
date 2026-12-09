"""The go-live tools: sales team logins from one list, and the Zoho connection check (reads only)."""
import os

import pytest

from backend import sales_logins as L
from backend import zoho_push as P


def test_logins_are_made_and_linked_from_the_list(tmp_path, monkeypatch):
    sheet = tmp_path / 'sales-logins.csv'
    sheet.write_text('name,department,email\nSameer,sales-head,Sameer@X.com\nAgha Faize,sales-manager,faize@x.com\nJigyasa,sales-manager,\n')
    made, linked = [], []
    monkeypatch.setattr(L, 'LIST', sheet)
    monkeypatch.setattr(L, 'PASSWORDS', tmp_path / 'passwords.txt')
    monkeypatch.setattr(L, 'provision', lambda engine, email, password, role, realm: made.append((email, role, len(password))))
    monkeypatch.setattr(L, 'link', lambda engine, email, dept, staff: linked.append((email, dept, staff)))
    monkeypatch.setattr('backend.sales_sheet.sm_tabs', lambda: ['Agha Faize', 'Jigyasa'])

    class Db:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def scalar(self, *_): return None  # nobody exists yet

    class Engine:
        def connect(self): return Db()
    assert L.apply(Engine()) == (2, 2, 1)
    assert [m[:2] for m in made] == [('sameer@x.com', 'assigned'), ('faize@x.com', 'assigned')] and all(m[2] >= 16 for m in made)
    assert linked == [('sameer@x.com', 'sales-head', ''), ('faize@x.com', 'sales-manager', 'Agha Faize')]
    assert oct(os.stat(tmp_path / 'passwords.txt').st_mode)[-3:] == '600'


def test_a_sales_manager_must_be_a_sheet_tab(tmp_path, monkeypatch):
    sheet = tmp_path / 'sales-logins.csv'
    sheet.write_text('name,department,email\nNobody,sales-manager,n@x.com\n')
    monkeypatch.setattr(L, 'LIST', sheet)
    monkeypatch.setattr('backend.sales_sheet.sm_tabs', lambda: ['Agha Faize'])
    with pytest.raises(SystemExit):
        L.apply(object())


def test_the_zoho_check_only_reads(monkeypatch):
    calls = []

    class FakeZoho:
        def get(self, path, params=None):
            calls.append(path)
            return 200, {'data': []}
    monkeypatch.setattr('backend.zoho_mirror.Zoho', FakeZoho)

    class Conn:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def execute(self, *_): return []

    class Engine:
        def connect(self): return Conn()
    lines = []
    assert P.check(Engine(), lines.append)
    assert calls == list(dict.fromkeys(P.WRITES_TO))  # one GET per module, nothing else
    assert any('dry run' in x for x in lines)
