# Changelog

All notable changes to the Magppie CRM. Dates are 2026.

## Unreleased

### Real Zoho data and test logins on the live site; task givers; Calendar and Timeline buttons (17 Nov)
- **Every task names who gave it.** Tasks nobody recorded a giver for (untouched or imported orders) take the person who last moved the order; each card reads "Given by … · for …".
- **Measurement checklist (provisional, flagged on screen):** the free-text box is now the Sunrooof Zoho order fields (site measurements, floor, number of unique areas, site in-charge phone, Google Maps link, site video taken) plus optional notes, prefilled from Zoho where the order has them. To be replaced by Manish's list (`src/lib/measurement-checklist.ts`).
- **Only the Design Head assigns designers** (admins too are refused); an order not assigned within 30 minutes is assigned automatically (best skill match, or the designer with the most room when nobody is rated), with a countdown on the Design Head's to-do and a notification.
- **Measurement team from the 17 Nov meeting** (`scripts/sunrooof_measurement_team.py`, applied on the live site): measurement executives Rahul and Amit (Delhi NCR), Sohail and Anas (Mumbai); installation managers by area: Anand, Girdhar, Merson, Vishal, Ashish, Deepak (Bangalore and around, with Girdhar). Everyone else is off the team (kept on old visits, hidden from pickers). Visits are suggested by area; the people list is grouped by role with areas.
- **Site measurement checklist** from the owner's PDF replaces the provisional list: site access readings, ceiling, flooring, special considerations, layout, photos and videos, general site conditions, sign-off; Y / N / NA with remarks. Mandatory (meeting): rough sketch, site photo, site video (MP4/MOV up to 25 MB, new upload type) and the Google Maps location.
- **Download PDF** of the site measurement checklist in the owner's PDF layout (all 14 sections, the answers, uploads counted, sign-off), built in the browser with jsPDF: in the visit form while filling, and on submitted or approved visits for the visit person and the designer.
- **Ask the designer for details:** the visit person sends what is missing (contact person, site in-charge phone, address, map link…); the designer sees it on the client details and the visit person is told when it is filled in.
- **Stage filter:** "Where it is" is now Stage, with Design total, Design to be made, Design to be approved and Payment; "What's due" is a Due dropdown.
- **Tasks:** a table on laptops with Given by, Given on (date and time), Due date and Late (+1, +2 … in red); days late are kept on closed tasks for the probability matrix.
- **Stamps:** visits record booked, confirmed and reviewed times; every visit step shows its date and time.
- **Laptop notifications:** every new bell line can also pop up as a system notification on the computer, even with the CRM tab in the background (checked every 30 s while hidden); clicking it opens the order. Off until each person turns it on (bell or Settings); the browser asks once.
- **Where it is:** two more chips next to Design: "Design to be made" (measurement done, design in progress) and "Design to be approved" (a version with the Design Head or the client).
- **Design page:** Calendar and Timeline have their own buttons beside the View menu (Cards, Kanban, List).
- **`scripts/sunrooof_zoho_import.py`** reads Sunrooof Zoho CRM (GET only) and brings in the designers (anyone set as Designer on orders, so Lekhni too), installation managers, and the visit people who are not installation managers (as measurement executives), plus up to 10 orders per designer spread over the stages, orders still at measurement, a few per measurement person and a few with no designer. Each order's Zoho payment milestones become its gate dues and receipts (paid and confirmed in Zoho = confirmed; paid only = waiting for Accounts). Marked `zoho-order-…`; `--remove` takes them out. Run on the live site: 79 orders, the 12 sample orders removed.
- **`scripts/sunrooof_test_logins.py`** makes one live-site test login per department (`…@sunrooof.test`, one password kept in `.local/test-logins.txt`), linked to real staff records; `--disable` switches them off.
- **Fixed:** the `crm_app` password in `.local/hosted.env` did not match the live database; a new one is set in the database, the file and Vercel. `MIGRATION_DATABASE_URL` now uses the session pooler (the direct `db.…` host does not resolve from this Mac).

### Go-live preparation: security fixes, end-to-end testing, view pinning (16–17 Nov)
- **Security (from the independent review):** sessions end 12 hours after sign-in however active (new `created` column, Alembic `0007`; run `npm run db:migrate`); a client approval link shows only what was decided once decided, and its PDF is refused (410); Measurement sees and downloads only its own visits' files.
- **Found by end-to-end testing and fixed:** "Accept the handover" was given to the designer instead of the factory; the Done task list showed only each order's last 10 closed tasks; workspace pages could draw differently on the server and in the browser (React hydration mismatch) because the shell already held the data; during the redirect to your own workspace the page now shows a placeholder instead of another layout; visit file links are 44 px on phones.
- **Pin a view:** Design (Cards, Table, Board) and Factory (Pipeline, Table) have a Pin button; the pinned view opens every time, trying another view does not change it, and each person's pins are kept separately (in this browser).
- **Operator command** `python -m backend.sunroof_member` links a login to its department and staff record (`--list` shows staff ids).
- **Go-live checklist:** `docs/SUNROOOF-GO-LIVE.md`; `.env.production.example` names `CRM_PUBLIC_URL`, `CRM_BACKEND_URL` and the mailbox file.
- **Checked:** an automated journey through all 20 stages with every role and the refusals (fresh test database); every role at laptop and phone size, light and dark, against the production build in a headless browser (19 of 19 clean); pytest 160 passed, 25 skipped, 0 failed; 49 frontend tests; typecheck; lint; build.

