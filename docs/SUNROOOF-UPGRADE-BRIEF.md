# Sunrooof upgrade: context brief

16 November 2026. Given to every agent working on branch `sunrooof-upgrade`. Read it before touching anything. Full detail: [SUNROOOF-PROJECT-GUIDE](SUNROOOF-PROJECT-GUIDE.md) (mostly right; where it and the code disagree, the code wins), [SUNROOOF-BACKEND-WORKFLOW](SUNROOOF-BACKEND-WORKFLOW.md), [NEXT-FRONTEND](NEXT-FRONTEND.md), [SECURITY](SECURITY.md), and `CLAUDE.md` in the project root.

## Product

Sunrooof's post-sales CRM. An order booked by Sales is followed until dispatch. One order record, six workspaces: Design, Design Head, Measurement, Accounts, Factory, Admin. Orders are never created here (they come from Sales); a designer can only add an area (sub-order) under an existing project. The brand is **Sunrooof** (three o's) in all UI text and prose; code paths, folders and API names keep `sunroof`.

## Architecture (verified in the code)

- **Frontend:** Next.js 15 App Router, React 19, TypeScript, in `src/`, port 4303. The only frontend.
- **Backend:** FastAPI in `backend/`, port 4301 (QA copy on 4302). PostgreSQL through local Supabase; SQLite in tests and QA.
- **Proxy:** `src/lib/backend-proxy.ts` forwards `/api/*`, `/login`, `/security`, `/forgot-password`, `/reset-password`, `/auth-assets/*` and `/client/*` to FastAPI. The browser never calls FastAPI directly. Writes need a same-origin `Origin`; the proxy re-sends them with the backend's origin.
- **Data:** all Sunrooof data is one JSON document, `crm_state.payload.sunroof` (row id 1), guarded by one revision number. Every write sends `{"revision": N, ...}`; a stale revision returns 409 with a plain message, and the form must be kept. Every write (and `GET /api/sunroof/workspace?department=`) returns the whole workspace, already scoped to the caller. Errors are `{"error": "plain text"}`.
- **Code:** endpoints, permissions, notifications and tasks in `backend/sunroof.py`; pure rules (stages, money, allocation, calendar) in `backend/sunroof_rules.py`; sign-in in `backend/app.py`, `auth.py`, `mfa.py`, `recovery.py`. Tests in `backend/tests/` (Sunrooof: `test_sunroof.py`).
- **Legacy folders** (`sales/`, `design/`, `accounts/`, `measurement/`, `management/`, `shared/`, `core/`) are reference only. No new UI there. `docs/ARCHITECTURE.md` and `docs/SETUP.md` still describe the older Vite/Windows setup.
- **Current UI:** one client component tree in `src/components/deals/workflow/` (hash tabs, hand-written CSS in `styles/`, manual 4-second polling with `useState`). It works but does not use the standard below. Leftover generic pages exist (`contacts`, `companies`, `deals`, `activities`, `reports`, `settings/*`, `tasks` placeholder).

## Workflow: 20 stages (computed by `sunroof_rules.stage_of`, never stored)

1 Designer to be assigned (Design Head) → 2 Measurement to be assigned (Designer) → 3 Measurement in progress (Measurement) → 4 Measurement done → 5 Design in progress → 6 Approval pending (client, or Design Head from V4) → 7 Approved → 8 Production payment pending → 9 Production payment verification (Accounts) → 10 Handover to factory → 11 Production pending (Factory) → 12 Production started → 13 QC (fail → repair or replace → back to 12) → 14 Ready & packed → 15 Rafter dispatch payment → 16 Rafter payment verification (Accounts) → 17 Request for dispatch → 18 Dispatch pending → 19 Ready to dispatch → 20 Dispatched. Stages 15–19 run twice: rafters first, then consoles. There is no dispatch login; Factory does 18–20.

## Roles (enforced on the server; the UI only mirrors it)

