# Sunrooof CRM improvement report

16 November 2026 · branch `sunrooof-upgrade` (15 commits on top of `main` at `a745f0d`) · not pushed, not deployed.

## Summary

Every Sunrooof screen was rebuilt on one design system and one typed data layer, nine backend issues were fixed with tests, and the old single-component screens and generic CRM pages were removed. Each department now has a workspace built for its daily job: Design (calendar booking to send-to-factory), Design Head (assignment with the ranking explained, V4+ approvals, team and rules), Measurement (phone-first visits), Accounts (verify payments, order value and plan), Factory (drag-and-drop pipeline through dispatch). Business rules are unchanged; one owner decision was applied (factory issues can be resolved).

**Independent review (Phase 5):** two fresh agents that did not build the code reviewed the full diff. Security: no critical or high findings; the branch's own changes were judged sound. Code review: no critical findings; the per-order save lock loses no updates. Both found real medium and low problems; every one in this branch's scope was fixed with tests (section 4, "Review fixes"). Issues that existed before this work are listed in section 7.

## 1. Verified architecture and sources

- **Frontend:** Next.js 15 App Router + React 19 + TypeScript in `src/` (port 4303). The only frontend.
- **Backend:** FastAPI in `backend/` (4301; QA copy on 4302), PostgreSQL via local Supabase, SQLite in tests and QA. All Sunrooof data is one JSON document (`crm_state.payload.sunroof`) behind one revision number.
- **Proxy:** `src/lib/backend-proxy.ts` forwards `/api/*`, the sign-in pages and `/client/*`; the browser never calls FastAPI directly.
- **Legacy folders** (`sales/`, `design/`, `accounts/`, `measurement/`, `management/`, `shared/`, `core/`) were left untouched as reference.

Sources read: `CLAUDE.md`, `docs/SUNROOOF-PROJECT-GUIDE.md`, `NEXT-FRONTEND.md`, `SUNROOOF-BACKEND-WORKFLOW.md`, `ARCHITECTURE.md`, `SECURITY.md`, `SETUP.md`, `OPERATIONS.md`, `CHANGELOG.md`, the git log, and the earlier project chats (the owner's 14 Nov walkthrough, the Design Head's allocation recording, the tasks/bell request). Secrets (`.env*`, `.local/`, key files) were not read.

## 2. How the work was done (team per phase)

