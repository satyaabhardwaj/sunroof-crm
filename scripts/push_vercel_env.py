"""Copy the settings from .local/hosted.env into the two Vercel projects (operator, on this Mac).

  sunrooof-api: every filled-in value except MIGRATION_DATABASE_URL (that one stays on this Mac).
  sunrooof-web: CRM_BACKEND_URL = the backend address (CRM_ORIGIN).

Values go from the file straight to the Vercel CLI (stdin); nothing is printed. Re-run any time; it overwrites.

  .venv/bin/python scripts/push_vercel_env.py
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENV = ROOT / '.local' / 'hosted.env'
LOCAL_ONLY = {'MIGRATION_DATABASE_URL'}
PLAIN = {'CRM_ENV', 'CRM_ADMIN_MFA', 'CRM_LOGIN_OTP', 'CRM_LOGIN_OTP_ROLES', 'LOGIN_OTP_FROM', 'CRM_ORIGIN', 'CRM_PUBLIC_URL', 'CRM_STORAGE_BACKEND', 'SUPABASE_URL', 'SUPABASE_UPLOADS_BUCKET',
         'SMTP_HOST', 'SMTP_PORT', 'MAIL_FROM', 'FACTORY_EMAIL', 'MAIL_TEST_EMAIL', 'ZOHO_ACCOUNTS_URL', 'ZOHO_API_DOMAIN', 'CRM_BACKEND_URL'}


def read_env():
    values = {}
    for line in ENV.read_text().splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            k, v = line.split('=', 1)
            if v.strip(): values[k.strip()] = v.strip()
    return values


def push(vercel, project, name, value):
    kind = '--no-sensitive' if name in PLAIN else '--sensitive'
    r = subprocess.run([vercel, 'env', 'add', name, '--environment', 'production', '--project', project, kind, '--force', '--yes'],
                       input=value + '\n', text=True, capture_output=True, cwd=ROOT)
    ok = r.returncode == 0
    print(f"  {'ok  ' if ok else 'FAIL'} {project}: {name}" + ('' if ok else ' — ' + (r.stderr.strip().splitlines() or ['?'])[-1][:160]))
    return ok


def main():
    if not ENV.is_file(): raise SystemExit('Missing .local/hosted.env')
    vercel = shutil.which('vercel') or shutil.which('vercel', path=os.environ.get('PATH', '') + ':' + str(Path.home() / '.local/node/bin'))
    if not vercel: raise SystemExit('The vercel command is not installed (npm install -g vercel@latest).')
    env = read_env()
    missing = [k for k in ('CRM_ENV', 'CRM_ORIGIN', 'CRM_PUBLIC_URL', 'CRM_AUTH_REALM', 'CRM_MFA_ENCRYPTION_KEY', 'DATABASE_URL',
                           'CRM_STORAGE_BACKEND', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_UPLOADS_BUCKET') if k not in env]
    if missing: raise SystemExit('Fill these in .local/hosted.env first: ' + ', '.join(missing))
    print('sunrooof-api:')
    results = [push(vercel, 'sunrooof-api', k, v) for k, v in env.items() if k not in LOCAL_ONLY]
    print('sunrooof-web:')
    results.append(push(vercel, 'sunrooof-web', 'CRM_BACKEND_URL', env['CRM_ORIGIN'].rstrip('/')))
    print('All settings copied.' if all(results) else 'Some settings failed (see FAIL lines).')


if __name__ == '__main__':
    main()
