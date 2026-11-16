# Sunrooof audit (Phase 1)

16 November 2026, branch `sunrooof-upgrade`, read-only. Every finding below was checked in the code (file:line). "Not checked live" means the running app was not used to confirm it. Context: [SUNROOOF-UPGRADE-BRIEF](SUNROOOF-UPGRADE-BRIEF.md).

Severity: **P0** broken workflow, security hole, data loss or wrong money · **P1** major UX, accessibility, phone, performance · **P2** polish and cleanup.

Baseline: `pytest backend/tests` 140 passed, 25 skipped, 4 failed (`test_identity.py`, pre-existing); `npm run typecheck` passes.

**Phase 2 (16 Nov) fixed A-04, A-05, A-06, A-07 (backend side), A-11, A-21, A-22, A-23, A-26** with 8 new tests; full suite 152 passed, 25 skipped, 0 failed. **Phase 3 (16 Nov) fixed A-07 (proxy side), A-12, A-13, A-14 (upload types), A-15/A-16 (data layer and schemas ready; screens adopt them in Phase 4), A-17, A-19 (design system), A-24, A-27, A-28** — see [SUNROOOF-DESIGN-SYSTEM](SUNROOOF-DESIGN-SYSTEM.md).

**Phase 4a (16 Nov):** A-18 shell part done (one navigation, bell, tasks and profile in the shell, phone tab bar); A-20 `tasks` and `settings` are real pages now.

**Phase 4b (16 Nov):** A-03 done; A-04 UI done; A-09, A-10, A-16 done for Design; A-01 and A-08 done on the Design side (dispatch request, calendar booking, auto-book, contact, profile, areas). Left: A-02 (Accounts value and plan form), the Factory dispatch buttons, the Design Head screens (A-05 Resolve, assignment, skill matrix, allocation), Measurement's phone screens.

**Phase 4c (16 Nov):** Measurement's phone screens done (visits, confirm/decline, move with who and why, on the way, reached, camera uploads, submit). Open business input unchanged: measurement and PDI checklist templates.

**Phase 4d (16 Nov):** A-02 done (Accounts value, plan and before-Design form); A-09/A-10 done for Accounts.

**Phase 4e (16 Nov):** A-01 done (Factory dispatch ready/dispatched); A-05 Resolve available in the Factory sheet (Design Head screen next).

**Phase 4f (16 Nov):** A-08 done (assignment, ranking, skills, targets, allocation, skill matrix, Zoho sync, regions); A-05 Resolve on the Design Head screen.

**Phase 4g (16 Nov):** A-20 done (leftover pages and legacy screens removed); A-18 done; lint warnings gone.

Still open for later phases: the UI parts of A-04 and A-05 (show all six dates; a Resolve button), A-07's proxy header (now ignored by the backend), and everything in packages P, DS, L, D, M, AC, F, C.

## P0

