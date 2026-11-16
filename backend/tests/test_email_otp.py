"""Email sign-in codes through Resend (17 Nov 2026): admins get a 6-digit code by email instead of an authenticator."""
import re
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from backend import email_otp
from backend.app import create_app
from backend.config import Settings
from backend.models import mfa_challenges
from backend.provision_user import provision
from backend.tests.test_api import api  # noqa: F401  (fixture)

PASSWORD = 'correct horse battery staple'


@pytest.fixture
def sent(monkeypatch):
    mails = []
    class Reply:
        is_success = True
    def post(url, headers, json, timeout):
        assert url == email_otp.RESEND_URL and headers['Authorization'] == 'Bearer re_test'
        mails.append(json); return Reply()
    monkeypatch.setattr(email_otp.httpx, 'post', post)
    monkeypatch.setenv('CRM_LOGIN_OTP', 'email')
    monkeypatch.setenv('RESEND_API_KEY', 're_test')
    monkeypatch.setenv('CRM_ADMIN_MFA', 'off')
    return mails


@pytest.fixture
def make(api, tmp_path):
    _, engine, _ = api
    made = []
    def create(role='admin'):
        email = role + '@otp.invalid'
        provision(engine, email, PASSWORD, role, '', recovery_verified=True)
        settings = Settings(str(engine.url), 'https://crm.example.test', uploads=tmp_path, environment='development', auth_realm='')
        client = TestClient(create_app(settings, engine, recovery_sender=lambda *a: None), base_url=settings.origin)
        client.headers['Origin'] = settings.origin; made.append(client)
        return client, email
    yield create, engine
    for c in made: c.close()


def login(client, email):
    return client.post('/api/auth/login', json={'email': email, 'password': PASSWORD})


def code_from(mail):
    return re.search(r'\b(\d{6})\b', mail['text']).group(1)


def test_admin_gets_code_by_email_and_signs_in_on_the_existing_screen(sent, make):
    create, engine = make
    client, email = create('admin')
    r = login(client, email)
    assert r.status_code == 202 and r.json()['mfa_required'] is True and r.json()['sent_to'].endswith('@otp.invalid')
    assert sent[0]['to'] == [email] and client.get('/api/auth/me').status_code == 401
    code = code_from(sent[0])
    with engine.connect() as db:
        assert code not in str(db.execute(select(mfa_challenges)).all())  # only a hash is stored
    assert client.post('/api/auth/mfa/verify', json={'code': code}).status_code == 200
    assert client.get('/api/auth/me').json()['role'] == 'admin'
    assert client.post('/api/auth/mfa/verify', json={'code': code}).status_code == 401  # used once


def test_wrong_codes_are_limited_to_five(sent, make):
    create, _ = make
    client, email = create('admin')
    login(client, email); code = code_from(sent[0])
    wrong = '000000' if code != '000000' else '111111'
    for _ in range(5):
        assert client.post('/api/auth/mfa/verify', json={'code': wrong}).status_code == 401
    assert client.post('/api/auth/mfa/verify', json={'code': code}).status_code == 401
    assert client.get('/api/auth/me').status_code == 401


def test_wrong_password_sends_nothing(sent, make):
    create, _ = make
    client, email = create('admin')
    assert client.post('/api/auth/login', json={'email': email, 'password': 'wrong password here'}).status_code == 401
    assert sent == []


def test_other_roles_sign_in_directly_unless_listed(sent, make, monkeypatch):
    create, _ = make
    client, email = create('reader')
    assert login(client, email).status_code == 200 and sent == []
    monkeypatch.setenv('CRM_LOGIN_OTP_ROLES', 'admin,reader')
    client.post('/api/auth/logout')
    assert login(client, email).status_code == 202 and len(sent) == 1


def test_send_failure_signs_nobody_in(sent, make, monkeypatch):
    create, engine = make
    class Bad:
        is_success = False
    monkeypatch.setattr(email_otp.httpx, 'post', lambda *a, **k: Bad())
    client, email = create('admin')
    assert login(client, email).status_code == 503
    assert client.get('/api/auth/me').status_code == 401
    with engine.connect() as db:
        assert db.execute(select(mfa_challenges)).first() is None


def test_switched_off_means_plain_password(make, monkeypatch):
    monkeypatch.delenv('CRM_LOGIN_OTP', raising=False); monkeypatch.setenv('CRM_ADMIN_MFA', 'off')
    create, _ = make
    client, email = create('admin')
    assert login(client, email).status_code == 200
