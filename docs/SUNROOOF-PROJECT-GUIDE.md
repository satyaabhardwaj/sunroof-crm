# Sunrooof CRM: the complete project guide

Updated 16 November 2026. One place for everything: what the CRM does, how the workflow runs, every business rule, the code structure, the backend, the database, the screens, integrations, how to run it, what was decided in which meeting, and what is still open.

The brand is **Sunrooof** (three o's). Code folders and API paths keep the older `sunroof` spelling so nothing breaks.

Deeper references: [SUNROOOF-BACKEND-WORKFLOW](SUNROOOF-BACKEND-WORKFLOW.md) (rules in short), [NEXT-FRONTEND](NEXT-FRONTEND.md) (sign-in and proxy), [SECURITY](SECURITY.md), [DEPLOYMENT](DEPLOYMENT.md), [OPERATIONS](OPERATIONS.md), [SETUP](SETUP.md), [CHANGELOG](../CHANGELOG.md).

---

## Contents

1. [What the CRM is for](#1-what-the-crm-is-for)
2. [How the project came to be](#2-how-the-project-came-to-be)
3. [Architecture at a glance](#3-architecture-at-a-glance)
4. [Folder structure](#4-folder-structure)
5. [The database](#5-the-database)
6. [Sign-in, sessions and permissions](#6-sign-in-sessions-and-permissions)
7. [The workflow: 20 stages and their owners](#7-the-workflow-20-stages-and-their-owners)
8. [Business rules, step by step](#8-business-rules-step-by-step)
9. [Tasks and notifications](#9-tasks-and-notifications)
10. [API reference](#10-api-reference)
11. [The screens](#11-the-screens)
12. [Integrations: email, Zoho, WhatsApp](#12-integrations-email-zoho-whatsapp)
13. [Configuration and secrets](#13-configuration-and-secrets)
14. [Running it](#14-running-it)
15. [Tests and what has been verified](#15-tests-and-what-has-been-verified)
16. [Git and GitHub](#16-git-and-github)
17. [Decisions and where they came from](#17-decisions-and-where-they-came-from)
18. [Open questions and inputs still needed](#18-open-questions-and-inputs-still-needed)
19. [Not built yet](#19-not-built-yet)

---

## 1. What the CRM is for

Sunrooof's post-sales CRM. An order that Sales has booked arrives here and is followed until it is dispatched:

**design → measurement → drawings and client approval → production payment → factory → QC → packing → rafter and console dispatch.**

Six groups of people work in it, each in their own workspace on the same order record:

| Workspace | Who | Main work |
|---|---|---|
| Design | Designers | Book measurement, design, get client approval, collect payments, hand over to factory, request dispatch |
| Design Head | Shivang | Skill matrix, targets, assignment, approve drawing version 4 and later |
| Measurement | In-house Measurement Executives and Installation Managers | Visits: confirm, reschedule, on the way, reached, submit drawings and photos |
| Accounts | Accounts team | Verify or reject every payment |
| Factory | Factory (and, for now, the dispatch team) | Accept handover, production, QC, packing, ready to dispatch, dispatched |
| Admin | Administrators | See and act in every workspace |

New opportunities and orders are **not** created here; they come from Sales (Zoho today). The one exception: a designer can add an extra **area** (sub-order) under an existing project.

---

## 2. How the project came to be

| When | What |
|---|---|
| Oct 2026 | The Magppie CRM (this repository's origin): FastAPI backend, React departmental screens, local Supabase. Its business rules (money maths, payment plans, timeline) live in `shared/rules.js`. |
| 12–13 Nov 2026 | A Codex build turned it into a Sunrooof departmental CRM (Design, Design Head, Measurement, Accounts, Factory), then moved the frontend to Next.js with Clerk sign-in. Meeting review in `SUNROOOF-MEETING-UPDATES-2026-11-13.md`. |
| 14 Nov 2026 (this work, commit `fa7fcb8`) | Found that orders stopped at Drawings. Built drawing versions, client approval, key dates and Send to factory. Replaced Clerk with the CRM's own login through a Next.js proxy. Error messages fixed. |
| 14 Nov 2026 (commit `a745f0d`) | Whole backend workflow from the whiteboard and the owner's walkthrough: allocation from the skill matrix and revenue targets, measurement calendar and regions, client links with email and WhatsApp, payment gates, factory, QC loop, rafter-then-console dispatch, areas, Zoho staff sync, task list, Magppie-style bell, and six list views. |

Separate from `Documents/crm` (another build); nothing here touches it. The original Magppie business rules are preserved.

---

## 3. Architecture at a glance

```
 Browser (staff)                     Browser (client, no login)
     │                                        │
     ▼                                        ▼
 Next.js 15 app  (port 4303, src/)  ── /client/<token> ──┐
   • screens: Design, Design Head, Measurement,          │
     Accounts, Factory                                    │
   • /api/*, /login, /security … forwarded by            │
     src/lib/backend-proxy.ts (same-origin, cookie)       │
     │                                                    │
     ▼                                                    ▼
 FastAPI backend  (port 4301; QA copy on 4302, backend/)
   • backend/sunroof.py        endpoints, permissions, email, notifications, tasks
   • backend/sunroof_rules.py  stages, money, allocation, calendar (no web/db code)
   • backend/sunroof_zoho.py   read-only Zoho staff lookup
   • backend/app.py, auth.py, mfa.py, recovery.py  login, sessions, MFA, reset
     │                    │                       │
     ▼                    ▼                       ▼
 PostgreSQL           File storage            Outside services
 (local Supabase;     (local folder in        • company SMTP mailbox (mail/send.py)
  SQLite for the       preview; private        • Zoho CRM, read only
  QA copy)             Supabase bucket)        • WhatsApp: share links only
```

Key ideas:

- **One order record, many workspaces.** Every department reads and changes the same order. Each department only sees and does what belongs to it (Section 6).
- **One revision number guards every save.** If two people save at once, the second gets "Another team updated this order. Refresh and review…", and their form is kept.
- **Rules are separate from endpoints.** `sunroof_rules.py` holds every rule as plain functions, so each is tested on its own.
- **The browser never talks to FastAPI directly.** Next.js forwards requests with the login cookie and checks that writes come from the same site.

---

## 4. Folder structure

Only what matters for Sunrooof. The full Magppie map is in [ARCHITECTURE](ARCHITECTURE.md).

```
PROJECT FINAL 2 SUNROOF/
├── backend/                      FastAPI
│   ├── app.py                    app factory, login/logout, sessions, host/origin checks, static pages
│   ├── sunroof.py                ★ all Sunrooof endpoints (≈40), permissions, email, notifications, tasks
│   ├── sunroof_rules.py          ★ stages, tasks, money gates, Sales gaps, allocation, skill sheet, slots, regions, calendar
│   ├── sunroof_zoho.py           ★ read-only Zoho staff lookup + merge
│   ├── auth.py, mfa.py, recovery.py, rate_limit.py   sign-in, authenticator codes, password reset
│   ├── models.py                 database tables
│   ├── migrations/versions/      Alembic 0001–0006
│   ├── repository.py, storage.py data access, audit events, file storage
│   ├── config.py                 settings from environment variables
│   └── tests/test_sunroof.py     ★ 25 Sunrooof tests
├── src/                          Next.js 15 frontend (TypeScript)
│   ├── app/(dashboard)/          design, design-head, measurement, accounts, factory routes (+ placeholders)
│   ├── app/api/[...path]/        ★ proxy to FastAPI
│   ├── app/login, security, forgot-password, reset-password, auth-assets   CRM's own sign-in pages via proxy
│   ├── app/client/[...path]/     ★ public client approval link via proxy
│   ├── lib/backend-proxy.ts      ★ proxy + "who is signed in"
│   ├── lib/api-client.ts         axios client; shows the backend's error text; 401 → login
│   ├── hooks/use-idle-session.ts ★ 20-minute idle sign-out
│   ├── types/deal.ts             one set of types for orders, workspace, tasks, notices
│   └── components/deals/workflow/
│       ├── Departments.tsx       the department app: header, menus, client window
│       ├── Dashboard.tsx         work lists per department
│       ├── Views.tsx             ★ Cards, Table, Kanban, Calendar, Agenda, Status
│       ├── Inbox.tsx             ★ bell + task list
│       ├── DesignFlow.tsx        ★ design → client approval → dates → send to factory
│       ├── PaymentWindow.tsx, CashFlow.tsx, People.tsx, common.tsx, model.ts
│       └── styles/               tokens.css, look.css, departments.css (Sunrooof palette) …
├── mail/send.py                  company mailbox (SMTP); keys in mail/keys.env (not in git)
├── measurement/backend/          Zoho connection (token refresh, data centre checks) reused by sunroof_zoho.py
├── shared/rules.js               Magppie money maths and payment plans (source of the Sunrooof plans)
├── docs/                         this guide and the other docs
├── .local/                       git-ignored: QA database, Zoho credentials, research, screenshots
└── scripts/, supabase/, tests/   launcher, local Supabase config, frontend checks
```

★ = written or rewritten in the 14 Nov work.

---

## 5. The database

### Tables (PostgreSQL; Alembic migrations 0001–0006)

| Table | Holds |
|---|---|
| `crm_state` | **One row (`id = 1`)** with a `rev` number and a JSON `payload`. All Sunrooof data lives in `payload.sunroof`. |
| `crm_clients` | Magppie's client records (the older Sales CRM). |
| `crm_users` | Accounts: id, role (`admin`, `assigned`, `reader`), active. |
| `crm_credentials` | Email + password hash per user. |
| `crm_sessions`, `crm_auth_sessions` | Signed-in sessions (only a hash of the cookie is stored), expiry, realm. |
| `crm_auth_accounts` | Which environment ("realm") an account belongs to. |
| `crm_client_grants` | Per-client access for assigned users (Magppie). |
| `crm_audit` | Every change: who, what, when (`sunroof.department.update`, `sunroof.client.decision`, logins…). |
| `crm_mfa`, `crm_mfa_codes`, `crm_mfa_challenges` | Authenticator app secrets, backup codes, pending sign-in challenges. |
| `crm_recovery_emails`, `crm_password_resets` | Password recovery. |

Local development uses local Supabase PostgreSQL. The QA copy on this Mac uses SQLite (`.local/sunroof-qa/test-only.db`, disposable). Files go to a local folder in development and preview, and to the private `crm-uploads` Supabase bucket when hosted.

### Inside `payload.sunroof`

```
sunroof
├── orders[]            one per order (or area/sub-order)
├── designers[]         id ("zoho-<Zoho user id>" when from Zoho), name, location,
│                       skills{8 scores}, skillNotes, target, capacity, presence
├── workers[]           visit people: id, name, kind ("executive" | "installation_manager"),
│                       location, region ("Delhi NCR" | "Mumbai" for in-house executives), presence
├── members[]           login → department + staff record: {userId, department, staffId}
├── notifications[]     {id, to, orderId, reference, text, at}
│                       to = "designer:<id>" | "worker:<id>" | "dept:<department>"
├── seen{userId}        {at: last time the bell was opened, hidden: [notification ids]}
├── allocation          {monthlyTarget, minimumSkill, largeSquareFeet}
├── skillMatrix         last import: when, by whom, matched, missing
├── directory           Zoho staff snapshot (reference)
├── staffSyncedAt, staffSyncAdded
└── demo                true only in the demo/QA copy
```

### An order

| Group | Fields |
|---|---|
| Identity | `id`, `reference`, `client`, `aliases[]`, `customerId`, `projectId`, `opportunityId`, `parentId` + `area` (for an added area), `createdAt` |
| Client and site | `location`, `city`, `state`, `country`, `phone`, `email`, `shippingAddress`, `architect`, `poc`, `pocPhone`, `billingName` |
| Profile (for allocation) | `clientType` (`normal`, `hni`, `celebrity`), `projectType` (`residential`, `commercial`), `complex`, `squareFeet` |
| Products | `models[]` = `{code, quantity}` |
| Assignment | `designerId`, `assignedAt` |
| Stage | `stage` (coarse server stage, below), `designStartedAt`, `clientApproved`, `handedOverAt`, `pdiRequired`, `factoryAccepted`, `productionStartedAt`, `productionCompletedAt`, `qcPassedAt`, `packedAt` |
| Visits | `visits[]` = `{id, kind (measurement|pdi), workerId, start, end, status, reschedules, log[], departedAt, arrivedAt, lateMinutes, arrivalLocation, checklist[], documents[], reviewNote}` |
| Files | `documents[]` = `{id, kind (drawing|photo|cad|client_pdf), visitId, filename, mime}` |
| Drawings | `drawings[]` = `{version, cad, pdf, note, status, headNote, clientReason, submittedAt, share{link, email, mail, whatsapp, whatsappWeb, hash, expires}}` |
| Money | `value` (total payable, paise), `plan` (SM, AVP, Founder, Custom), `receivedBeforeDesign`, `dues{production, rafter, dispatch}` (optional explicit amounts), `receipts[]` = `{id, amount, milestone (production|rafter|dispatch), reference, date, destination (bank|management), mode, status (requested|confirmed|rejected), reason, notes}` |
| Dates | `dates{requiredDispatch, rafterDispatch, consoleDispatch, rafterInstallation, consoleInstallation, inauguration}` |
| Factory | `qc[]` = `{at, passed, reason, remedy (repair|replace)}`, `issues[]` |
| Dispatch | `dispatch{rafter{status, at, readyAt, dispatchedAt}, console{…}}`, status = requested → ready → dispatched |
| Tasks | `task` (open), `taskLog[]` (closed, last 50) |
| History | `history[]` = `{at, by, text}`: every change, in plain words |

Money is always stored in **paise** (whole numbers), never as decimals.

Server `stage` values: `assignment` → `measurement` → `drawings` → `handover` → `production` → `qc` → `packing` → `dispatch` → `dispatched`. The 20 named stages in Section 7 are worked out from these plus the order's details; they are not stored.

### What the workspace call adds

`GET /api/sunroof/workspace` returns, per order, computed fields: `stageInfo` (key, label, owner, detail, step N of 20), `journey` (one-line label), `gaps` (missing Sales fields), `search` (search text), `partCodes` (`REF-R`, `REF-C`), `cashFlow`, `balances`, `task`, and `flagged` on visits. It also returns `stages`, `slots`, `allocation`, `notifications`, `tasks`, and designers with `available`, `load`, `monthAssigned` and `monthTarget`.

---

## 6. Sign-in, sessions and permissions

**Sign-in** is the CRM's own (Clerk was removed on 14 Nov): email + password, optional authenticator app (MFA), password reset by email, change password. Sessions are an `httpOnly`, `SameSite=Strict` cookie; only its hash is stored. Sign-in attempts are limited to 20 per email address and 200 in total per minute.

- **20-minute idle sign-out.** Only real input (click, key, scroll, touch) renews the session, at most every 30 seconds. Background refreshes never do. Tabs share activity. Implemented on the server (`/api/auth/activity`) and in `src/hooks/use-idle-session.ts`.
- **Next.js proxy** (`src/lib/backend-proxy.ts`): forwards `/api/*`, the sign-in pages and `/client/*` to FastAPI. Writes are accepted only when the request's `Origin` is this site, then sent on with FastAPI's own origin (which FastAPI checks). Signed out → `/login`; authenticator setup required → `/security`; backend down → a notice.
- **FastAPI checks:** the `Host` header must be the configured origin; every write needs a same-origin `Origin`; requests are limited to 25 MB.

**Departments.** A login is linked to one department (and, for designers and visit people, to their staff record) through `members`. Admins see every workspace and can preview each; readers can look but not change anything.

| Department | Sees | Can do |
|---|---|---|
| design | Only orders assigned to them | Book visits, review visits, design, drawings, send to client, record client decision, client details, profile, dates, payments (submit), handover, request dispatch, add areas, report tasks |
| design-head | All orders | Everything Design can, plus assign/auto-assign, skill matrix, targets, regions, allocation settings, approve V4+, Zoho staff sync |
| measurement | Only orders with their own visits; **no money at all** | Confirm/decline (Installation Managers), reschedule (both, with who they spoke to), on the way, reached, upload drawings and photos, submit |
| accounts | All orders | Verify or reject payments (reason required), set value and plan |
| factory | Orders from handover onwards; totals only, no payment references | Accept, issue, production, QC, packed, change the required date, ready to dispatch, dispatched |
| admin | Everything | Everything |

Departments cannot be changed through the URL: the server ignores a `department=` request from anyone but admin and observers.

---

## 7. The workflow: 20 stages and their owners

From the whiteboard (13 Nov) and the owner's walkthrough (14 Nov). The designer sees every stage; the owner is whose move it is.

| # | Stage | Owner | Ends when |
|---|---|---|---|
| 1 | Designer to be assigned | Design Head / automatic | A designer is assigned |
| 2 | Measurement to be assigned | Designer | A visit is booked |
| 3 | Measurement in progress *(assigned · on the way · reached site · done, waiting for review · corrections)* | Measurement | The designer approves the visit |
| 4 | Measurement done | Designer | The designer clicks **Start design** (kept apart so waiting time is visible) |
| 5 | Design in progress | Designer | A drawing version is submitted |
| 6 | Approval pending *(with the client, or with the Design Head from V4)* | Designer | The client approves |
| 7 | Approved | Designer | Sent to factory |
| 8 | Production payment pending | Designer | A payment is submitted |
| 9 | Production payment verification | Accounts | Accounts confirms enough to reach the production gate |
| 10 | Handover to factory | Designer → Factory | Factory accepts |
| 11 | Production pending | Factory | Production starts |
| 12 | Production started *(also after a failed QC: repair or replace)* | Factory | Production complete |
| 13 | QC | Factory | QC passes (or fails → back to 12) |
| 14 | Ready & packed | Factory | Packed |
| 15 | Rafter dispatch payment *(then Console dispatch payment)* | Designer | Payment submitted |
| 16 | Rafter payment verification *(then console)* | Accounts | Confirmed → dispatch is requested automatically |
| 17 | Request for dispatch | Designer | Requested |
| 18 | Dispatch pending | Dispatch team | Ready |
| 19 | Ready to dispatch | Dispatch team | Dispatched |
| 20 | Dispatched | Dispatch team | Rafters and consoles both dispatched |

Rafters go first, consoles after (stages 15–19 run twice). There is no dispatch login yet, so the Factory login does stages 18–20.

---

## 8. Business rules, step by step

### 8.1 Designer assignment (Design Head's rule, 14 Nov)

1. **Who can take it: the skill matrix.** The Design Head's Google Sheet rates each designer 0–5 on 8 skills: Geography, Workload Handling, Residential, Commercial, Property Size, Normal Client, Celebrity Client, HNI Client. Rating guide: 0 none, 3 routine work independently, 4 complex work with little support, 5 expert.
2. **Which skills an order needs:** its client type (Normal, HNI or Celebrity Client), Residential or Commercial, Property Size if the site is large or complex, Geography if the site is outside India.
3. **Eligible** = every needed skill ≥ **4** (`minimumSkill`, editable). If nobody reaches 4, the highest-rated designers are used. If nobody is rated at all, automatic assignment refuses and asks for the skill matrix.
4. **Among eligible designers:** the order goes to whoever has the **most room under their monthly revenue target** this month, counted as the value of orders assigned to them this calendar month (India time). Default target **₹40 lakh a month**, the same for everyone for now, changeable for everyone or per designer. *Example (Design Head):* targets ₹40 lakh; two designers already at ₹45 and ₹47 lakh, one at ₹25 lakh → the new ₹10 lakh order goes to the third, who moves to ₹35 lakh.
5. **Ties:** fewer open orders, then name.
6. **Punch-in:** if anyone has punched in today, only punched-in designers count. Punch-in lasts until midnight (India time) and is not ended by the idle sign-out.
7. Optional cap on open orders per designer.
8. The Design Head can always assign by hand. Every assignment records `assignedAt`.

Importing the sheet: Design Head uploads it as CSV to `POST /api/sunroof/skill-matrix`. Designers are matched by **Zoho user ID**, then by name, and the review notes are kept. The 14 Nov sheet (7 designers) is loaded into the QA copy.

### 8.2 Measurement (Design Head, 14 Nov; owner's walkthrough)

- **Who goes.** In-house executives cover their own region: **Delhi NCR** (Delhi, New Delhi, Gurugram/Gurgaon, Noida, Greater Noida, Faridabad, Ghaziabad) → **Rahul and Amit**; **Mumbai** (Mumbai, Navi Mumbai, Thane) → **Sohail and Anas**. **Every other city → Installation Managers** from Zoho, nearest first. An executive's region is set on their staff record.
- **Three slots a day:** 09:00–12:00, 13:00–16:00, 17:00–19:00 (India time). A long trip can take two or three consecutive slots.
- **Calendar** for the designer: every visit person's slots for up to 31 days (free, busy, past), the right people first, plus a suggestion.
- **Automatic booking:** the right people's earliest free slot in the next 14 days.
- **No double booking** of a person.
- **Executives** are confirmed straight away. **Installation Managers** confirm or decline (reason required; declining sends it back to the designer).
- **Rescheduling:** both executives and IMs may reschedule, but only after saying **who they spoke to** and **why**. Each one is logged (from, to, contact, reason) and counted. The **third** reschedule is flagged to the designer; it is not blocked.
- **Progress seen by the designer:** assigned → **on the way** → **reached site** (time, minutes late, optional location) → **done** (submitted).
- **Submitting** needs a filled checklist, at least one drawing and one site photo uploaded for that visit.
- **Designer review:** approve → stage moves to design; or request corrections (reason required; the visit person is notified).
- **PDI visits** use the same booking and rules, after the client approval.

### 8.3 Design and client approval

- **Start design** is a separate click after measurement approval (so client holds and design time stay visible).
- **Each version** needs a new CAD file (DWG or PDF) and a new client PDF. Old files cannot be reused. Only one version is open at a time.
- **V4 and later** go to the Design Head first (approve, or return with a reason).
- **Send to client:** the designer enters (or confirms) the client's email and presses send. The client gets an email with a link to that exact version. The same link is returned to copy, plus a **WhatsApp desktop** link (`whatsapp://send?text=…`) and a web link (`wa.me`).
- **The client's page** (`/client/<token>`, no sign-in): opens the PDF, then **Approve design** or **Ask for changes** (reason required). Links last **30 days** and stop working once decided or replaced by a newer version. The link is looked up by its hash; the full link is kept on the order so the designer can copy it again, and only Design and the Design Head can see it.
- **By phone:** the designer can record **Approved by client** / **Rejected by client** (reason required) instead.
- **Missing details:** the designer can fill in what Sales left out (email, phone, address, city, state, country, architect, contact person, billing name).

### 8.4 Money: payment gates

- **Plans** (from `shared/rules.js`, the Magppie rules): SM 50/30/20 (Booking, Production, PDI); AVP 25/25/30/20 (Booking, EPT, Production, PDI); Founder 25/25/30/15/5 (Booking, EPT, Production, PDI, EHOD); Custom (defaults to SM's shares).
- **Gates are cumulative.** What must be confirmed by a gate, minus everything confirmed so far (including what Sales collected before Design, `receivedBeforeDesign`):
  - **Production gate** = all shares up to and including Production (SM 80%, AVP 80%, Founder 80%).
  - **Rafter dispatch gate** = plus the next share (SM 100%, AVP 100%, Founder 95%). *Assumption, see Section 18.*
  - **Console dispatch gate** = 100%.
- **Arrears stay attributed.** Unpaid booking money stays inside the production figure; it is not relabelled as a new charge (meeting B). *Example:* ₹10 lakh, SM plan, ₹1.5 lakh received → production gate ₹8 lakh, still due ₹6.5 lakh.
- **Explicit amounts:** Accounts can instead set per-gate amounts (`dues`); they then win over the plan.
- **Designer** records any payment amount (bank or "management" channel, mode, reference, date). **Only Accounts** confirms or rejects it (reason required). Unconfirmed money never opens a gate.
- **Measurement** sees no money; **Factory** sees totals only.

### 8.5 Handover to factory

Needs all of: a client-approved version; the production gate fully confirmed; the **required date** (when the client needs it); a shipping address. A **"PDI required?"** question defaults to **No**; Yes needs an approved PDI visit first. On handover the factory is emailed (order, required date, PDI yes/no, models) and notified in the CRM. The **factory may change the required date** later; the designer may change all dates.

### 8.6 Factory, QC and packing

Accept handover → start production (blocked while a reported issue is open; Factory or the Design Head resolves it with a note, owner 16 Nov) → production complete → **QC**: pass → packing; **fail** → choose **repair** or **replace** with a reason → **back to production started**, then QC again → **packed** (needs a passed QC). Every step notifies the designer.

### 8.7 Dispatch: rafters, then consoles

After packing: rafter dispatch payment → Accounts verifies → **dispatch is requested automatically** once the rafter gate is met (the designer can also request it) → ready to dispatch → dispatched. Then the same for consoles (gated at 100%). Consoles cannot move before rafters are dispatched. The order is **Dispatched** when consoles are out.

### 8.8 Areas (sub-orders)

A designer can add an area under an existing project until it is dispatched. It gets the next number (`REF/2`, `REF/3`), copies the client details and designer, runs its own workflow and payments, and is marked **ship with the main order** by default. Part codes: `REF-R` (rafters), `REF-C` (consoles). Its value counts towards the designer's monthly revenue.

### 8.9 Sales hand-over checks and search

- **Missing from Sales** list on every order: shipping address, city, state, client phone, client email, and a state that is not an Indian state (the "Mumbai / Dubai" case) unless the country is set.
- **Search** covers reference, client, email, phone, architect, contact person, billing name, customer/project/opportunity IDs and aliases.

---

## 9. Tasks and notifications

### Tasks

Every order has **one open task**, worked out from its stage. Nobody creates or reassigns tasks by hand; they come from the work itself.

- **What:** a plain instruction, for example "Book the measurement visit", "Do the measurement visit", "Confirm the measurement visit with the client", "Review the measurement", "Approve the drawing version", "Verify the production payment", "Collect the rafter dispatch payment", "Dispatch (consoles)".
- **For whom:** the designer, the visit person, Accounts, Factory or the Design Head.
- **Given by:** the person whose action created it (for example, the designer who booked the visit).
- **Since** when, and **due** where a date exists (visit date, required date, rafter/console dispatch date). Overdue tasks are marked.
- **Closing:** automatic when the work moves on (closed by whoever moved it). The log keeps the last 50.
- **Reporting:** the person a task is for can report **Done** or **Not done** (with a reason); the giver is notified.
- **Lists per person:** *For me*, *Given by me*, *Done*.

Example: a designer books a measurement → the designer sees "Do the measurement visit · for Rahul · due 16 Nov" under *Given by me*; Rahul sees it under *For me*.

### Notifications (the bell, as in the Magppie CRM)

- Two columns: **Work** and **Payments**, newest first.
- A **red count** of what you have not seen; opening the bell clears it.
- A **cross** removes one line; **Clear all** empties a column. Per person: others keep theirs.
- The **same line twice for one client shows once.**
- Who hears what: the **designer** hears about every change someone else makes on their orders; the **next owner** hears when work reaches them (Accounts: payment to verify; Factory: new handover, dispatch requested; Design Head: V4 needs approval; visit person: visit assigned, corrections requested); the **giver** of a task hears its report.

---

## 10. API reference

All under `/api/sunroof` unless shown. Writes send `{"revision": N, …}` (the workspace's current revision); a stale revision returns 409. Errors return `{"error": "plain explanation"}`.

| Method & path | Who | Does |
|---|---|---|
| `GET /workspace?department=` | everyone | Orders and everything the screen needs, scoped to the caller |
| `POST /designers` · `POST /workers` | Design Head | Add a designer / visit person |
| `POST /staff/{id}` | Design Head | Skills, location, capacity, monthly target (designers), region (in-house executives) |
| `POST /skill-matrix?revision=` (CSV body) | Design Head | Import the skill matrix sheet |
| `POST /presence` | Design, Design Head, Measurement | Punch in/out for today |
| `POST /allocation` | Design Head | Default monthly target, minimum skill, large-site size |
| `GET /orders/{id}/designer-ranking` | Design Head | Who would get it, and why |
| `POST /orders/{id}/auto-assign` · `POST /auto-assign` | Design Head | Assign one / all unassigned |
| `POST /orders/{id}/assignment` | Design Head | Assign by hand |
| `POST /members` | Admin | Link a login to a department and staff record |
| `POST /staff-sync` | Design Head | Read active Designers and Installation Managers from Zoho |
| `POST /orders/{id}/contact` · `/profile` | Design | Client details · client type, project type, complex, size |
| `POST /orders/{id}/money` | Accounts | Value, plan, received before Design |
| `POST /orders/{id}/areas` | Design | Add an area/sub-order |
| `GET /calendar?start=&days=&orderId=` | Design, Measurement | Slots per person, suggestion |
| `POST /orders/{id}/visits` | Design | Book (date + slot, or start + end) |
| `POST /orders/{id}/visits/auto` | Design | Book automatically |
| `POST /orders/{id}/visits/{vid}` | Measurement | `accept`, `reject`, `reschedule`, `depart`, `arrive`, `submit` |
| `POST /orders/{id}/visits/{vid}/review` | Design | Approve or request corrections |
| `POST /orders/{id}/receipts` | Design | Submit a payment for verification |
| `POST /orders/{id}/receipts/{rid}/review` | Accounts | Confirm or reject |
| `POST /orders/{id}/design-start` | Design | Start design |
| `POST /orders/{id}/drawings` | Design | Submit a version (CAD + PDF) |
| `POST /orders/{id}/drawings/{v}/head` | Design Head | Approve or return V4+ |
| `POST /orders/{id}/drawings/{v}/send` | Design | Email the client, create link + WhatsApp links |
| `POST /orders/{id}/drawings/{v}/client` | Design | Record the client's decision |
| `GET /client/{token}` · `/file` · `POST /decision` | Client (no login) | Approval page, PDF, approve/ask for changes |
| `POST /orders/{id}/dates` | Design (all dates), Factory (required date only) | Key dates |
| `POST /orders/{id}/handover` | Design | Send to factory (`pdiRequired`, default false) |
| `POST /orders/{id}/factory` | Factory (Design Head: `resolve` only) | `accept`, `issue`, `resolve` (`issueId`, note), `start`, `complete`, `qc_pass`, `qc_fail`, `packed` |
| `POST /orders/{id}/dispatch` | Design (`request`), Factory (`ready`, `dispatched`) | Rafters / consoles |
| `POST /notifications/seen` · `/hide` | everyone | Clear the red count · cross one line / Clear all a column |
| `POST /tasks/{id}/report` | Whoever the task is for | Done / not done |
| `PUT /orders/{id}/documents?kind=&visitId=` | Measurement (visit files), Design (CAD, client PDF) | Upload (PDF/PNG/JPEG/DWG, up to 20 MB, checked by content) |
| `GET /orders/{id}/documents/{fid}` | anyone who can see the order | Download |

Platform: `POST /api/auth/login`, `/logout`, `/activity`, `GET /api/auth/me`, MFA and password routes ([SECURITY](SECURITY.md)).

---

## 11. The screens

Next.js 15 (React 19, TypeScript) at the repository root. The UI/UX redesign is planned for later; what exists works and uses the Sunrooof palette (powder blue `#8DB9F0`, lavender-white `#E9E8F8`, peach `#F5B69E`).

- **Routes:** `/design`, `/design-head`, `/measurement`, `/accounts`, `/factory`. Each person is sent to their own department. Admins can switch.
- **Header:** client search; the **task list** button (count, red when something is overdue) and the **bell** (red unseen count); email and Sign out.
- **Work list views** (choice remembered per department), ideas taken from the Magppie 10x Engine but in Sunrooof's look:
  - **Cards:** stage → next stage, overdue badge, progress bar (step N of 20), value, who has it, due date, days at this stage, last note, next action. Overdue first.
  - **Table:** the classic list.
  - **Kanban:** one column per stage, tagged with its owner; empty stages hidden unless chosen.
  - **Calendar:** month grid with a count per day (overdue, today, coming up); click a day for its visits, dates and due tasks.
  - **Agenda:** upcoming items grouped by day (good on phones).
  - **Status:** how many orders sit at each stage, grouped by owner; click a stage for its orders.
- **Client window:** current task, client details, cash flow, payments, issues, activity. For Design in the drawings stage: Missing from Sales, Start design, drawing versions with upload, V4+ approval (Design Head), client decision, key dates, Send to factory with the "PDI required" question.
- **Phone view:** single-column cards below 760 px.

---

## 12. Integrations: email, Zoho, WhatsApp

| Service | How | Status |
|---|---|---|
| **Email** | `mail/send.py`, the company SMTP mailbox (Zoho Mail India by default). `send_to()` sends to clients and the factory. **Test mode:** while `MAIL_TEST_EMAIL` is set, every email goes only there. | Code ready; `mail/keys.env` not filled in yet. Without it, links are still created and the history says "email not sent: mailbox not set up". |
| **Zoho CRM** | `backend/sunroof_zoho.py` reuses `measurement/backend/connection.py` (token refresh, India data centre, safety checks). **Read only**: lists active users with roles "Designers" and "Installation Managers". Merge keeps CRM-only fields (skills, location, target, capacity, region). | Working: 7 designers, 10 IMs on 14 Nov. Zoho has no staff locations. Measurement Executives are not a Zoho role. |
| **WhatsApp** | Share links only (desktop app and web), no API. The designer chooses who to send to. | Working. |
| **Google Sheet** | Skill matrix exported as CSV and uploaded. | Working (7 designers matched by Zoho ID). |

---

## 13. Configuration and secrets

| Setting | Where | Purpose |
|---|---|---|
| `CRM_BACKEND_URL` | Next.js server env | Where Next.js reaches FastAPI (default `http://127.0.0.1:4301`) |
| `CRM_PUBLIC_URL` | FastAPI env | Address clients open approval links on (falls back to `CRM_ORIGIN`; request headers are never used) |
| `CRM_ENV`, `CRM_ORIGIN`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `CRM_AUTH_REALM`, `CRM_STORAGE_BACKEND`, `CRM_UPLOADS_DIR`, `SUPABASE_*` | FastAPI env | Environment, database, storage ([DEPLOYMENT](DEPLOYMENT.md)) |
| `NEXT_PUBLIC_SOCKET_URL` | Next.js | Optional live refresh (not used today; screens refresh every 4 s) |
| `mail/keys.env` | git-ignored | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `FACTORY_EMAIL`, `MAIL_TEST_EMAIL` |
| `.local/zoho.env` (or `SUNROOOF_ZOHO_ENV`) | git-ignored, owner-only | `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_ACCOUNTS_URL`, `ZOHO_API_DOMAIN` |

**Secrets never go in git.** On 14 Nov the Zoho client secret and refresh token were printed into a chat (they were in the zip's README and script). **Revoke them in the Zoho API Console and issue new ones**, then replace `.local/zoho.env`.

---

## 14. Running it

### On this Mac (QA copy, what was used on 14–16 Nov)

- Backend: `.local/sunroof-qa/serve.py` → FastAPI on **http://127.0.0.1:4302** with the disposable SQLite database `.local/sunroof-qa/test-only.db`. Needs Python 3.12 with `requirements-backend.txt` (a `.venv` is not set up on this Mac yet; see [SETUP](SETUP.md)).
- Frontend:

```bash
CRM_BACKEND_URL=http://127.0.0.1:4302 npm run dev
```

  then open **http://127.0.0.1:4303/** and sign in with a demo login (`design@`, `design-head@`, `measurement@`, `accounts@`, `factory@sunroof.local`; the local QA password set on 13 Nov).
- **Do not run `npm run build` while `npm run dev` is running** from the same folder: it overwrites the dev server's files (this caused 500 errors on 14 Nov). Stop dev first, or delete `.next` and restart dev afterwards.

### On Windows (the original setup)

Double-click `Start CRM.cmd` → FastAPI on 4301 with local Supabase; then run the Next.js frontend with `CRM_BACKEND_URL=http://127.0.0.1:4301`. Details in [SETUP](SETUP.md).

### Hosting

Not deployed. **No cloud deployment without the owner's explicit approval.** The plan (Vercel + Supabase) is in [DEPLOYMENT](DEPLOYMENT.md).

---

## 15. Tests and what has been verified

| Check | Result (14–16 Nov) |
|---|---|
| `backend/tests/test_sunroof.py` | **25 passed**: drawing versions and V4, client link with email and WhatsApp links and public decision, send-to-factory gates, Sales gaps and contact fill-in, measurement sees no money, reschedules with contact and the third-reschedule flag, visit progress and lateness, calendar slots and regions, skill matrix import and eligibility, revenue-target allocation (the Design Head's example), nobody rated, QC failure loop and rafter-then-console dispatch with payments, areas, plan gates and search, Zoho merge, tasks (to me / by me / done / report), bell (count, cross, Clear all, no repeats) |
| Full backend suite | 134 passed, 25 skipped, **4 failed in `test_identity.py`**: these failed the same way before this work |
| TypeScript typecheck | Passed |
| `npm run build` | Passed on 14 Nov before the views were added; **not re-run since** (the last run was stopped) |
| Browser (QA copy) | Sign-in redirect, Design workspace with real QA orders, Start design save, Cards, Kanban, Calendar, task list: no console errors |
| Live Zoho | Staff lookup: 7 designers, 10 IMs |
| Not checked | Typing a password at sign-in in the browser, MFA and password reset through the proxy, real email sending, the Accounts/Factory/Measurement screens with the new views |

Run the Sunrooof tests:

```bash
python -m pytest backend/tests/test_sunroof.py -q
```

---

## 16. Git and GitHub

- Repository: **github.com/satyaabhardwaj/sunroof-crm**.
- Commits from this work: `fa7fcb8` (design-to-factory + CRM login) and `a745f0d` (full workflow, tasks, bell, views).
- Branch `sunrooof-design-to-factory` is **on GitHub** at `a745f0d`.
- Local `main` was moved forward to `a745f0d` but **is not on GitHub yet**. To publish it, from the VS Code terminal:

```bash
git push -u origin main
```

  (username `satyaabhardwaj`; password = a personal access token with the **repo** scope from github.com/settings/tokens).

---

## 17. Decisions and where they came from

| Decision | Source |
|---|---|
| Assignment is not blind round robin: skill and workload decide | Meeting A (round robin), 0:00–4:10 |
| Skill sheet first, then least revenue against a ₹40 lakh monthly target; targets and skills editable from the Design Head's dashboard | Design Head recording, 14 Nov |
| Login/punch-in shows who is available | Meeting A 2:29–3:08; owner, 14 Nov |
| Measurement: Delhi NCR → Rahul, Amit; Mumbai → Sohail, Anas; elsewhere → Installation Managers; for measurement only geography and travel matter | Design Head recording, 14 Nov; Meeting C 16:58–17:20 |
| Three daily slots; no overlap; calendar shown to the designer | Meeting A 9:17–9:24; owner, 14 Nov |
| Reschedules: two are normal, the third is flagged; record who was spoken to | Meeting A 13:02–13:10, 25:38–25:43; owner, 14 Nov |
| On the way / reached / late visible to the designer | Meeting A 15:00–17:25; owner, 14 Nov |
| Measurement staff see no money | Meeting A 19:29–19:52 |
| Measurement done is separate from design started | Meeting B 9:23–9:43 |
| V4 and later need the Design Head | Meeting B 3:12–3:18 |
| Email link + copy link + WhatsApp; client approves or rejects | Meeting B 2:30–3:10; owner, 14 Nov |
| Designer can add missing client details | Owner, 14 Nov |
| Arrears keep their milestone; overdue ≠ future | Meeting A 28:00–29:10; Meeting B 0:48–1:38 |
| Required date mandatory at handover; designer and factory can change it | Meeting B 12:20–13:19; owner, 14 Nov |
| "PDI required?" pop-up, default No | Owner, 14 Nov |
| QC fail → repair or replace → back to production | Whiteboard; owner, 14 Nov |
| Rafters first, then consoles, each with payment + verification before dispatch | Whiteboard; owner, 14 Nov |
| Request for dispatch onward is the designer's track, worked by another team | Owner, 14 Nov |
| Designers may add areas/sub-orders under an existing project | Confirmed 13 Nov; Meeting C 11:27–14:11 |
| Shipping address mandatory; catch Sales errors like city Mumbai + state Dubai | Meeting C 0:00–1:53; Meeting A 1:31–1:47 |
| Search by every name involved; renaming must not break history | Meeting C 3:40–4:46 |
| Task list for everyone; bell like the Magppie CRM | Owner, 14 Nov |
| Views: calendar, Kanban, table and more; take ideas from the Magppie 10x Engine, keep Sunrooof's look | Owner, 14 Nov |

---

## 18. Open questions and inputs still needed

**Inputs (documents and access):**

1. Company mailbox details for `mail/keys.env`, and the **factory email address**.
2. **New Zoho credentials** (the current ones were exposed in chat).
3. Measurement and PDI **checklist templates**.
4. **Model catalogue and BOM source**, for the factory production package.
5. **Due-date rules** per step (for example, book measurement within 1 day, first design within 7 days).

**Questions:**

1. **Rafter dispatch gate:** is it "all shares up to Production plus the next one" (SM 100%, AVP 100%, Founder 95%)? Where does the PDI share sit?
2. **Large property:** how many square feet counts as large?
3. **"Can handle" score:** is 4 right? (Priyanka has HNI 4, but her note says she can't handle HNI clients.)
4. **Rahul and Amit** "go together": should one Delhi NCR visit book both? Is **Anas** spelled correctly (not in Zoho's visit list)?
5. **Dispatch team:** who are they; do they need their own login?
6. **Freight:** when areas ship together, who approves a freight waiver? Can a grouped area later ship alone?
7. **Simple projects** skipping post-design: the checklist and who decides.
8. **"Management" receipts:** a discount, or a separate way money is received?
9. ~~Factory issues~~: decided 16 Nov: an open issue blocks production; Factory or the Design Head resolves it with a note.
10. **Who is Factory Head:** Chitranjan (in the meetings) or Ranjay (in Zoho)?

---

## 19. Not built yet

- Real **order import** from Sales/Zoho (orders in the QA copy are samples).
- Real **email sending** (waits for the mailbox).
- **Due dates** for steps that have no date (waits for the rules).
- A **dispatch** login and **freight/grouping** rules for areas shipping together.
- **Production package** (BOM, PI and production files from model codes).
- **Simple-project bypass** of post-design.
- **Check-in photo with location** at the site (time and location are recorded; a photo is not required yet).
- The full **UI/UX redesign**.
- Hosting (needs the owner's approval).