| ID | Where | Finding | Fix |
|---|---|---|---|
| A-01 | `src/` (no caller of `/dispatch`) · `backend/sunroof.py:916` | **No screen for dispatch.** Stages 17–20 (request, ready, dispatched; rafters then consoles) exist only in the API. Orders get stuck at "Request for dispatch" / "Dispatch pending" in the UI. Factory sees seeded SR-1015 at stage 18 with no button. | Dispatch panel: Design "Request dispatch" per part; Factory "Ready" and "Dispatched" per part, consoles locked until rafters are out. |
| A-02 | `src/` (no caller of `/money`) · `sunroof.py:514` · `sunroof_rules.py:64-66,164` | **Accounts cannot set the order value or plan.** Without `value`+`plan` (or `dues`) the production gate is "amount due not recorded" and handover is refused (`sunroof.py:858`). Only seeded orders have values. | Accounts "Order value and plan" form (value in ₹ → paise, plan SM/AVP/Founder/Custom, received before Design). |
| A-03 | `src/` (no caller of `/drawings/{v}/send`) · `sunroof.py:741` | **No "Send to client" button.** The client link, email and WhatsApp buttons the owner asked for are API-only. Designers can only record the decision by hand. | Send panel on a ready version: email field (prefilled), Send, Copy link, WhatsApp desktop, WhatsApp web, email status. |
| A-04 | `sunroof.py:127-134,842-848` · `DesignFlow.tsx:18-23,53-59` | **Saving dates wipes dates the form does not show.** `KeyDates.model_dump()` includes every field, defaulting to `None`; the form sends only 4 of 6, so each save clears `rafterDispatch` and `consoleDispatch` (the due dates of the dispatch tasks). There is also no field to set them. | Backend: `model_dump(exclude_unset=True)`; reject an empty body. Frontend: show all six dates (rafter dispatch, console dispatch, tentative puja/handover). Test: saving one date keeps the others. |
| A-05 | `sunroof.py:884-893` | **One factory issue blocks production forever.** `start` refuses any order with any issue, and nothing can close an issue. Blocking policy is an open question (guide §18 q9), but today it is a dead end. | Keep the policy open; add "Resolve issue" (Factory or Design Head, with a note) and block only on *open* issues. **Owner approved (16 Nov 2026): add Resolve.** |
| A-06 | `sunroof.py:341-356` (+ every `change` caller) | **One global revision for everything.** Opening the bell (`notifications/seen`), hiding a line, punching in or any save on any order bumps the single revision, so every other user's next save gets 409 "Another team updated this order" even on an unrelated order. With 4 s polling this is frequent. | Retry server-side when the conflicting change did not touch the same order (per-order version stored on the order), or merge bell/presence changes without bumping the order revision. Test: two users, two orders, both saves succeed. |
| A-07 | `src/lib/backend-proxy.ts:107` · `sunroof.py:734-739` | **Client links can point to any host.** The proxy copies the browser's `Host` into `X-Forwarded-Host`, and `public_base` trusts it when `CRM_PUBLIC_URL` is unset. A request through any hostname that reaches the server (e.g. a LAN IP, a typo domain via DNS) mails clients a link to that host. | Build links only from `CRM_PUBLIC_URL` or the configured origin; refuse to send without one when hosted. Test: forged `X-Forwarded-Host` is ignored. |

## P1