| Phase | Who | What |
|---|---|---|
| 0 | Lead | Read everything above, created the branch, committed the pending guide, wrote the context brief (`docs/SUNROOOF-UPGRADE-BRIEF.md`), built a disposable QA copy (synthetic orders at 15 stages, one login per department). |
| 1 | Lead (six audit agents were started but stopped by the usage limit before reporting; the audit was redone by the lead to save usage) | `docs/SUNROOOF-AUDIT.md`: 28 findings with file:line, work packages. |
| 2–4 | Lead, one phase per session (per the owner's request to cut usage) | Backend fixes, design system and data layer, the shell, five workspaces, cleanup. Each session ran typecheck, lint, tests and the build, and checked the screens in the browser. |
| 5 | Two fresh agents that did not build the code (code review, security review) + lead | Independent review, fixes, final checks, this report. |

Planning and progress live in `docs/SUNROOOF-UPGRADE-HANDOFF.md`.

## 3. Key findings (audit) and conflicts

**P0 (all fixed):** no dispatch screen (A-01); Accounts could not set order value or plan, so handover was impossible (A-02); no Send to client (A-03); saving dates erased the rafter and console dispatch dates (A-04); one factory issue blocked production forever (A-05); one global revision made unrelated saves fail with "Another team updated this order" (A-06); client links could take their address from request headers (A-07).

**P1 (all fixed):** many backend actions had no screen (A-08); rafter payments missing from the UI (A-09); outstanding total double-counted (A-10); Measurement and Factory received designer revenue (A-11); every 403 hid the backend's reason (A-12); uploads timed out at 15 s (A-13); `.dwg` uploads refused (A-14); data layer bypassed TanStack Query (A-15); no form validation (A-16); 361 KB logo in the JS bundle (A-17); two navigations (A-18); no design system (A-19); leftover generic pages (A-20).

**P2:** fixed A-21 (audit rows name the action), A-22, A-23, A-24, A-26, A-27, A-28. Open: A-25 (whole workspace sent on every poll; fine at today's size).

**Docs vs code vs chat:**
- The Magppie rules in `CLAUDE.md` (GST on the bank part, 50/80/80+PDI/100 Accounts gates, dispatch 30 days before handover, PDI 21 days before dispatch) are not part of Sunrooof. Sunrooof uses cumulative plan gates (production, rafter, console). Both were left unchanged; nothing was ported.
- `docs/ARCHITECTURE.md` and `docs/SETUP.md` still describe the older Vite/Windows setup (not rewritten; see next steps).
- Guide §15 test counts were out of date (now 152 backend passes).

## 4. Changes

**Backend** (`backend/sunroof.py`, tests): dates change only what is sent; factory issues resolvable by Factory or the Design Head with a note (owner, 16 Nov); stale revisions accepted only when that order has not changed, bell and punch-in never conflict; client links only from `CRM_PUBLIC_URL` or the configured origin; designer revenue only to the Design Head and admins; audit rows name the action; validated area models; a clear 422 instead of a 500 for a removed visit person; outdated identity tests fixed. 8 new tests, each failing on the old code.

**Design system** (`src/app/globals.css`, `tailwind.config.ts`, `src/components/ui`): semantic colour tokens for light and dark, every pair measured at WCAG AA; system type scale; spacing, radius, elevation, z-index and motion tokens; 44 px touch controls; glass material for floating chrome only, with solid fallbacks for reduced transparency and forced colours; motion off under reduced motion; 22 components (buttons, labelled fields, rupee input in whole paise, dialogs that become bottom sheets on phones, side sheet, menus, tabs, tooltip, virtualised sortable table, stage pill coloured by owner, skeleton, empty, error and notice states, toasts); `/ui-kit` showcase. Documented in `docs/SUNROOOF-DESIGN-SYSTEM.md`.

**Data layer** (`src/hooks`, `src/lib`, `src/types`): complete types matching the backend; Zod schemas for every backend input; one workspace query per department with background refresh paused while a form has unsaved input; a mutation helper that sends the revision, stores the returned workspace and on 409 refreshes while keeping the form; one hook file per domain; Zustand UI store; API client that shows the backend's own messages and uploads without a timeout with progress; proxy refuses a malformed Origin and no longer sends `X-Forwarded-Host`.

**Screens:**
- **Shell:** glass sidebar (collapsible), top bar, phone tab bar, bell (Work/Payments, unseen count, cross, Clear all, opens the order), account menu with appearance, Settings, Tasks page (for me, given by me, done, report done/not done), redirect to your own workspace.
- **Design:** work list (Needs me / With others / All; Cards, Table, Board); order sheet opening on the current step: slot calendar booking and auto-booking, visit review, start design, uploads, versions, send to client (email, copy link, WhatsApp), client decisions, payments with the three gates, send to factory with "PDI required?" (default No), dispatch requests, client details, six dates, profile, areas, activity.
- **Measurement (phone first):** today / coming up / done, one big next step per visit, confirm or decline, move with who and why, on the way, reached (optional location), camera uploads, checklist, submit; Call and Maps.
- **Accounts:** summary, verify queue with reasons and notes, orders with gate balances, decisions, order value and plan form.
- **Factory:** @dnd-kit pipeline from handover to dispatched (mouse, touch, keyboard, screen-reader announcements, only legal next steps, QC fail dialog), buttons for every move, issues report/resolve, required-date change, table.
- **Design Head:** assign with ranking or automatically, approve or return V4+, resolve issues, all orders, team (skills, targets, caps, regions), rules (allocation, skill matrix CSV, Zoho staff sync).

**Review fixes (Phase 5):**
- A poll that started before a save can no longer bring back an older workspace (the newer revision always wins), and every save cancels polls in flight. Before, a fresh save could appear undone for up to 10 s and the next save on that order got a false "Another team updated this order".
- One upload at a time per order (the second picker waits), so a photo picked during a drawing upload is not refused.
- Opening the bell or punching in no longer makes the Design Head's rules and team saves stale; a real staff or settings change still does (shared data now has its own version, `sharedRev`).
- Orders saved before the per-order rule get a version stamp on the next save, so they never accept a stale save.
- Measurement and other teams no longer receive the allocation target (₹40 lakh) or designers' pay grade and review notes; the auto-assign history line no longer contains revenue figures.
- Hosted environments refuse to create client links without `CRM_PUBLIC_URL` instead of sending the backend's address.
- Security headers on every response: `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`, `nosniff`; the proxy also passes FastAPI's own frame and CSP headers. (Before, the proxy dropped them all, so the client approval page could be framed.)
- The bell and Tasks now open the visit in Measurement; a client link can be created without an email (for WhatsApp or copying); clearing amounts that cannot be cleared says so; whole square feet only; the size field shows its error; a card still saving cannot be dragged again.
- Tests added: 3 backend (stale and unstamped orders, revenue in history, hosted links, bell vs rules, Measurement data).

**Removed:** the old workflow screens and their ~80 KB of CSS, the generic contacts/companies/deals/activities/reports/settings pages, unused hooks and types. App CSS is now about 7 KB; the logo is a static file.

**Performance:** the 361 KB inline logo left the JS bundle; tables virtualise long lists; polling went from a hand-rolled 4 s loop per screen to one shared 10 s query that pauses while typing and when the tab is hidden.

## 5. Before and after

| Screen | Before | After |
|---|---|---|
| Navigation | Next sidebar of all five departments for everyone + in-app hash tabs; bell and tasks inside each screen | One shell; only your workspaces; bell, tasks and account menu in the top bar; bottom tab bar on phones |
| Design | Hand-written CSS port; no calendar booking, Send to client, client details, areas or dispatch request | Every Design action in one sheet that opens on the current step; three list views |
| Measurement | Desktop-style lists | Phone-first visit cards with one big next step, camera uploads, Call and Maps |
| Accounts | Could verify but not set value or plan; rafter payments invisible | Verify queue, gate balances for all three gates, value and plan form |
| Factory | Buttons only; no dispatch | Drag-and-drop pipeline through dispatch, issues and resolve |
| Design Head | Team overview; no assignment ranking, skills or rules on screen | To do, ranking explained, team skills and targets, allocation rules |
| Theme | Light only, Arial | Light and dark, system font, AA contrast |

## 6. Checks run (real results)

All run by the lead on 16 Nov 2026, on this Mac (Intel, Python 3.12.14, Node 24.22.1).

| Check | Command | Result |
|---|---|---|
| Backend tests, before the work | `.venv/bin/python -m pytest backend/tests -q` | 140 passed, 25 skipped, **4 failed** (pre-existing, `test_identity.py`, expected `/api/auth/me` without `sessionExpiresAt`) |
| Backend tests, final | same | **155 passed, 25 skipped, 0 failed** (15 new Sunrooof tests; the 4 old failures fixed). The 25 skips need PostgreSQL or a local Supabase bucket, as before. |
| TypeScript | `npm run typecheck` | passes (0 errors) |
| Lint | `npm run lint` | 0 errors, 0 warnings (ESLint added in Phase 3) |
| Frontend tests | `npm test` (Vitest, added in Phase 3) | 47 passed (money parsing, schemas, dates, order focus, visit lists, factory moves, class merging) |
| Production build | `npm run build` (dev server stopped first) | compiled successfully; shared JS 103 kB; largest route `/design-head` 265 kB first load |
| Security headers | `curl -D -` on the dev server | CSP, X-Frame-Options, Referrer-Policy, Permissions-Policy and nosniff present |
| Dependency audit | `npm audit --omit=dev` | 3 findings (1 moderate, 2 high), all in `postcss` bundled inside `next`; build-time only, per the security review; upgrade `next` when convenient |
| Browser journeys (QA copy, synthetic data) | built-in browser | Shell and bell (designer, Accounts, admin; phone; dark); Design stages 2–10 end to end; Measurement full visit at 375 px as an installation manager; Accounts reject, confirm and value/plan; Factory mouse, illegal and keyboard drags, issue block and resolve, QC fail, dispatch ready. Design Head: actions exercised through the proxy (the browser pane was hidden that session). |
| Not checked | | The final redirect of department logins and the Phase 5 frontend fixes were not clicked through in a browser (hidden pane); they are covered by typecheck, lint and code reading. Real email sending, live Zoho, MFA and password reset through the proxy, real phones. |

## 7. Remaining issues, open decisions, next steps

**Open business decisions (left open, not invented):** rafter dispatch gate percentage and where the PDI share sits; how many square feet is a large site; whether 4 is the right "can handle" skill score; whether Rahul and Amit go together; dispatch team login; freight waiver for areas shipping together; simple-project bypass; what "management" receipts are; who the Factory Head is; measurement and PDI checklist templates (staff type the checklist until they arrive); whether changing value or plan after a gate should need re-approval; due-date rules for steps without a date.

**Remaining technical issues (found by the review, existed before this work, left for a separate change):**
- Sessions can be renewed by activity forever (no absolute lifetime), although `docs/SECURITY.md` says at most one hour (medium).
- After a client approves, the link still opens the page and the PDF until it expires (the decision cannot be repeated); the raw link is kept on the order for Design to re-share, so hashing the token protects little (low).
- Measurement can download an order's CAD and client PDF, not only its own visit files (low; check whether client PDFs show prices).
- Login rate limits are per email plus a global 200 per minute; one person could use up the global limit (low).
- Uploads check only the first bytes of a file; downloads are sent as attachments with nosniff (low).
- The whole workspace is sent on every poll (A-25).
- `MoneyInput` keeps invalid typed text after a form reset when the value was already empty (cosmetic).
- Clearing "collected before Design" or a designer's open-order cap is not supported by the backend (enter 0 for the amount).

**Configuration before hosting:** set `CRM_PUBLIC_URL` to the address clients should open (client approval links no longer use request headers); fill `mail/keys.env` and the factory email; rotate the Zoho credentials exposed on 14 Nov.

**Recommended next steps:**
1. Merge `sunrooof-upgrade` into `main` after the owner's review (not pushed).
2. Walk each role through the QA copy on a real phone (site staff) and a laptop.
3. Rewrite `docs/ARCHITECTURE.md` and `docs/SETUP.md` for the Next.js + FastAPI setup on this Mac.
4. Add Playwright end-to-end tests for the five role journeys.
5. Measure the workspace response with 2,000 orders (A-25) before production.
