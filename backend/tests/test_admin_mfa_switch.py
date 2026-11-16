from types import SimpleNamespace
from backend.mfa import MFA


def make(monkeypatch, value):
    m = MFA.__new__(MFA)
    m.schema, m.cipher, m.realm = False, None, 'hosted-realm'
    if value is None: monkeypatch.delenv('CRM_ADMIN_MFA', raising=False)
    else: monkeypatch.setenv('CRM_ADMIN_MFA', value)
    return m


def test_admin_needs_authenticator_by_default(monkeypatch):
    assert make(monkeypatch, None).enrollment_required(None, {'role': 'admin', 'id': 1}) is True


def test_switch_off_lets_admin_in_without_authenticator(monkeypatch):
    assert make(monkeypatch, 'off').enrollment_required(None, {'role': 'admin', 'id': 1}) is False
    assert make(monkeypatch, ' OFF ').enrollment_required(None, {'role': 'admin', 'id': 1}) is False
