# Sunrooof upgrade: hand-off to the next model

16 November 2026. Branch `sunrooof-upgrade`. Read [SUNROOOF-UPGRADE-BRIEF](SUNROOOF-UPGRADE-BRIEF.md) first; it is the context brief every phase uses.

## Done so far

- Branch `sunrooof-upgrade` from `main` (`a745f0d`). Commits: the project guide + changelog that were uncommitted, then the context brief.
- `.venv` (Python 3.12, git-ignored) with the backend packages. `cryptography` 48.0.1 locally because 50.0.2 has no wheel for this Intel Mac; `requirements-backend.txt` unchanged.
- Baseline: `.venv/bin/python -m pytest backend/tests -q` = 140 passed, 25 skipped, 4 failed (all `test_identity.py`; they expect `/api/auth/me` without `sessionExpiresAt`, pre-existing). `npm run typecheck` passes.
- A disposable QA backend (fresh SQLite, 15 synthetic orders SR-1001..SR-1015 at stages 1-18, one login per department) plus the Next.js dev server; configs in `.claude/launch.json` (`qa-backend` on 4302, `sunrooof-web` on 4303). The QA script and logins live in the session scratchpad and can be lost on reboot; if they are gone, recreate them from the description above.
- Six read-only audits were started and stopped by the usage limit before reporting. No findings were collected, no code changed.

Facts already confirmed in the code: the Magppie rules in `CLAUDE.md` (GST on the bank part, the 50/80/80+PDI/100 Accounts gates, the 30/21-day timeline) do not exist in Sunrooof, which uses cumulative plan gates for production, rafter and console dispatch. Keep both as they are. The current UI (`src/components/deals/workflow/`) uses hand-written CSS, hash tabs and a manual 4-second poll, not the standard stack; the generic pages (contacts, companies, deals, activities, reports, settings, tasks) are placeholders. Many backend actions have no screen (calendar booking, skill matrix, allocation, presence, areas, dispatch, send to client).

## Progress

- Phase 1 (audit): done, `docs/SUNROOOF-AUDIT.md`.
- Phase 2 (backend): done; 152 passed, 25 skipped, 0 failed.
- Phase 3 (design system and data layer): done, `docs/SUNROOOF-DESIGN-SYSTEM.md`, `/ui-kit`. Phase 4 prompts should also say: read docs/SUNROOOF-DESIGN-SYSTEM.md.
- Phase 5 (independent review, fixes, final checks, report): done. See `SUNROOOF_CRM_IMPROVEMENT_REPORT.md`. The upgrade is complete; merging to `main` waits for the owner.
- Phase 4g (cleanup): done.
- Phase 4f (Design Head): done.
- Phase 4e (Factory, dispatch, drag-and-drop pipeline): done. Remaining: Design Head (reuse `OrderSheet` from Design and `FactorySheet` issues/Resolve), then cleanup.
- Phase 4d (Accounts workspace): done.
- Phase 4c (Measurement workspace, phone first): done. Remaining Phase 4 sessions: Factory + dispatch + dnd-kit pipeline, Design Head, then cleanup of the legacy screens and generic pages.
- Phase 4b (Design workspace): done. `src/components/orders/*` (order sheet, measurement, drawings, payments, factory, client panels) is shared: the Design Head workspace should reuse `OrderSheet` and add assignment, V4+ approval, team and allocation. For QA, start the backend with `CRM_PUBLIC_URL=http://127.0.0.1:4303` so client links point at the Next.js address.
- Phase 4a (shell, navigation, bell, tasks, settings): done. Next: the Design workspace. New workspace pages replace `<WorkflowEntry />` in `src/app/(dashboard)/<workspace>/page.tsx`, read `useUi().openOrderId` to open the order the bell or Tasks asked for, and remove the route from `LEGACY_ROUTES` in `src/components/layout/nav.ts` so dark mode applies. Note for browser checks: when the Browser pane is hidden, React's streamed page swap does not run on a direct page load; navigate by clicking links inside the app instead.

## Cheaper plan: one phase per session

Run each phase in its own session, at most 2 agents at a time, and commit at the end of each. Paste the prompt as written.

### Phase 1: audit (read-only)

> Read docs/SUNROOOF-UPGRADE-BRIEF.md, docs/SUNROOOF-UPGRADE-HANDOFF.md and CLAUDE.md. On branch sunrooof-upgrade, audit the Sunrooof CRM without editing code: (1) backend/sunroof.py and sunroof_rules.py for permission gaps, workflow gaps against the 20 stages, race conditions in `change()` and the public client decision, upload and proxy security (src/lib/backend-proxy.ts, X-Forwarded-Host used for client links); (2) src/ for missing screens, forms without validation, money conversions, accessibility and phone layout. Use at most 2 subagents. Verify each finding in the code. Write docs/SUNROOOF-AUDIT.md: findings with file:line, severity (P0 broken workflow/security/money, P1 UX/a11y/mobile/perf, P2 polish), and a list of work packages with no overlapping files. Commit it.

### Phase 2: backend fixes and tests

> Read the brief, the hand-off and docs/SUNROOOF-AUDIT.md. Fix the backend P0/P1 items only (backend/ and backend/tests/), never changing business rules. Add a pytest for each fix. Run the full suite; report new vs the 4 known failures. Commit in small steps.

### Phase 3: design system and data layer

> Read the brief and the audit. Build the design system in src/: CSS-variable tokens (light/dark, AA contrast) in globals.css and tailwind.config.ts, shadcn/ui components in src/components/ui (button, input, select, textarea, label, form, dialog, sheet, popover, dropdown, tabs, tooltip, badge, card, table, skeleton, toast, empty and error states, stage pill), glass only on floating chrome with solid fallback and reduced-transparency/motion support. Then the data layer: one workspace TanStack Query per department, a mutation helper that sends the cached revision, stores the returned workspace and handles 409 by refetching while keeping the form; Zod schemas mirroring the Pydantic models in backend/sunroof.py; complete types in src/types. Typecheck, commit.

### Phase 4: screens (one workspace per session, in this order)

> Read the brief and the audit. Using src/components/ui and the hooks from phase 3, rebuild the <WORKSPACE> workspace under src/app/(dashboard)/<workspace>/ with React Hook Form + Zod forms, empty/skeleton/error/success states, 44 px tap targets and a phone layout. Cover every backend action this role has (see the brief's roles table). Do not touch other workspaces. Typecheck, check it in the browser at phone and desktop width, commit.

Order: layout/navigation + bell + tasks → Design → Measurement (phone first) → Accounts → Factory + dispatch + dnd-kit Kanban → Design Head (assignment, skill matrix, targets, allocation). Then remove the leftover generic pages and the old workflow components.

### Phase 5: verify and report

> Read the brief and the audit. With 2 fresh subagents (code review + security review) review `git diff main...sunrooof-upgrade`; fix what they confirm. Run every role's journey in the QA app at phone and desktop width, light and dark. Stop the dev server, run `npm run typecheck`, `npm run build`, the full pytest suite; record exact results. Write SUNROOOF_CRM_IMPROVEMENT_REPORT.md in the root (architecture, changes, before/after, checks, open business questions). Commit; do not push or deploy.
