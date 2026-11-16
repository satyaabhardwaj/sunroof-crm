# Putting Sunrooof on Vercel + Supabase (step by step)

17 November 2026. Every command, in order. Run them in **Terminal on your Mac, in the project folder**. Approved by the owner on 16 Nov ("deploy on my vercel for now").

**How it fits together:** two Vercel projects from this same folder, and one Supabase project.

| Piece | Where | Name |
|---|---|---|
| Screens (Next.js) | Vercel project | `sunrooof-web` |
| Backend (FastAPI) | Vercel project | `sunrooof-api` |
| Database + private file storage | Supabase project (the temporary one is in **Sydney, ap-southeast-2**, so the backend runs in Vercel's Sydney region `syd1`; when moving to the company Supabase in Mumbai, change `regions` in `vercel.api.json` to `bom1`) | `sunrooof` |

After this your Mac can be off. People open the `sunrooof-web` address.

**Rule for secrets:** passwords and keys go only into `.local/hosted.env` on your Mac and into Vercel's settings page. Never into chat or git.

---

## 0. Open Terminal in the project folder

```bash
cd "/Users/magppie/Documents/PROJECT FINAL 2 SUNROOF"
```

## 1. Install the Vercel command and log in (once)

```bash
npm install -g vercel@latest
```

```bash
vercel login
```

Your browser opens; sign in to your Vercel account there.

## 2. Create the Supabase project (in the browser)

1. Go to https://supabase.com/dashboard → **New project**. Name `sunrooof`, region **South Asia (Mumbai)**. Choose a strong database password and save it in your password manager.
2. When it's ready, open **SQL Editor** → **New query**, paste the contents of `supabase/migrations/202610190001_private_uploads.sql`, and click **Run**. This creates the **private** file bucket `crm-uploads`.
3. Keep these pages open; you'll copy from them in step 3:
   - **Project Settings → API:** Project URL, `service_role` key
   - **Project Settings → Database → Connection string:** the **Direct** one and the **Transaction pooler** one

## 3. Fill in your setup file (on your Mac only)

```bash
mkdir -p .local && cp deploy/hosted.env.example .local/hosted.env && open -e .local/hosted.env
```

Fill in every line using the notes in the file. Two values you make yourself:

```bash
python3 -c "import uuid; print(uuid.uuid4())"
```

```bash
.venv/bin/python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Leave `DATABASE_URL` for step 5 (it needs the `crm_app` password you choose there). Leave `CRM_ORIGIN` and `CRM_PUBLIC_URL` until step 6 shows the real addresses (the defaults `https://sunrooof-api.vercel.app` and `https://sunrooof-web.vercel.app` are right if those names are free).

Load the file into this Terminal window (repeat this line in any new window):

```bash
set -a; source .local/hosted.env; set +a
```

## 4. Create the database tables

```bash
.venv/bin/alembic upgrade head
```

```bash
.venv/bin/alembic current
```

It should end with `0007 (head)`.

## 5. A least-privilege database user for the app, then the empty workspace

The command asks you to type a new password for `crm_app` (24+ characters). Replace `HOST/DATABASE` with the host and database from your **Direct** connection string, e.g. `db.abcdefgh.supabase.co/postgres`.

```bash
.venv/bin/python -m backend.runtime_role --role crm_app --confirm-target "HOST/DATABASE"
```

Every line should say PASS. Now put `crm_app` and that password into `DATABASE_URL` in `.local/hosted.env` (pooler, port 6543, user `crm_app.<project-ref>`), save, and reload:

```bash
set -a; source .local/hosted.env; set +a
```

```bash
.venv/bin/python -m backend.sunroof_init --confirm-target "HOST/DATABASE"
```

## 6. Create the two Vercel projects and deploy

```bash
vercel project add sunrooof-api
```

```bash
vercel project add sunrooof-web
```

In the browser, open **Vercel → sunrooof-api → Settings → Environment Variables** and add, for **Production**, every name from `.local/hosted.env` **except** `MIGRATION_DATABASE_URL` (copy the values from your file). Then in **sunrooof-web → Settings → Environment Variables** add one variable:

| Name | Value |
|---|---|
| `CRM_BACKEND_URL` | the sunrooof-api address, e.g. `https://sunrooof-api.vercel.app` |

Deploy the backend, then the screens. The backend script copies only the backend code into `.vercel-api-build/` (no `.env` files, no Next.js) and deploys that, so Vercel builds it as FastAPI:

```bash
sh scripts/deploy_api.sh
```

```bash
vercel deploy --prod --project sunrooof-web
```

Each prints its address. If the addresses differ from what you put in `CRM_ORIGIN`, `CRM_PUBLIC_URL` or `CRM_BACKEND_URL`, correct them in Vercel (and in `.local/hosted.env`) and run the two deploy commands again.

Check the backend answers:

```bash
curl -s "$CRM_ORIGIN/api/health"
```

It should print `{"status":"ok","backend":"fastapi"}`.

## 7. Create the logins and link each to its department

One per person. These commands connect through `DATABASE_URL`, so the target is the **pooler** host from that line (for the current project `aws-0-ap-southeast-2.pooler.supabase.com/postgres`), not the direct `db.…` host. It asks for the password at a hidden prompt (16+ characters). Admins use `--role admin` and must set up an authenticator app at first sign-in.

```bash
.venv/bin/python -m backend.provision_user --email you@company.com --role admin --confirm-target "POOLER-HOST/postgres"
```

```bash
.venv/bin/python -m backend.provision_user --email accounts@company.com --role assigned --confirm-target "POOLER-HOST/postgres"
```

Sign in at the `sunrooof-web` address as the admin, set up the authenticator, then as Design Head add the designers and visit people (Design Head → Team, or Rules → Read staff from Zoho). Then link each login (designers and visit people need their staff id):

```bash
.venv/bin/python -m backend.sunroof_member --list --confirm-target "POOLER-HOST/postgres"
```

```bash
.venv/bin/python -m backend.sunroof_member --email designer@company.com --department design --staff-id STAFF-ID --confirm-target "POOLER-HOST/postgres"
```

```bash
.venv/bin/python -m backend.sunroof_member --email accounts@company.com --department accounts --confirm-target "POOLER-HOST/postgres"
```

Departments: `design`, `design-head`, `measurement`, `accounts`, `factory`.

## 7a. Sign-in code by email (Resend), no authenticator app

Owner's choice, 17 Nov 2026. With `CRM_ADMIN_MFA=off` admins are not asked to set up an authenticator app. With `CRM_LOGIN_OTP=email`, after the right password an admin gets a 6-digit code by email (valid 10 minutes, 5 tries, one use) and types it on the same "Verify your sign-in" screen. Other roles sign in with the password only, unless added to `CRM_LOGIN_OTP_ROLES` (for example `admin,assigned`).

1. Sign up at resend.com, open **API Keys → Create API key** (Sending access) and paste it into `RESEND_API_KEY` in `.local/hosted.env`.
2. Until you verify a domain in Resend (**Domains → Add**, e.g. magppie.com), Resend only delivers to the email address you signed up with, from `onboarding@resend.dev`. After verifying, set `LOGIN_OTP_FROM=Sunrooof CRM <crm@magppie.com>`.
3. Copy the settings to Vercel and redeploy the backend:

```bash
.venv/bin/python scripts/push_vercel_env.py
```

```bash
sh scripts/deploy_api.sh
```

If `CRM_LOGIN_OTP=email` is set but the key is missing or Resend refuses, admin sign-in stops with "Could not send the sign-in code" (it never lets anyone in without the code). To switch codes off, set `CRM_LOGIN_OTP=off` in Vercel and redeploy.

Note: the sign-in screen is a pre-built file in `backend/web/assets/` (git-ignored; its source was removed in `12be376`). Keep that folder; the backend deploy copies it from this Mac.

## 8. Quick check on the live address

Sign in as each person once on a phone and a laptop. Upload a photo as a visit person (it goes straight to Supabase), open it as the designer, and send one test link (with `MAIL_TEST_EMAIL` set it arrives only in your test inbox).

## Later changes

After any code change:

```bash
sh scripts/deploy_api.sh
```

```bash
vercel deploy --prod --project sunrooof-web
```

After a new database migration, load `.local/hosted.env` and run `.venv/bin/alembic upgrade head`, then `backend.runtime_role` again.

## Still missing on day one

- **Real orders:** there is no import from Zoho/Sales yet (orders arrive only through that import). Until it exists the CRM is empty apart from staff. This is the next piece of work.
- Open business decisions: see `SUNROOOF_CRM_IMPROVEMENT_REPORT.md` section 7.