| ID | Where | Finding | Fix |
|---|---|---|---|
| A-08 | `src/` | **Other backend actions with no screen:** measurement calendar (`/calendar`) and auto-book (`/visits/auto`); auto-assign, designer ranking, skill-matrix import, allocation settings, per-designer target/skills/region (`/staff/{id}`), punch-in (`/presence`), Zoho staff sync; client details and profile (`/contact`, `/profile`; the "Missing from Sales" list cannot be fixed in the UI); areas (`/areas`); member linking (`/members`). | Build them in Phase 4 per workspace (Design Head gets most). |
| A-09 | `PaymentWindow.tsx:7,72,156,338-341` · `CashFlow.tsx:69` | **Rafter payments are not in the UI.** The milestone list is Production/Dispatch only; the backend has `production`, `rafter`, `dispatch`. Rafter gate and balance are never shown. Money still counts (gates use total received), so it is a display and labelling error. | Three milestones everywhere, labelled Production, Rafter dispatch, Console dispatch. |
| A-10 | `Dashboard.tsx:96-101` | **Wrong outstanding total.** `production.balance + dispatch.balance` double-counts: balances are cumulative, so dispatch already includes production arrears. | Show `dispatch` balance (total outstanding), or each gate separately. |
| A-11 | `sunroof.py:312-313` | **Measurement and Factory receive designers' revenue** (`monthAssigned`, `monthTarget`) in every workspace response, against "Measurement sees no money". The auto-assign history line with ₹ figures (`sunroof.py:447`) is also not filtered (only lines starting "Payment" are, `:305`). Not checked live. | Send designer revenue only to design-head/admin; filter ₹ history for measurement/factory. Test. |
| A-12 | `src/lib/api-client.ts:166-167` | **Every 403 says "You do not have permission to view this department"**, hiding the backend's reason ("Only Design uploads drawings.", "This task is not yours."). | Use `data.error` first; generic text only as fallback. |
| A-13 | `api-client.ts:154` · `Departments.tsx:113-136` | **Uploads time out after 15 s.** Files up to 20 MB from a phone on site will fail. | No timeout (or 5 min) and a progress bar for uploads. |
| A-14 | `DesignFlow.tsx:214-215` · `sunroof.py:990` | **DWG upload likely refused.** The client sends `file.type`, which browsers usually leave empty for `.dwg`; the backend accepts only `application/acad` / `image/vnd.dwg`. Not checked live. | Frontend sends `application/acad` for `.dwg`; backend keeps the `AC10` content check. |
| A-15 | `Departments.tsx:85-96` · `use-deals.ts` · `use-workflow-api.ts` | **Data layer bypasses TanStack Query**: a hand-rolled 4 s `setInterval`, `fetchQuery` as a fetch wrapper, no mutations, a new axios client per call, polling the whole workspace (every order, full history) for every user. | Phase 3 data layer: one workspace query per department, mutation helper with revision + 409 handling, refetch on focus, pause while a form is dirty. |
| A-16 | whole `src/components/deals/workflow/` | **No form validation library**: forms read `FormData` by hand; money is `Math.round(Number(x) * 100)` (`PaymentWindow.tsx:280`), so "1,50,000" becomes NaN → 422 with a generic message. | React Hook Form + Zod mirroring the Pydantic models; an Indian-format rupee input that yields integer paise. |
| A-17 | `src/components/layout/dashboard-shell.tsx` · `SunrooofBrand.tsx` | **361 KB base64 PNG inside a client component**: shipped in the JS bundle on every page. `mix-blend-mode: multiply` breaks on dark backgrounds. | Static file in `public/` with `next/image`, or an SVG. |
| A-18 | `dashboard-shell.tsx` + `Departments.tsx` | **Two navigations**: the Next sidebar (departments) and the in-app hash tabs. No bell or task list in the shell, no profile menu, one breakpoint (`md`). Phone layout comes from 80 KB of ported CSS. | Phase 4 layout: one sidebar/top bar with bell, tasks and profile; bottom navigation on phones. |
| A-19 | `styles/*.css`, `globals.css` | **No design system**: Arial, hard-coded colours, six global CSS files plus Tailwind, light only, `labelTables` MutationObserver hack (`Departments.tsx:38-45`) to label table cells. Accessibility (contrast, focus, 44 px targets) not measured. | Phase 3 tokens and shadcn components; measure contrast there. |
| A-20 | `src/app/(dashboard)/` | **Leftover generic pages**: `contacts`, `companies`, `deals`, `activities`, `reports`, `settings/*`, and a `tasks` placeholder; `department-workspace.tsx`, `contact-table.tsx`, `use-contacts.ts`, `model.ts` `flags`. | Remove, or map `tasks` and `settings` to real pages. |

## P2

| ID | Where | Finding | Fix |
|---|---|---|---|
| A-21 | `sunroof.py:355` | Audit rows say only `sunroof.department.update` + order id, not which action. | Pass the action name (e.g. `sunroof.receipt.confirm`). |
| A-22 | `sunroof.py:147` | `Area.models: list[dict]` stores any JSON. | A typed `{code, quantity}` model. |
| A-23 | `sunroof.py:602` | `next(...)` without default: a visit whose worker was removed gives a 500. | Default + 422. |
| A-24 | `backend-proxy.ts:94` | `new URL(origin)` throws on a malformed `Origin` → 500 instead of 403. | try/catch → 403. |
| A-25 | `sunroof.py:287`, `:310` | Every poll deep-copies all orders and history; `history` is unbounded. Fine at 15 orders, slow at thousands. | Measure with 2,000 orders; trim history in the response. |
| A-26 | `backend/tests/test_identity.py:27` | 4 tests fail because `/api/auth/me` now also returns `sessionExpiresAt`. | Update the expected dicts. |
| A-27 | `src/types/deal.ts` | Types lack fields the backend sends (`stageInfo` is there, but `partCodes`, `cashFlow.rafter`, `dates.rafterDispatch/consoleDispatch`, `allocation`, `slots`, `designers[].skills/target/available/load`, `workers[].region`). | Regenerate types with the Zod schemas. |
| A-28 | repo | No ESLint, Prettier config, frontend tests, `error.tsx` or `loading.tsx`. | Add in Phase 3. |