### Sunrooof upgrade, Phase 5: independent review, fixes and report (16 Nov, branch `sunrooof-upgrade`)
Two fresh reviewers (code and security) went through the whole branch. Fixed: stale polls can no longer overwrite a fresh save; one upload at a time per order; bell and punch-in no longer make rules and team saves stale (`sharedRev`); unstamped orders are stamped on the next save; Measurement and other teams no longer receive the allocation target or designers' pay grade and notes; no revenue in the auto-assign history line; hosted environments refuse client links without `CRM_PUBLIC_URL`; security headers (CSP frame-ancestors, X-Frame-Options, Referrer-Policy, Permissions-Policy, nosniff) on every response, and the proxy passes FastAPI's own; the bell and Tasks open the visit in Measurement; a client link can be made without an email; small form fixes. Report: `SUNROOOF_CRM_IMPROVEMENT_REPORT.md`.

### Sunrooof upgrade, Phase 4g: cleanup (16 Nov, branch `sunrooof-upgrade`)
- Removed the old workflow screens (`src/components/deals`, 4,000+ lines and six stylesheets of about 80 KB), the generic CRM pages that were never part of Sunrooof (contacts, companies, deals, activities, reports, settings/organization, pipelines, members, custom fields), and the hooks and types only they used. The app's CSS is now about 7 KB.
- A department login is sent to its own workspace (an Accounts login opening `/design` goes to `/accounts`; `/` goes to your workspace). Admins and readers can still open every workspace. Before, the new screens would have shown one department's layout with another department's data.
- Dark mode now applies everywhere (no light-only screens remain). Lint has no warnings left.
- `docs/NEXT-FRONTEND.md` describes the new structure.

### Sunrooof upgrade, Phase 4f: the Design Head workspace (16 Nov, branch `sunrooof-upgrade`)
`/design-head` is rebuilt (`src/components/design-head`); no department route uses the legacy screens any more.
- **To do:** orders to assign (Assign automatically, Assign all automatically, or See ranking: best match first, the skills the order needs, each designer's lowest needed skill, this month's revenue against target with a bar, open orders, punched in; assign anyone by hand), V4+ drawings to approve (client PDF and CAD, last feedback, Approve for the client or Return with a required reason), and open factory issues (Resolve with a required note).
- **Orders:** every order in a sortable table, opening the same order sheet Design uses.
- **Team:** designers with the eight skills (green when at or above the minimum), punched in, open orders, revenue against target; edit skills, own monthly target, cap on open orders and location; visit people with role, region and location; add a designer or visit person.
- **Rules:** monthly revenue target for everyone, minimum skill, the large-site size (still to be decided; left empty), skill matrix CSV upload, and Read staff from Zoho (read only).
- Checked through the Next.js proxy as the Design Head: ranking for an HNI residential order, manual assignment, returning V4 without a reason refused, approving V4 sent it to the client, editing a designer's skills and target, saving the rules. (The Browser pane was hidden this session, so the screens were not clicked through; the actions they call were.) Typecheck, 47 frontend tests and the build pass.

### Sunrooof upgrade, Phase 4e: the Factory workspace, dispatch and the drag-and-drop pipeline (16 Nov, branch `sunrooof-upgrade`)
`/factory` is rebuilt (`src/components/factory`, generic board in `src/components/kanban/pipeline-board.tsx`).
- **Pipeline** (@dnd-kit/core): New handovers → Accepted → In production → QC → QC passed → Waiting for dispatch payment → Dispatch requested → Ready to dispatch → Dispatched. Dragging a card to a column performs the real action (accept, start, complete, QC pass, packed, ready, dispatched; rafters first, then consoles). Only the next step is allowed; QC can fail back to production through a dialog. Allowed columns light up while dragging. Mouse, touch (press and hold) and keyboard (Space, arrows, Space, Escape); screen readers hear each step. The card moves at once and springs back with the server's reason if the save is refused. The drop column is the one under the pointer.
- **Buttons as well as dragging:** every card and the order sheet have the same next-step button, so dragging is never the only way.
- **Order sheet:** stage, required date with overdue badge, next step and QC failed, what to make (models, part codes, PDI, size, ship-to, designer, ships with), required-date change (the only date the factory may move), issues with Report an issue and Resolve (note required; the Design Head is told when an issue is reported), QC history, rafter and console dispatch status. No payment details.
- **Table view** with required date, models, city, open issues and designer.
- Checked in the browser as Factory: a mouse drag accepted a handover; dragging back to New handovers was refused ("not the next step. Nothing changed."); a keyboard drag started production; an open issue blocked Start with the server's message until it was resolved with a note; QC failed needed repair or replace and a reason and went back to production; rafters marked ready from the card. Phone width: only the board scrolls sideways; nothing under 44 px. Typecheck, lint (0 errors), 47 frontend tests and the build pass.

