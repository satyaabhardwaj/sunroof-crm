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

## Sales go-live (checked 9 Dec 2026, evening)

The owner approved the designs (Sameer's pages, each sales manager's page, the artifacts). The artifacts are built from the CRM's own sales pages, so the CRM already has every approved design; there is nothing to copy back. Locally it runs on 4303 (frontend, production build) and 4301 (backend). Nothing below happens without the owner's yes.

**Where things stand**

| | State on 9 Dec 2026 |
|---|---|
| Sales pages | Master Sheet, Master data, Sales managers, Dashboard, Incentives, Recent changes, an SM's own page: all load with today's data |
| Grip sheet → CRM | Imported once on 9 Dec (1,495 rows, 883 matched to Zoho deals, 601 CRM-only leads, December openings); **pull switched off 10 Dec** (owner: everyone works in the CRM, only the CRM pushes to Zoho) |
| CRM → Grip sheet | Not needed (owner, 10 Dec) |
| Zoho → CRM | Read only, every 5 min (Calls, Leads, Deals, Tasks); the local copy has all 8,377 Zoho deals |
| CRM → Zoho | Dry run (`ZOHO_PUSH=dry_run`); the link answers (`python -m backend.zoho_push check`: Deals, Notes, Orders V2, Payment Milestones reachable); 0 changes queued |
| Closed on the sheet, not in Zoho | 255 leads (₹13 Cr): 170 not in Zoho at all, 33 open in Zoho, 52 with only a "POST-…" order. The owner: leave Zoho out; the sales managers fill the closure form in the CRM, which goes to Zoho only at S7 |
| Logins | `.local/sales-logins.csv` has Sameer and 13 sales managers, **no emails yet** |
| Sign-in | Off on this Mac (`CRM_LOCAL_NO_LOGIN=1`) |
| Code | Sales work committed on `final-crm-sales-2026-12-08` (pushed, not merged). The PSM dashboard (migration `0019`, `backend/psm_dashboard.py`, `src/components/psm`) is still uncommitted from its own session: commit it before any hosted deploy, since migration `0020` follows `0019` |

**Steps, in order**

| # | Step | Command / where | Who | Done |
|---|---|---|---|---|
| S0 | Back up the database | `scripts/backup_postgres.py` ([OPERATIONS](OPERATIONS.md)) | Operator | ☐ |
| S1 | Fill each person's email in `.local/sales-logins.csv` (Sameer + 13 sales managers; Ayush, Kaushika, Rishab, Vrinda, Mrinal, Bhanu, Prince have Grip tabs but no Master Sheet tab: add them only if they still sell) | the file, on this Mac | Owner | ☐ |
| S2 | Create and link their logins | `python -m backend.sales_logins apply` | Operator | ☑ 10 Dec, locally: 14 logins on **test emails** (`<name>@sales.test`) with the owner's pattern `<first name>@sunrooof#sales`, list in `.local/sales-logins-passwords.txt`. **Before go-live:** swap in the official emails (owner to send) and give everyone their own password (the pattern is guessable) |
| S3a | Preview on Vercel + Supabase | pages https://sunrooof-crm.vercel.app, backend https://sunrooof-crm-api.vercel.app (Vercel team Tech-sunrooof, projects `sunrooof-crm`, `sunrooof-crm-api`); Supabase org Sunrooof, project `sunrooof-crm`, Mumbai; migrations at 0027, every table locked from the public API, app login `crm_app`; secrets in `.local/supabase-crm.env` and `.local/vercel-preview.env` (this Mac only) | Operator | ☑ 10 Dec: deployed with **no client data** (Zoho keys not set); 14 sales sign-ins on test emails and Satya's admin sign-in work there |
| S3b | Data on the hosted CRM | `scripts/copy_to_supabase.py` | Operator | ☑ 10 Dec: all CRM data, every Zoho module whole except Leads, Calls and Tasks (only those changed since 15 Oct 2026: the free plan's 500 MB); 310 MB. Zoho keys on Vercel, hourly read working. **After Supabase Pro (owner: buying 11 Dec):** run the script again without `--recent` for the full history |
| S3 | Choose where it runs | — | Owner | ☑ 9 Dec: Vercel + Supabase |
| S4 | Turn sign-in on: remove `CRM_LOCAL_NO_LOGIN=1` from `.env.local`, restart the backend; each person signs in once on laptop and phone | `.env.local` | Operator | ☐ |
| S5 | ~~Grip sheet both ways~~: dropped 10 Dec (owner: the team works only in the CRM) | — | — | — |
| S6 | A Zoho key with write permission (`ZohoCRM.modules.ALL`) in `.local/zoho.env`; confirm the stage map (`backend/zoho_push_map.json`) and try one batch on a Zoho sandbox | Zoho API console | Owner + operator | ☐ |
| S7 | Zoho writes on: `ZOHO_PUSH=live`, restart; batches every 3 hours, at once when a deal is closed, approved and finalised. Decide first whether the 601 CRM-only leads become Zoho deals (today: never sent) | `.env.local` | Owner's yes | ☐ |
| S8 | Smoke test with real logins: Sameer sets a disposition, a sales manager moves a lead and fills a closure form, Accounts confirms a payment | — | One person per team | ☐ |
| S10 | **Reminder (owner, 10 Dec 2026): lower the Zoho read cost.** Now hourly for every module, about 330 Zoho API calls a day (10 Dec 2026, was 900; `backend/zoho_pull_plan.json`); to cut later: longer gaps outside peak hours, Deals with fewer fields, or Zoho notifications instead of reading on a timer (a Zoho setting: owner's yes) | `backend/zoho_pull_plan.json` | Owner + developer | ☐ |
| S9 | Refresh or retire the artifacts (they hold the 9 Dec 16:45 data) | `tools/sales-artifact` | Operator | ☐ |