## Checked and fine

Department cannot be switched by `?department=` (`sunroof.py:285`); reader cannot write (`:203`); members admin-only (`:472`); a designer cannot act on another designer's order (`scoped`, `:209`); Measurement acts only on its own visits (`:601`) and gets no receipts (`:304`); public client page escapes the client name (`:801`); client link uses 24 random bytes, stored as a hash, 30 days, dead after decision (`:749-791`); upload checks content bytes and keeps files inside the uploads folder (`:989-1018`); client decision uses the revision check (`:831`); the proxy refuses cross-site writes (`backend-proxy.ts:89-99`); FastAPI sets `X-Frame-Options: DENY` (`app.py:66`). There is no delete anywhere in Sunrooof.

## Docs vs code

- `CLAUDE.md` Magppie rules (GST on bank part, 50/80/80+PDI/100 Accounts gates, dispatch 30 days before handover, PDI 21 days before dispatch) are **not** in Sunrooof. Sunrooof uses cumulative plan gates (`sunroof_rules.py:148-169`). Keep both; do not port.
- Guide §15 says 25 Sunrooof tests and 134 backend passes; today 140 pass.
- Guide §11 says screens refresh every 4 s; `use-deals.ts` also has a 30 s poll (unused path).
- `docs/ARCHITECTURE.md` and `docs/SETUP.md` still describe the Vite/Windows setup.
- `KeyDates` type in `src/types/deal.ts` lacks rafter/console dispatch dates that the backend and owner require.

## Open business questions (do not decide in code)

Rafter dispatch gate percentage and where the PDI share sits; large site size; skill score 4; Rahul and Amit together; dispatch team login; freight waiver for areas; simple-project bypass; "management" receipts; Factory Head name; whether changing value/plan after a gate should need re-approval.

## Work packages (no file overlap)

| Package | Files | Goal | Done when |
|---|---|---|---|
| **B: backend** (Phase 2) | `backend/sunroof.py`, `backend/sunroof_rules.py`, `backend/tests/test_sunroof.py`, `backend/tests/test_identity.py` | A-04, A-05 (Resolve issue: Factory or Design Head, note required; only open issues block start), A-06, A-07, A-11, A-21, A-22, A-23, A-26 | pytest per fix; full suite has no new failures |
| **P: proxy and client** | `src/lib/backend-proxy.ts`, `src/lib/api-client.ts` | A-07 (proxy side), A-12, A-13, A-24 | typecheck; 403 shows the backend reason |
| **DS: design system + data** (Phase 3) | `tailwind.config.ts`, `components.json`, `src/app/globals.css`, `src/components/ui/*`, `src/hooks/*`, `src/types/*`, `src/lib/schemas/*`, `public/` logo | A-15, A-16, A-17, A-19, A-27, A-28 | typecheck, lint, schema tests |
| **L: layout** | `src/app/(dashboard)/layout.tsx`, `src/components/layout/*`, `src/app/(dashboard)/tasks/*` | A-18, bell + tasks in the shell | phone and desktop checked |
| **D: Design + Design Head** | `src/app/(dashboard)/design/*`, `design-head/*`, `src/components/design/*` | A-03, A-04 (UI), A-08 (design parts), A-14 | journey stages 1–10 in the QA app |
| **M: Measurement** | `src/app/(dashboard)/measurement/*`, `src/components/measurement/*` | phone-first visits, calendar booking | journey stage 3 at 375 px |
| **AC: Accounts** | `src/app/(dashboard)/accounts/*`, `src/components/accounts/*` | A-02, A-09, A-10 | verify/reject, value and plan |
| **F: Factory + dispatch** | `src/app/(dashboard)/factory/*`, `src/components/factory/*`, `src/components/kanban/*` | A-01, dnd-kit Kanban | stages 10–20 |
| **C: cleanup** (last) | leftover pages and `src/components/deals/*` | A-20 | build passes, no dead routes |
