import os
import time
import json
from pathlib import Path
from urllib.parse import urlsplit
from fastapi import FastAPI, Request, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, FileResponse, RedirectResponse, HTMLResponse
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import create_engine, select, update, delete, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.pool import NullPool
from .config import Settings, ROOT
from .models import clients, state, grants, sessions, credentials, auth_sessions, users
from . import auth, repository
from core.security import public_file

class Login(BaseModel):
    model_config = ConfigDict(extra='forbid')
    email: str = Field(min_length=3,max_length=320)
    password: str = Field(min_length=1,max_length=1024)

class ClientChange(BaseModel):
    model_config = ConfigDict(extra='forbid')
    version: int = Field(ge=0,strict=True)
    payload: dict

def create_app(settings=None, engine=None, authenticator=None, recovery_sender=None):
    settings = settings or Settings.load()
    engine = engine or create_engine(settings.database_url, pool_pre_ping=True, poolclass=NullPool,
                                    connect_args={'prepare_threshold':None,'connect_timeout':10})
    app = FastAPI(title='SUNROOF CRM', version='0.1.0', docs_url=None, redoc_url=None, openapi_url=None)
    app.state.engine = engine
    realm = settings.auth_realm if settings.environment != 'development' else ''
    provider = authenticator or (lambda email,password: auth.authenticate(engine,email,password,realm))

    @app.exception_handler(HTTPException)
    async def http_error(request,error):
        return JSONResponse(error.detail if isinstance(error.detail,dict) else {'error':error.detail},status_code=error.status_code)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request,error):
        return JSONResponse({'error':'Invalid request fields.'},status_code=422)

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request,error):
        return JSONResponse({'error':'Database unavailable. Contact your administrator.'},status_code=503)

    @app.middleware('http')
    async def boundaries(request, call_next):
        if request.headers.get('host') != urlsplit(settings.origin).netloc:
            return JSONResponse({'error':'Unrecognized host.'},status_code=403)
        if request.method not in ('GET','HEAD','OPTIONS'):
            if request.headers.get('origin') != settings.origin or request.headers.get('sec-fetch-site') == 'cross-site':
                return JSONResponse({'error':'Same-origin request required.'},status_code=403)
            size = 0
            chunks = []
            async for chunk in request.stream():
                size += len(chunk)
                if size > 25*1024*1024:
                    return JSONResponse({'error':'Request too large.'},status_code=413)
                chunks.append(chunk)
            request._body = b''.join(chunks)
        response = await call_next(request)
        response.headers['Cache-Control']='no-store'
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['X-Frame-Options']='DENY'
        response.headers['Referrer-Policy']='no-referrer' if request.url.path in ('/reset-password', '/forgot-password') else 'same-origin'
        return response

    def local_mode(request):
        """Local mode (8 Dec 2026, the owner: "no sign-in page on this Mac for now"): CRM_LOCAL_NO_LOGIN=1 in .env.local.
        Honoured only in development and only for requests from this Mac itself (the servers listen on 127.0.0.1 only)."""
        return (os.environ.get('CRM_LOCAL_NO_LOGIN') == '1' and settings.environment == 'development'
                and request.client is not None and request.client.host in ('127.0.0.1', '::1'))

    def signed_in(db, request):
        try:
            return auth.identity(db,request.cookies.get('crm_session'),realm)
        except HTTPException as error:
            if error.status_code != 401 or request.cookies.get('crm_session') or not local_mode(request):
                raise  # a real login whose session ended signs in again; it never turns into the admin
            # No session at all in local mode: the local admin, as if signed in.
            user = db.execute(select(users).where(users.c.role == 'admin', users.c.active == 1).order_by(users.c.id).limit(1)).mappings().first()
            if not user:
                raise
            return dict(user, local=True)

    from .mfa import MFA
    mfa = MFA(engine, settings)
    # Enrolment routes and /api/auth/me only need a session; everything else goes through who().
    mfa.register(app, signed_in)
    from .email_otp import EmailOtp
    email_otp = EmailOtp(engine, settings, mfa.realm)
    email_otp.register(app)
    mfa.email_otp = email_otp

    def who(db, request):
        user = signed_in(db, request)
        if mfa.enrollment_required(db, user):
            raise HTTPException(403, {'error':'Set up your authenticator app to continue.','mfa_enrollment_required':True})
        return user

    @app.get('/api/health')
    def health():
        with engine.connect() as db:
            db.execute(select(state.c.id).limit(1))
        return {'status':'ok','backend':'fastapi'}

    @app.post('/api/auth/login')
    def login(body:Login):
        from .rate_limit import allow_login
        if not allow_login(engine,body.email):
            raise HTTPException(429,'Too many login attempts. Try again in a minute.')
        with engine.begin() as db:
            user_id,lifetime = (provider(body.email,body.password) if authenticator else
                               auth.authenticate(engine,body.email,body.password,realm,db))
            challenge=mfa.challenge(db,user_id)
            if challenge:
                response=mfa.cookie(JSONResponse({'mfa_required':True},status_code=202),'crm_mfa_challenge',challenge,300)
                response.delete_cookie('crm_session',path='/')
                return response
            if email_otp.required(db,user_id):
                return email_otp.start(db,user_id)
            lifetime=min(lifetime,auth.SESSION_IDLE_SECONDS)
            token=auth.issue(db,user_id,lifetime,realm)
            repository.event(db,user_id,'session.login')
        response=JSONResponse({'ok':True})
        response.set_cookie('crm_session',token,httponly=True,secure=settings.origin.startswith('https:'),samesite='strict',max_age=lifetime,path='/')
        return response

    @app.post('/api/auth/logout')
    def logout(request:Request):
        with engine.begin() as db:
            mfa.revoke_challenge(db,request.cookies.get('crm_mfa_challenge',''))
            token_hash=auth.digest(request.cookies.get('crm_session',''))
            # Explicit cleanup also works in the isolated SQLite demo without FK cascades.
            db.execute(delete(auth_sessions).where(auth_sessions.c.hash==token_hash))
            db.execute(delete(sessions).where(sessions.c.hash==token_hash))
        response=JSONResponse({'ok':True});response.delete_cookie('crm_session',path='/');response.delete_cookie('crm_mfa_challenge',path='/');return response

    @app.get('/api/auth/me')
    def me(request:Request):
        with engine.connect() as db:
            user = signed_in(db,request)
            email = db.execute(select(credentials.c.email).where(credentials.c.user_id==user['id'])).scalar_one_or_none()
            if user.get('local'):  # local mode: no session, so no idle sign-out either
                return {**user, 'email': email, 'localMode': True, 'mfa_enrollment_required': False}
            expires=db.scalar(select(sessions.c.expires).where(sessions.c.hash==auth.digest(request.cookies.get('crm_session',''))))
            return {**user, 'email': email, 'sessionExpiresAt': expires * 1000, 'mfa_enrollment_required': mfa.enrollment_required(db,user)}

    @app.post('/api/auth/activity')
    def activity(request:Request):
        # Only explicit user activity renews the idle deadline. GET polling never does.
        with engine.begin() as db:
            if signed_in(db,request).get('local'):
                return {'expiresAt': None, 'localMode': True}
            stamp=int(time.time()); key=auth.digest(request.cookies.get('crm_session',''))
            # Sessions from before the cap was added count from now; afterwards activity never renews past the cap.
            db.execute(update(sessions).where(sessions.c.hash==key,sessions.c.created.is_(None)).values(created=stamp))
            created=db.scalar(select(sessions.c.created).where(sessions.c.hash==key)) or stamp
            expires=min(stamp+auth.SESSION_IDLE_SECONDS, created+auth.SESSION_MAX_SECONDS)
            if expires<=stamp: raise HTTPException(401,'Your session has reached its 12-hour limit. Sign in again.')
            changed=db.execute(update(sessions).where(sessions.c.hash==key,sessions.c.expires>stamp).values(expires=expires))
            if changed.rowcount!=1: raise HTTPException(401,'Session expired. Sign in again.')
        response=JSONResponse({'expiresAt':expires*1000})
        response.set_cookie('crm_session',request.cookies['crm_session'],httponly=True,secure=settings.origin.startswith('https:'),samesite='strict',max_age=max(1,expires-stamp),path='/')
        return response

    @app.get('/api/store')
    def store(request:Request):
        with engine.connect() as db:
            user=who(db,request)
            if user['role']=='assigned': raise HTTPException(403,'Use the assigned-client workspace; full CRM access is restricted.')
            return repository.snapshot(db)

    @app.put('/api/store')
    async def save(request:Request):
        if len(await request.body())>5*1024*1024: raise HTTPException(413,'Store too large.')
        try: incoming=await request.json()
        except ValueError: raise HTTPException(400,'Invalid JSON.') from None
        with engine.begin() as db: return repository.save_legacy(db,who(db,request),incoming)

    @app.get('/api/clients')
    def list_clients(request:Request,offset:int=0,limit:int=50):
        if offset<0 or not 1<=limit<=100: raise HTTPException(422,'Invalid pagination.')
        with engine.connect() as db:
            user=who(db,request);query=select(clients).order_by(clients.c.position).offset(offset).limit(limit)
            if user['role']=='assigned': query=query.join(grants,grants.c.client_id==clients.c.id).where(grants.c.user_id==user['id'])
            return {'items':[dict(row) for row in db.execute(query).mappings()],'offset':offset,'limit':limit}

    @app.get('/api/clients/{client_id}')
    def get_client(client_id:str,request:Request):
        with engine.connect() as db:
            user=who(db,request);repository.allowed(db,user,client_id)
            row=db.execute(select(clients).where(clients.c.id==client_id)).mappings().first()
            if not row: raise HTTPException(404,'Client not found.')
            return dict(row)

    @app.put('/api/clients/{client_id}')
    def change_client(client_id:str,body:ClientChange,request:Request):
        if body.payload.get('id')!=client_id: raise HTTPException(422,'Client ID cannot change.')
        try: json.dumps(body.payload,allow_nan=False)
        except ValueError: raise HTTPException(422,'Invalid numeric value.') from None
        with engine.begin() as db:
            user=who(db,request);repository.allowed(db,user,client_id,write=True)
            # Serialize with legacy writes before checking the per-client version.
            db.execute(update(state).where(state.c.id==1).values(rev=state.c.rev+1))
            result=db.execute(update(clients).where(clients.c.id==client_id,clients.c.version==body.version).values(payload=body.payload,version=body.version+1))
            if result.rowcount!=1: raise HTTPException(409,'Client changed. Reload before saving.')
            repository.event(db,user['id'],'client.save',client_id)
        return {'ok':True,'version':body.version+1}

    @app.get('/api/measurement/requests')
    def measurement(request:Request,refresh:int=0):
        with engine.connect() as db:
            user=who(db,request)
            if user['role']=='assigned': raise HTTPException(403,'Live measurement requires workspace access.')
        from measurement.backend.connection import connection, ZohoError
        try: return connection.requests(refresh=refresh==1)
        except ZohoError as error: raise HTTPException(503,str(error)) from None

    from .sunroof import register as register_sunroof
    register_sunroof(app, engine, who, settings)

    # Zoho as a database: search, one record, mirror and push status (backend/zoho_api.py).
    from .zoho_api import register as register_zoho
    register_zoho(app, engine, who)
    # Sameer's dashboard: the Pipeline Grip sheet on the Zoho mirror (backend/sales_sheet.py).
    from .sales_sheet import register as register_sales_sheet
    register_sales_sheet(app, engine, who, settings)

    from .recovery import register_recovery
    register_recovery(app, engine, settings, recovery_sender)

    from .integrations import register
    register(app,engine,settings,who)

    # Measurement visits run by the CRM itself: board, team, checklists, revisits, and each person's own page.
    from .measurement_visits import register as register_visits
    register_visits(app,engine,settings,who)

    @app.get('/security')
    @app.get('/forgot-password')
    @app.get('/reset-password')
    @app.get('/login')
    def login_page(request: Request):
        # Local mode: nothing to sign in to, so drop any ended session and go straight in.
        if local_mode(request):
            response = RedirectResponse('/', status_code=307)
            response.delete_cookie('crm_session', path='/')
            return response
        return FileResponse(ROOT/'backend/web/login.html')

    @app.get('/login.js')
    def login_script(): return RedirectResponse('/auth-assets/login.js',status_code=307)

    @app.get('/session.js')
    def session_script(): return RedirectResponse('/auth-assets/session.js',status_code=307)

    @app.get('/auth-assets/{filename}')
    def auth_asset(filename:str):
        root=(ROOT/'backend/web/assets').resolve()
        target=(root/filename).resolve()
        if target.parent!=root or target.suffix not in {'.js','.css','.webp','.jpg'} or not target.is_file():  # photos: the sign-in backdrop
            raise HTTPException(404,'Not found.')
        return FileResponse(target)

    @app.get('/{path:path}')
    def static(path:str,request:Request):
        with engine.connect() as db:
            try: user=signed_in(db,request)
            except HTTPException: return RedirectResponse('/login',status_code=303)
            if mfa.enrollment_required(db,user): return RedirectResponse('/security',status_code=303)
        if not path: return RedirectResponse('/design/',status_code=303)
        if path.strip('/') in ('design', 'measurement', 'accounts', 'factory', 'design-head'):
            path = 'design/index.html'
        # A measurement person's own page (/my-visits) is the Measurement app in its "my visits" mode. Logins with
        # assigned-only access may open it and load its scripts and styles, but no department dashboard.
        if path=='my-visits': path='measurement/index.html'
        elif user['role']=='assigned' and path != 'design/index.html' and not path.startswith(('design/assets/','measurement/assets/','measurement/vendor/','measurement/common/','measurement/look.css','shared/')):
            raise HTTPException(403,'Assigned users access /api/clients; legacy dashboards require workspace access.')
        target=(ROOT/path).resolve()
        if target.is_dir(): target=target/'index.html'
        if not public_file(ROOT,target) or not target.is_file() or path.startswith('data/'):
            raise HTTPException(404,'Not found.')
        if target.suffix == '.html':
            html=target.read_text(encoding='utf-8-sig')
            return HTMLResponse(html.replace('</body>','<div id="session-root"></div><script type="module" src="/auth-assets/session.js"></script></body>'))
        return FileResponse(target)
    return app
