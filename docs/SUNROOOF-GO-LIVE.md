# Sunrooof go-live checklist

17 November 2026. What must be true before real people and real orders use the CRM, in order. Nothing here is done automatically; **no cloud deployment without the owner's approval** (`CLAUDE.md`). Hosting details: [DEPLOYMENT](DEPLOYMENT.md); security: [SECURITY](SECURITY.md).

## Two ways to start

| | A. Office trial on this Mac (fastest) | B. Hosted (Vercel + Supabase) |
|---|---|---|
| Who can open it | People on the same network, by this Mac's address | Anyone with the link and a login |
| Needs | This Mac on and awake; local Supabase running | Accounts, domains, secrets, owner approval |
| Client approval links | Work only for clients on the office network (or through a tunnel) | Work for clients anywhere |
| Recommended for | The first week with the team | After the trial |

## Steps (both ways)

| # | Step | Command / where | Who | Done |
|---|---|---|---|---|
| 1 | Back up the database before anything | `scripts/backup_postgres.py` ([OPERATIONS](OPERATIONS.md)) | Operator | ☐ |
| 2 | Run the database migrations (adds `0007`: session start time) | `npm run db:migrate` | Operator | ☐ |
| 3 | Fill the mailbox | `mail/keys.env` from `mail/keys.env.example` (SMTP, `MAIL_FROM`, `FACTORY_EMAIL`); keep `MAIL_TEST_EMAIL` set for day one so every email goes to one inbox you check | Owner | ☐ |
| 4 | Set the client link address | `CRM_PUBLIC_URL` = the address clients open (A: `http://<this-mac-ip>:4303`; B: the public https address) | Operator | ☐ |
| 5 | Rotate the Zoho keys exposed on 14 Nov, then put the new ones in `.local/zoho.env` | Zoho API console | Owner | ☐ |
| 6 | Read staff from Zoho (designers, installation managers), then set locations, regions, skills and targets | Design Head → Rules → Read staff from Zoho; Team tab | Design Head | ☐ |
| 7 | Create one login per person | `python -m backend.provision_user --email … --role assigned` (admins: `--role admin`) | Operator | ☐ |
| 8 | Link each login to its department (and staff record for designers and visit people) | `python -m backend.sunroof_member --list`, then `python -m backend.sunroof_member --email … --department design --staff-id …` | Operator | ☐ |
| 9 | Get real orders in | **Not built yet**: orders come from Sales/Zoho; needs the Zoho order import (module and "booked" stage to be confirmed by the owner) | Owner + developer | ☐ |
| 10 | Each department sets the money for its orders | Accounts → order → Order value and plan | Accounts | ☐ |
| 11 | Start the services | A: `Start CRM.cmd` equivalent on Mac (FastAPI on 4301) and `CRM_BACKEND_URL=http://127.0.0.1:4301 npm run build && npm run start` | Operator | ☐ |
| 12 | Smoke test with real logins | Each role signs in on a phone and a laptop; designer books a visit; Accounts verifies a test payment; Factory moves a test order | One person per team | ☐ |
| 13 | Turn off email test mode | Remove `MAIL_TEST_EMAIL` once real emails look right | Owner | ☐ |

## Already checked in development (16 Nov 2026)

- Full journey through all 20 stages with every role, and the refusals (wrong role, wrong order, missing reason, skipped step) — automated script on a fresh test database.
- Every role at laptop and phone size, light and dark, in a real headless browser: sign-in, landing on their workspace, opening an order, no server errors, no sideways scrolling, no tap target under 44 px.
- Backend tests, frontend tests, typecheck, lint, production build (results in `SUNROOOF_CRM_IMPROVEMENT_REPORT.md`).

## Decisions that use today's defaults until the owner decides

Rafter dispatch gate (SM 100%, AVP 100%, Founder 95%); large site size (not set); minimum skill 4; one visit per executive; dispatch done by the Factory login; measurement checklist typed by staff; sessions end 12 hours after sign-in and after 20 idle minutes.

## Sales go-live (9 Dec 2026)

Ready in the code, nothing live. Each step waits for the owner.

| # | Step | Command / where | Who | Done |
|---|---|---|---|---|
| S1 | Fill each person's email in `.local/sales-logins.csv` (Sameer and the 13 sales managers; made by `python -m backend.sales_logins template`) | the file, on this Mac | Owner | ☐ |
| S2 | Create and link their logins; temporary passwords land in `.local/sales-logins-passwords.txt` (share each privately) | `python -m backend.sales_logins apply` (hosted: with exported configuration and `--confirm-target`) | Operator | ☐ |
| S3 | Turn sign-in back on: remove `CRM_LOCAL_NO_LOGIN=1` from `.env.local`, restart the backend | `.env.local` | Operator | ☐ |
| S4 | Check the Zoho connection (GETs only; shows the next batch) | `python -m backend.zoho_push check` | Operator | ☑ 9 Dec: Deals, Notes, Orders V2, Payment Milestones reachable |
| S5 | A Zoho key with write permission (`ZohoCRM.modules.ALL`), replacing the read-only one in `.local/zoho.env` | Zoho API console | Owner | ☐ |
| S6 | Confirm the stage map (`backend/zoho_push_map.json`) and try one batch on a Zoho sandbox | `ZOHO_PUSH=live` on the sandbox only | Owner + operator | ☐ |
| S7 | Go live with Zoho writes: `ZOHO_PUSH=live` in `.env.local`, restart; batches every 3 hours, at once when a deal is closed, approved and finalised | `.env.local` | Owner's yes | ☐ |
| S8 | Choose where it runs: this Mac with a private https link, or Vercel + Supabase (gates B and C in DEPLOYMENT.md) | — | Owner | ☐ |
