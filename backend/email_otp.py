"""Email sign-in codes sent through Resend (owner's choice, 17 Nov 2026: no authenticator app, a code by email instead).

Turned on with CRM_LOGIN_OTP=email and RESEND_API_KEY. After a correct password, the roles in CRM_LOGIN_OTP_ROLES
(default: admin) get a 6-digit code by email, valid 10 minutes, 5 tries. The code is never stored: the challenge row keeps
only a hash of (secret cookie value + code), so neither the database nor the cookie alone is enough.
Rows live in crm_mfa_challenges (no migration); the authenticator check can never accept them, because their
factor fingerprint never matches an authenticator secret.
"""
import hmac
import os
import secrets
import time
import httpx
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, insert, delete, update, inspect
from . import auth
from .models import credentials, users, mfa_challenges, mfa_factors
from .repository import event
from .recovery import allow

# Same cookie and screen as the authenticator step: /api/auth/mfa/verify hands email challenges to EmailOtp.check.
COOKIE = 'crm_mfa_challenge'
LIFETIME = 600
RESEND_URL = 'https://api.resend.com/emails'


class OtpCode(BaseModel):
    model_config = ConfigDict(extra='forbid')
    code: str = Field(min_length=6, max_length=12)


def enabled():
    return os.environ.get('CRM_LOGIN_OTP', '').strip().lower() == 'email'


def roles():
    return {r.strip() for r in os.environ.get('CRM_LOGIN_OTP_ROLES', 'admin').split(',') if r.strip()}


def fingerprint(value, code):
    return auth.digest('email-otp:' + value + ':' + code)


def mask(email):
    name, _, domain = email.partition('@')
    return (name[:2] + '•' * max(1, len(name) - 2)) + '@' + domain


def send(email, code):
    key = os.environ.get('RESEND_API_KEY', '')
    if not key: raise HTTPException(503, 'Sign-in codes are not set up yet (RESEND_API_KEY).')
    sender = os.environ.get('LOGIN_OTP_FROM', '') or 'Sunrooof CRM <onboarding@resend.dev>'
    text = f'Your Sunrooof CRM sign-in code is {code}\n\nIt works for 10 minutes. If you did not try to sign in, change your password.'
    html = (f'<p>Your Sunrooof CRM sign-in code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">{code}</p>'
            '<p>It works for 10 minutes. If you did not try to sign in, change your password.</p>')
    try:
        r = httpx.post(RESEND_URL, headers={'Authorization': 'Bearer ' + key}, timeout=15,
                       json={'from': sender, 'to': [email], 'subject': f'{code} is your Sunrooof CRM sign-in code', 'text': text, 'html': html})
    except httpx.HTTPError:
        raise HTTPException(503, 'Could not send the sign-in code. Try again.') from None
    if not r.is_success: raise HTTPException(503, 'Could not send the sign-in code. Try again.')


class EmailOtp:
    def __init__(self, engine, settings, realm):
        self.engine, self.settings, self.realm = engine, settings, realm

    def required(self, db, uid):
        if not enabled(): return False
        role = db.scalar(select(users.c.role).where(users.c.id == uid))
        return role in roles()

    def start(self, db, uid):
        """Store a challenge and email the code. Returns the 202 response to send."""
        row = db.execute(select(credentials).where(credentials.c.user_id == uid)).mappings().one()
        value, code = secrets.token_urlsafe(32), f'{secrets.randbelow(10**6):06d}'
        now = int(time.time())
        db.execute(delete(mfa_challenges).where(mfa_challenges.c.expires <= now))
        db.execute(insert(mfa_challenges).values(hash=auth.digest(value), user_id=uid, realm=self.realm,
            password_fingerprint=auth.digest(row['password_hash']), factor_fingerprint=fingerprint(value, code),
            expires=now + LIFETIME, attempts=0))
        send(row['email'], code)
        response = JSONResponse({'mfa_required': True, 'otp_required': True, 'sent_to': mask(row['email'])}, status_code=202)
        response.set_cookie(COOKIE, value, httponly=True, secure=self.settings.origin.startswith('https:'),
                            samesite='strict', max_age=LIFETIME, path='/')
        response.delete_cookie('crm_session', path='/')
        return response

    def pending(self, value):
        """True when the challenge cookie belongs to an email code (its user has no authenticator switched on)."""
        if not enabled() or not value: return False
        with self.engine.connect() as db:
            uid = db.scalar(select(mfa_challenges.c.user_id).where(mfa_challenges.c.hash == auth.digest(value)))
            if uid is None: return False
            if not inspect(db).has_table('crm_mfa'): return True
            return not db.scalar(select(mfa_factors.c.enabled).where(mfa_factors.c.user_id == uid))

    def register(self, app):
        @app.post('/api/auth/otp/verify')
        def verify(body: OtpCode, request: Request):
            return self.check(request.cookies.get(COOKIE, ''), body.code)

    def check(self, value, code):
            hashed = auth.digest(value)
            code = code.strip().replace(' ', '')
            with self.engine.connect() as db:
                candidate = db.execute(select(mfa_challenges).where(mfa_challenges.c.hash == hashed)).mappings().first()
            if not value or not candidate: raise HTTPException(401, 'The code has expired. Sign in again.')
            if not allow(self.engine, candidate['user_id'], 'otp.verify', 10): raise HTTPException(429, 'Too many attempts. Try again later.')
            token = None
            with self.engine.begin() as db:
                row = db.execute(select(credentials).join(users, users.c.id == credentials.c.user_id)
                    .where(credentials.c.user_id == candidate['user_id'], users.c.active == 1).with_for_update(of=credentials)).mappings().first()
                challenge = db.execute(select(mfa_challenges).where(mfa_challenges.c.hash == hashed)).mappings().first()
                if (row and challenge and challenge['realm'] == self.realm and challenge['expires'] > int(time.time())
                        and challenge['attempts'] < 5 and challenge['password_fingerprint'] == auth.digest(row['password_hash'])):
                    if self.realm: auth.require_realm(db, row['user_id'], self.realm)
                    db.execute(update(mfa_challenges).where(mfa_challenges.c.hash == hashed).values(attempts=challenge['attempts'] + 1))
                    if code.isdigit() and len(code) == 6 and hmac.compare_digest(challenge['factor_fingerprint'], fingerprint(value, code)):
                        db.execute(delete(mfa_challenges).where(mfa_challenges.c.hash == hashed))
                        token = auth.issue(db, row['user_id'], auth.SESSION_IDLE_SECONDS, self.realm)
                        event(db, row['user_id'], 'otp.login')
            if token is None: raise HTTPException(401, 'That code is wrong or has expired.')
            response = JSONResponse({'ok': True})
            response.set_cookie('crm_session', token, httponly=True, secure=self.settings.origin.startswith('https:'),
                                samesite='strict', max_age=auth.SESSION_IDLE_SECONDS, path='/')
            response.delete_cookie(COOKIE, path='/')
            return response