### Sunrooof upgrade, Phase 4d: the Accounts workspace (16 Nov, branch `sunrooof-upgrade`)
`/accounts` is rebuilt (`src/components/accounts`).
- **Summary:** payments to verify (count and amount), orders with no value or plan, money still due before the factory (production gates) and before dispatch (orders at the factory).
- **To verify:** every payment Design sent, oldest first, with amount, gate, reference, mode, where it was received, dates, and a warning when the order has no value or plan yet. **Verify** opens the details with "still due at this gate", Confirm received, or Reject with a reason (Not received, Information incomplete, Reference does not match, or Other typed) and an optional Accounts note.
- **Orders:** sortable, virtualised table with plan, value, confirmed (including Sales' booking money), with Accounts, and the amount still due at each gate (production, rafters, consoles).
- **Decided:** the last 100 confirmations and rejections with reasons and notes.
- **Order money sheet:** a form for the order value, the payment plan (with each plan's shares shown) and the money Sales collected before Design; only changed fields are sent (audit A-02). Below it the three gates and the payments, each waiting one with a Verify button. Accounts never records payments; the designer's form is hidden here.
- The designer now also sees Accounts' note on a payment.
- Checked in the browser as Accounts: rejected a payment (refused without a reason, then saved with reason and note), confirmed ₹1,50,000 (the production gate moved from ₹3,00,000 to ₹1,50,000 due, matching SM 80% of ₹10 lakh minus ₹5 lakh from Sales and ₹1.5 lakh confirmed), and changed the Sales amount so the gate was met and the order moved to Approved. Phone width: no overflow, nothing under 44 px. Typecheck, lint (0 errors), 43 frontend tests and the build pass.

### Sunrooof upgrade, Phase 4c: the Measurement workspace, phone first (16 Nov, branch `sunrooof-upgrade`)
`/measurement` is rebuilt (`src/components/measurement`).
- **Visits list:** Today (including visits whose date has passed), Coming up and Done; opens on the first list that has visits. A banner lists visits an installation manager still has to confirm; another lists corrections asked by designers. Each card: day and slot, client, address (city not repeated), status, moves count, and one big next step (Confirm or decline, I'm on the way, Reached site, Add results / Fix and resubmit) plus Call and Maps buttons. Punch in for today. Admins can filter by visit person.
- **Visit sheet:** progress steps, the designer's correction note, the three-moves flag, Confirm / Move it / Decline (installation managers), I'm on the way, Reached site (sends the location only if the phone allows it within six seconds; never blocks), site and client facts with Call client, Call contact person and Open in Maps, the move history.
- **Move a visit:** the person's own free slots only, plus who they spoke to and why (both required); warns that the third move alerts the designer.
- **Results:** upload measurement drawings and site photos (the camera opens on phones) with progress, write what was checked one item per line (the checklist templates are still to come from Manish), then Send to the designer; refuses to send without a drawing, a photo and at least one line.
- No money anywhere: checked that the Measurement workspace response has no amounts and no designer revenue.
- Checked on a 375 px phone as the installation manager: confirm banner, move (third move flagged and logged), on the way, reached, uploads, checklist, submit; no control under 44 px, no sideways scroll. Typecheck, lint (0 errors), 43 frontend tests and the build pass.

### Sunrooof upgrade, Phase 4b: the Design workspace (16 Nov, branch `sunrooof-upgrade`)
`/design` is rebuilt on the design system (`src/components/design`, shared order pieces in `src/components/orders` for the Design Head workspace to reuse).
- **Work list:** Needs me / With others / All (decided by the open task, so a V4 waiting on the Design Head is not "yours"), search across every name and ID, Cards, a sortable virtualised Table and a Board by stage; overdue first. Admins and the Design Head can filter by designer.
- **Order sheet** (side sheet; full screen on phones) opens on the tab of the current step and highlights it: stage, progress (step N of 20), next task and due date, missing-from-Sales count. Tabs: Work, Client, Money, Activity.
- **Measurement:** a week-by-week slot calendar (the people who cover the site first, "Show everyone", busy and past slots disabled), "Earliest" suggestion, automatic booking, visit progress (booked → confirmed → on the way → reached → submitted → approved), lateness, reschedule log and the third-reschedule flag, visit files, approve or ask for corrections (reason required). PDI booking after client approval.
- **Design:** Start design, upload a new CAD (DWG or PDF) and client PDF with progress, submit versions (V4+ to the Design Head), email the client, copy the link, WhatsApp desktop and web links, email status, and record the client's answer (reason required for changes). (Audit A-03.)
- **Money:** the three gates (Production, Rafter dispatch, Console dispatch) with what is due, confirmed and with Accounts; the payments list with rejection reasons; record a payment with a rupee box that stores whole paise. (A-09, A-10, A-16.)
- **Send to factory:** checklist of what is still needed, then a dialog asking "PDI required" (default No; Yes needs an approved PDI).
- **Factory and dispatch:** factory progress, QC failures, open factory issues, rafters then consoles with part codes, planned dates and Request dispatch when the payment is met. (A-01, Design side.)
- **Client:** client details (only changed fields are sent), all six key dates (only changed dates are sent; A-04), project profile, and Add an area. (A-08, Design side.)
- **Fixes found while testing:** the theme setup returned a value from a React effect (console error); version file links were 26 px tall on touch.
- **Checked in the browser** as a designer on the QA copy: booked a measurement from the calendar, reviewed the submitted visit, started design, uploaded a `.dwg` with no browser file type, submitted V1, sent it, approved it through the client's own link, recorded ₹3,00,000, set dates (a 409 after Accounts' change refreshed and kept the form), and sent the order to the factory without PDI: stages 2 to 10 from the new screens. Typecheck, lint (0 errors), 40 frontend tests and the build pass.

### Sunrooof upgrade, Phase 4a: shell, navigation, bell and tasks (16 Nov, branch `sunrooof-upgrade`)
- New frame for every signed-in page (`src/components/layout/app-shell.tsx`): a glass sidebar on desktop (collapsible to icons, remembered), a top bar with the bell and the account menu, and a bottom tab bar on phones and tablets. It shows only the workspaces this login may open; admins get a workspace switcher on phones. "Skip to content" link; 44 px targets.
- Bell (`notification-bell.tsx`): Work and Payments tabs, red unseen count that clears on opening, a cross per line and Clear all per column (both shown at once, saved per person), and a click opens that order in its workspace.
- Account menu: who is signed in, appearance (match device, light, dark), Account security, Sign out. Settings page with the same.
- Tasks page (`/tasks`): For me, Given by me, Done; due and overdue labels in India time; search; Report done / not done (reason required for not done) in a dialog; Open goes to the order.
- Dark mode is live on rebuilt pages; the department workspaces stay light until they are rebuilt.
- The old department screens lose their own bell and task buttons (now in the shell) and open an order when the bell or Tasks asks them to. `Inbox.tsx` removed.
- Checked in the browser as designer, Accounts and admin, at desktop and phone width, light and dark. Typecheck, lint (0 errors), 31 frontend tests and the build pass.

### Sunrooof upgrade, Phase 3: design system and data layer (16 Nov, branch `sunrooof-upgrade`)
See `docs/SUNROOOF-DESIGN-SYSTEM.md`; components shown at `/ui-kit`.
- Colour tokens for light and dark, every pair measured at WCAG AA; system type scale; radius, elevation, z-index and motion tokens; 44 px touch controls; a glass material for floating chrome with solid fallbacks (reduced transparency, forced colours) and no motion under reduced motion.
- Components in `src/components/ui`: buttons, inputs, select, checkbox, labelled field, rupee input (integer paise), card, badge, stage pill coloured by owner, dialog (bottom sheet on phones), order sheet, menu, popover, tooltip, tabs, table and a virtualised sortable data table, skeleton, empty, error and notice states, toasts.
- Data layer: complete backend types, a Zod schema for every backend input, one workspace query per department, a mutation helper (revision, 409 refresh that keeps the form, toasts), and one hook file per domain.
- API client: errors show the backend's reason (403s no longer say "permission to view this department"); uploads have no 15 s timeout and report progress; `.dwg` gets an accepted content type. Proxy: a malformed Origin is refused instead of crashing; no `X-Forwarded-Host`.
- The 270 KB logo is a static file instead of base64 in the JavaScript bundle; it inverts on dark backgrounds.
- Legacy field CSS scoped to the old screens so it no longer overrides new components.
- `error.tsx`, `loading.tsx`, `not-found.tsx` for the dashboard. ESLint (`npm run lint`) and Vitest (`npm test`, 27 tests).
- Checks: typecheck, lint (0 errors), 27 frontend tests and `npm run build` pass; the old screens look unchanged.

### Sunrooof upgrade, Phase 2: backend fixes (16 Nov, branch `sunrooof-upgrade`)
From the audit in `docs/SUNROOOF-AUDIT.md`:
- Saving some dates no longer clears the others (rafter and console dispatch dates were wiped).
- Factory issues can be resolved by Factory or the Design Head with a note (owner's decision, 16 Nov); only open issues block production. The Design Head is told when an issue is reported.
- A save is refused as "Another team updated this order" only when that order really changed; opening the bell or punching in no longer causes conflicts for others.
- Client approval links use `CRM_PUBLIC_URL` (or the configured origin), never request headers. **Set `CRM_PUBLIC_URL` to the address clients should open.**
- Designer revenue against target is sent only to the Design Head and admins.
- Audit rows name the action (for example `sunroof.orders.receipts.review.reject`).
- Area model lines are validated; a visit whose person was removed returns a clear error.
- Tests: 8 new; full backend suite 152 passed, 25 skipped, 0 failed (the 4 old `test_identity.py` failures are fixed).

### Complete project guide (16 Nov)
- `docs/SUNROOOF-PROJECT-GUIDE.md`: architecture, folders, database, sign-in and permissions, the 20 stages, every business rule, tasks and bell, API, screens, integrations, configuration, running, tests, Git status, decisions with their sources, open questions.

### Sunrooof: Design Head's rules, tasks, bell and views (14 Nov)
- Allocation: skill matrix decides who can take an order (each needed skill ≥ 4), then the most room under the monthly revenue target (₹40 lakh default, editable per designer).
- Measurement: Delhi NCR → Rahul and Amit, Mumbai → Sohail and Anas, other cities → Installation Managers.
- Task list for everyone (for me, given by me, done; due dates; report done / not done) and a Magppie-style bell (two columns, cross per line, Clear all, no repeats, red count).
- Work list views: Cards, Table, Kanban, Calendar, Agenda, Status.
- Tests: 25 in `backend/tests/test_sunroof.py`.

### Sunrooof: full backend workflow (14 Nov)
Whiteboard stages with owners, automatic designer allocation (skill matrix, punch-in, location, workload), measurement calendar with three daily slots and automatic booking, counted reschedules by Executives and Installation Managers, visit progress (on the way, reached, done), client approval by email link with WhatsApp share links, designer-edited client details, cumulative payment gates from the existing payment plans, PDI-required question on handover with the factory email, QC failure back to production, rafter then console dispatch, notifications, areas under a project, and a read-only Zoho staff sync. See [SUNROOOF-BACKEND-WORKFLOW](docs/SUNROOOF-BACKEND-WORKFLOW.md). Tests: 21 in `backend/tests/test_sunroof.py`; the skill matrix sheet drives allocation. UI redesign comes later.

### Sunrooof: CRM login instead of Clerk (14 Nov)
- The Next.js screens now sign in with the CRM's own login (email/password, authenticator, reset, 20-minute idle sign-out). Clerk is removed (`@clerk/nextjs` uninstalled, middleware and Clerk pages deleted).
- `/api/*` and the login pages go to FastAPI through a same-origin proxy (`src/lib/backend-proxy.ts`); set `CRM_BACKEND_URL`.
- The work list's Next step column uses the new journey labels.
- Checked against the QA backend: redirect to login, workspace loads, a save works, writes from another origin are refused. See [NEXT-FRONTEND](docs/NEXT-FRONTEND.md).

### Sunrooof: design to factory unblocked (14 Nov)
From the round-robin, designer-stage and codes meetings (13 Nov). Before this, an order stopped at Drawings: nothing handled versions, client approval, dates or Send to factory.
- **Drawing versions:** the designer uploads a CAD file (DWG/PDF) and a client PDF, then submits V1, V2… One open version at a time; files cannot be reused. V4 and later go to the Design Head first. The designer records "Approved by client" / "Rejected by client" (reason required) after sharing by mail or WhatsApp.
- **Start design:** a separate click after measurement approval, so client holds and design time are visible.
- **Key dates:** dispatch needed by, rafter installation, console installation, inauguration.
- **Send to factory:** needs the client-approved drawing, production dues confirmed by Accounts, a dispatch date, a shipping address, and either an approved PDI or "Send without PDI".
- **Next step label** on every order (`journey`), using the whiteboard names (Measurement to be assigned … Ready to dispatch).
- **Missing from Sales** list (`gaps`): shipping address, city, state, phone, and a state that is not Indian (the "Mumbai / Dubai" case).
- **Reschedules:** counted per visit; the third is flagged to the designer, not blocked.
- **Measurement sees no money:** cash flow and balances are no longer sent to Measurement.
- **Error messages:** the screens now show the backend's reason instead of "Request failed with status code 422".
- One set of order types (`src/types/deal.ts`); `workflow/model.ts` re-exports them.
- Tests: 4 new in `backend/tests/test_sunroof.py` (10 pass). Typecheck and `npm run build` pass. Not checked in a browser: the Next.js screens need Clerk keys and backend Clerk verification.

### Local admin for a fresh clone (22 Oct)
- `python -m backend.local_admin` creates or resets an admin on a laptop's own development database (default `admin@magppie.local`), with a password of at least 8 characters typed at a hidden prompt.
- It refuses preview, production, Vercel and any database that is not on localhost. No password is stored in the repository.
- Tests: `backend/tests/test_local_admin.py` (5). See [SETUP](docs/SETUP.md).

## v1.0-rc6 (22 Oct, 6e42372)
Change password, the sign-in Show button fix and the cloud readiness pack, merged to `main` from PR #1. Local image `magppie-crm:rc6-6e42372`; see [FINAL_DEPLOYMENT_CHECKLIST](docs/FINAL_DEPLOYMENT_CHECKLIST.md).

### Sign-in Show button and formatting fixes (22 Oct)
- The Show/Hide button sits inside the sign-in password box again. The change-password section had reused the sign-in form's `auth-password` class; it is now `auth-change-password` (5f8c1c1).
- Prettier formatting for the change-password files, so `format:check` passes in CI (ae0b2a5).

### Change password from Account security (22 Oct)
- New "Change password" section on `/security`, backed by `POST /api/auth/password`.
- It needs the current password, and a code when an authenticator is enabled. Unenrolled admins must enrol first.
- Other sessions, open reset links and pending sign-in challenges end; this session stays signed in. The change is audited as `auth.password_changed`.
- Tests: `backend/tests/test_password_change.py` (8) and `backend/react/tests/password.test.tsx` (4). See [SECURITY](docs/SECURITY.md#changing-your-password).
- Fixed a garbled folder path in `docs/PRODUCTION_SECRETS.md`.

### Phase 7: cloud readiness pack (22 Oct, documentation only)
- `docs/DEPLOYMENT.md` rewritten as the readiness pack. It covers:
  - environments, and the variables per environment (names only);
  - the migration order and the runtime-role command;
  - the Gate B and Gate C step lists;
  - a cutover runbook with rollback;
  - the backup schedule, monitoring and alerts;
  - the decisions still open.
- No cloud resource was created or changed.

## v1.0-rc5 (22 Oct, df57e00)
UI polish: design system, one shared app shell, components on every screen, smooth refresh, and full verification. See the Phase 1–6 entries below.

### UI polish, Phase 6: verification (22 Oct)
- **New checks:**
  - `npm run ui:a11y`: accessible names, landmarks, a keyboard Tab walk, and Escape for the drawer, bell and user menu.
  - `npm run ui:visual`: 12 screenshot baselines on synthetic data with a frozen clock, committed in `tests/ui/visual/baselines`.
  - The layout audit also covers zoom 200% and Windows 125%/150% (`--widths zoom200,win125,win150,laptop125`).
- **Fixes:**
  - the Sales bell closes on Escape;
  - Accounts and Measurement tab badges keep their place while counts load, so the tabs no longer move.
- **New docs:** `docs/UI_GUIDE.md` (tokens, breakpoints, shell and component rules, real-phone checklist), and an ARCHITECTURE UI section.
- **Results:** in FINAL_DEPLOYMENT_CHECKLIST ("UI polish regression").

### UI polish, Phase 5: smooth and fast (22 Oct)
- **Background refresh changes nothing on screen when nothing changed.**
  - Accounts, Management and the Measurement bell now skip the update when the saved revision is the same, as Sales and Design already did.
  - Management's poll no longer flips a loading state, and the Measurement bell stops polling while the tab is hidden.
  - The existing "busy" pause while typing or with a menu open is unchanged.
- **Stable row keys:** Sales approvals and Design lists use client + kind instead of list position.
- **Inline saving feedback:** the field just changed shows Saving… / Saved / Not saved on its label line (Sales and Design). It reads the stores' existing status, and the save logic is unchanged. A plain "Changes saved" toast fades after 3 s.
- **Micro-interactions (150–200 ms):** button press, content fade after the skeleton, window rise, drawer and panel slide, tab indicator. None run under `prefers-reduced-motion`.
- **Long lists (500+ rows), measured instead of virtualised:**
  - A background refresh causes no style or layout work, because unchanged rows produce no DOM changes.
  - On desktop the longest task is 163 ms (Architects, 520 editable rows).
  - CSS virtualisation (`content-visibility`) was tried and reverted, because estimated row heights made the page jump on refresh.
  - JS windowing for the Architects editor stays an option if real phones feel slow.
- **Lazy loading:** Measurement Reports is its own chunk (3 KB), like the map. Every module's initial bundle is within +2.2% of the pre-polish size.

### UI polish, Phase 4: components on every screen (22 Oct)
- **Shared component CSS:** `shared/look.css` is one tokenised component layer, with the old "calmer colours" overrides folded in.
- **Touch sizes** (`--tap`): buttons, fields, list rows, steps and map controls are 44 px on touch screens and below 1024. With a mouse they are 40 px (32 px for small).
- **Buttons:**
  - one set: default, dark, line, warn, small and round;
  - a busy button keeps its width (`StableLabel`: Upload, Refresh, Save payment).
- **Chips:** one system, with status pills and priority tags sharing size and semantic colours.
- **Tables:**
  - numeric columns are right-aligned, and rows have a fixed minimum height;
  - below 768 the Sales lists, Accounts tables, Management people and client tables, and the Design board and tracker become labelled cards (`cardify`, `useCardLabels`);
  - master data stays a sideways-scrolling table, so all of its 40 columns stay reachable.
- **Tooltips:** any text cut off with "…" shows its full text on hover (`useAutoTitle`, everywhere).
- **Windows (dialogs):**
  - full-screen sheets on phones, with a sticky close bar;
  - the page behind does not scroll;
  - native focus trap, and focus returns to the opener.
- **Bell panel:** stays inside the screen at every width.
- **"Also today":** below 1280 it is a side panel with a backdrop, a close button and Escape; focus moves in and comes back.
- **Saving, saved, read-only and error notices:** one toast position (top on phones, bottom-left on desktop), so they no longer push the page.
- **Loading:** skeletons in the shape of each module's first screen. Empty states have one centred style.
- **Fixes:**
  - Design's list rows no longer render as unstyled native buttons;
  - the Accounts Summary no longer overflows on phones.

### UI polish, Phase 3: design system and app shell (22 Oct)
- **Tokens** (`shared/tokens.css`): spacing, type scale with fixed line heights, weights, radius, shadows, control heights, a z-index scale, motion and semantic colours. The old names stay as aliases.
- **One breakpoint set everywhere: 640 / 768 / 1024 / 1280.** It replaces 600/700/1000/1100/1200 in CSS and the 700 px JavaScript query.
- **No more squeezed lists.** Below 1024 the page scrolls as one document and lists take their natural height. From 1024 the main column scrolls and lists keep at least 320 px. This fixes the phone and landscape lists that collapsed to 0–48 px.
- **One header for all five modules** (`backend/react/src/Shell.tsx`):
  - fixed height, and the logo and department tabs sit in the same place in every module;
  - the active tab has an underline indicator, with no weight change;
  - search collapses to an icon below 1280;
  - New opportunity floats on phones;
  - the user menu is last in the keyboard order;
  - "Tavneet" is now **Management**; the Person selector stays in the Management toolbar.
- **Sidebar:**
  - below 1024 it is a drawer opened from the header, with Escape, swipe and backdrop to close, and focus returns to the menu button;
  - fixed 248 px on desktop, collapsing to 64 px icons;
  - right-aligned counts, and no bold on the active item.
  - Design keeps its sidebar on My tasks, so the content no longer jumps.
- **Stage and view tabs** share the department tab style. The status bars, filter toolbar and page header follow one pattern.
- **CSS clean-up:**
  - `!important` 23 → 0, duplicated selectors 63 → 0;
  - every z-index is a token, and `scrollbar-gutter: stable` is set on every scroller;
  - the dead workflow-panel CSS is removed.
- Presentation only: no API, data, save, permission, auth or calculation change.

### UI polish, Phase 2: layout audit (22 Oct, read-only)
- New `tests/ui/layout-audit` (`npm run ui:audit`): Playwright visits every screen and state at 10 widths on synthetic data. It reports page overflow, overlaps, obscured or off-screen controls, clipped text, squeezed scroll areas, touch targets under 44 px, CLS (load, refresh, tab switch), and focus or scroll lost after a background refresh. `npm run ui:css-map` lists breakpoints, `!important`, hard-coded values and duplicate selectors.
- `scripts/serve_workflow_qa.py` takes `--dataset stress|one|empty` and `--port`; the default is unchanged.
- No app code changed. The audit report is private (`.local/ui-polish/AUDIT.md`).

### UI polish, Phase 1: move and local start (22 Oct)
- The project now runs from `C:\Users\am600\Projects\CRM-CLAUDE` (moved out of OneDrive). No tracked file points at the old path.
- New **Stop CRM.cmd** (`scripts/stop_local.py`): stops only this folder's CRM server, then `supabase stop` with data kept.
- The launcher redacts Supabase keys and database passwords before writing `.local/launcher.log`.
- The backend runner no longer logs a traceback when a browser drops a connection on Windows (WinError 10054).
- `Start CRM.cmd` points at `docs/SETUP.md`; SETUP has the daily start/stop steps and "do not update the Supabase CLI".
- `.claude/` is ignored. `@playwright/test` 1.64.0 added for the UI audit.
- Gate 1 cleanup (approved): the Zoho read keys now come from `C:\Users\am600\Magppie-Keys\crm-measurement-zoho.env`. Removed: the stale `C:\Projects\CRM-CLAUDE` copy (rc2), the retired-cluster `backend-local.json`, key lines in the old launcher log, 235 old `.local` evidence items, old CRM/Supabase images, QA containers, the old `magppie-crm-local` volumes and the build cache. Live data unchanged.

### Phase 7: preview preparation (22 Oct)
- New operator command `backend.runtime_role`: a least-privilege runtime role (`crm_app`), with read/write on the CRM tables and a role-scoped RLS policy only. It has no DDL, no BYPASSRLS and no Supabase API roles, and it is idempotent. The password is sent to the server only as a SCRAM verifier. The command verifies itself and is tested against a real PostgreSQL role.

## v1.0-rc3 (22 Oct)

### Phase 6: regression (22 Oct)
- Full regression passed: frontends 212 tests; backend 124 (including real Storage); CRUD/roles 28; container smoke 121/121; 40 viewport views; secret scan clean. Details are in FINAL_DEPLOYMENT_CHECKLIST.

### Phase 2: cleanup (21 Oct, Gate A)
- Archived retired code on branch `archive/legacy-2026-10` and removed it from `main`:
  - `online/`, `vercel/`, `windows-helper/`, `deploy/staging/`;
  - the 4300 launchers `run.cmd`, `run.sh`, `measurement/server.py` and `measurement/start.cmd`;
  - `test/`, `pre-sales/`, `post-sales/`, the tracked `backup/` code snapshots and the five `legacy.html` entries.
  `core/` and `shared/kit.js` stay, because they are still imported or tested.
- Moved 18 older backups, the old `data/` folder, the pre-Supabase cluster and the migration uploads into one AES-256 archive outside OneDrive. All 3,923 files were verified before the originals were removed.
- Dropped the QA databases, 85 synthetic `test_*` schemas found inside the live database, and the QA bucket. Live data was unchanged.
- Removed the merged remote branch `satya_end_changes`.

### Phase 3: restore (21 Oct)
- Added `scripts/restore_postgres.py`, a one-command restore into a new, empty database only, optionally with a new private bucket. It refuses the live database or bucket, non-empty targets and tampered backups.
- Fixed the duplicate `public` schema restore failure by restoring through a filtered `pg_restore` list.
- Restores now re-apply RLS and revoke PUBLIC/anon/authenticated access.
- `backup_postgres.py --restore-check` now uses the same path.
- `backend/tests/test_api.py` now refuses any database that is not a local `crm_crud_test_*` one.
- Rehearsed: 15 tables, 28 clients and 15 attachments matched.

### Phase 4: docs (22 Oct)
- Consolidated the docs into ARCHITECTURE, SETUP, DEPLOYMENT, OPERATIONS and SECURITY, plus this changelog.
- Moved older reports to `docs/history/`.
- Start instructions now point to `Start CRM.cmd` / 4301, and port 4300 is marked retired. The business rules in CLAUDE.md are unchanged.

### Phase 5: product finishing (22 Oct)
- MFA policy: admins must use an authenticator; reader and assigned stay optional.
  - It is enforced on the server: an unenrolled admin gets a 403 `mfa_enrollment_required` response from every data API, and pages redirect to `/security`.
  - Admins cannot disable MFA.
  - Hosted environments fail closed without the MFA key.
- Account security page explains the requirement, and the session script sends a blocked admin to `/security`.
- New operator command `backend.reset_mfa` for identity-verified lost-factor recovery (owner Satya Bhardwaj), documented in SECURITY.
- No logo change and no business-rule change (as decided).

## v1.0-rc2 (21 Oct, 7469f56)
- Hosted identity isolation: environment realm UUID, account and session bindings (Alembic 0004).
- Password recovery by email, off by default (0005).
- Authenticator MFA with recovery codes, opt-in (0006). Logout also revokes pending MFA challenges.
- Account security page and account menu; Quiet Graphite sign-in, recovery and MFA screens.
- Reader permissions enforced in every module; archived architects preserved.
- CI aligned to an isolated `crm_crud_test_ci` database, with consistent line endings.
- Deployment-readiness docs, and a local restore rehearsal: 15 tables and 15 attachment hashes matched.

## v1.0-rc1 (21 Oct, 78d14b1)
- FastAPI backend with local admin login, PostgreSQL (Alembic 0001–0003) and local Supabase PostgreSQL + private Storage. All 28 clients and 15 attachments were reconciled at cutover.
- Sales, Design, Accounts, Measurement and Management migrated to React 19 + TypeScript, plus a React login.
- Unified responsive layouts, navigation and user menus.
- One-click `Start CRM.cmd`, a multi-stage Docker image, CI on Ubuntu and Windows, and future Vercel configuration with Git auto-deploy disabled.
- Regression suites and isolated CRUD verification. Factory email disabled (403), signatures off, Zoho read-only.