| Department | Sees | Does |
|---|---|---|
| design | own orders | book and review visits, start design, drawings, send to client, record client decision, contact, profile, dates, submit payments, handover, request dispatch, add areas |
| design-head | all | everything Design does, plus assign and auto-assign, skill matrix, targets, regions, allocation, approve V4+, Zoho staff sync |
| measurement | orders with own visits; **no money at all** | accept/decline, reschedule (who they spoke to + why), on the way, reached, upload, submit |
| accounts | all | confirm or reject payments (reason required), set value and plan |
| factory | from handover on; totals only | accept, issue, start, complete, QC, packed, required date, ready, dispatched |
| admin | everything | everything; reader role is look-only |

## Business rules that never change

- The 20 stages and their transitions, role access, the revision lock, audit rows in `crm_audit`, order `history`.
- Money is whole **paise**. Plans: SM 50/30/20, AVP 25/25/30/20, Founder 25/25/30/15/5, Custom = SM. Gates are cumulative (`targets`, `balance`): production = shares up to Production; rafter = plus the next share; console = 100%. Explicit `dues` set by Accounts win. Only Accounts confirms money; unconfirmed money opens nothing. Arrears keep their milestone.
- Handover needs a client-approved version, production gate met, required date, shipping address; "PDI required?" defaults to No.
- Drawings: new CAD + new client PDF per version, one open version, V4+ through the Design Head. Client link lasts 30 days, dies once decided or replaced.
- Visits: three slots a day (09–12, 13–16, 17–19 IST), no double booking, region teams, third reschedule flagged not blocked, submit needs checklist + drawing + site photo.
- Tasks are derived from the stage, never created by hand. Bell: Work and Payments columns, per-person hide, no repeats.
- Magppie rules in `shared/rules.js` and `CLAUDE.md` (GST on the bank part only, net inflow, the 50/80/80+PDI/100 Accounts gates, dispatch 30 days before handover, PDI 21 days before dispatch) belong to the older Magppie CRM. Do not change them and do not port them into Sunrooof.
- Anything marked open or "to confirm" in `CLAUDE.md` or the guide (Section 18) stays open. Never invent policy.

## Safety

- Never read out, copy, log or edit secrets: `.env*` files, `.local/`, `ai/keys.env`, `mail/keys.env`.
- No production data, no cloud deployment, no `git push`, no live email, no Zoho writes.
- Never run `npm run build` while the dev server is running from the same folder.

## Frontend standard (improve `src/` in place; no second frontend)

Next.js 15 App Router · TypeScript (no `any`) · Tailwind CSS · shadcn/ui on Radix · lucide-react at one stroke weight · React Hook Form + Zod for every form · TanStack Query v5 for all server data · Zustand for light client state (dialogs, filters, sidebar) · `@dnd-kit/core` + `@dnd-kit/sortable` for the Kanban · TanStack Table v8 (+ react-virtual) for large tables · Axios only through `src/lib/api-client.ts` · the CRM's own login (no Clerk) · every request through the `/api` proxy.

Structure: `src/app/(dashboard)/layout.tsx` (sidebar, top bar, profile, bell) · `src/app/(dashboard)/<workspace>/` for design, design-head, measurement, accounts, factory, tasks, settings · `src/components/ui`, `layout`, `kanban` and feature folders · `src/hooks` (one TanStack Query file per domain) · `src/lib` · `src/types` (DTOs matching the backend).

## Design direction

Apple Human Interface Guidelines as a way of working: clarity, deference, depth; content first. Restrained glass material only on floating chrome (top bar, sidebar, sheets, popovers), never behind dense data, always with a solid fallback, respecting `prefers-reduced-transparency` and `prefers-reduced-motion`. Short, calm motion. Every screen has a designed empty state, skeleton loading, an error state with retry, and success feedback. Phone-first for site staff; tap targets at least 44 px. WCAG AA contrast, visible focus rings, full keyboard support, labelled controls. Light and dark. No Apple assets, logos or branding. Palette roots: powder blue `#8DB9F0`, lavender-white `#E9E8F8`, peach `#F5B69E`, plum `#514380`.

## Working rules for build agents

Touch only the files in your package. If you need a file outside it, stop and report it. Small, clear commits on your own branch. Run typecheck and the tests for your area before reporting. Report: what changed, files, test results, what is unfinished. Plain English in all UI text and docs.
