# Sunrooof UI/UX report

17 November 2026 · branch `sunrooof-design` · frontend only (`src/`). No backend, API, money maths, stage or role change. No new libraries.

## What changed

- **Colour (45 / 45 / 10):** about 45% lavender-white canvas with a quiet sky and peach wash, 45% white surfaces, 10% violet accent (primary buttons, the active sidebar item, selected chips, today on the calendar). Light and dark; text pairs kept at AA.
- **Shared components (every screen gets these):** tokens in `globals.css`; system font stack with Inter; Apple-style segmented control (`tabs.tsx`); glass with a specular edge on the top bar, sidebar and sheets only (solid fallback kept); `Sheet` can open from the bottom for phones; new `SkeletonBoard`.
- **Designer page:** one compact toolbar (title, count, search, view switcher) and one filter panel, so orders start higher on the screen. Board columns carry a thin stripe in their owner's colour and are denser.

## Views (dropdown, top right)

Cards (the original cards), Board (stage columns), List (sortable: client, stage, designer, next due, due date, amount due), Calendar (month and week; each order on its next due date), Timeline (one row per order with its dates). All read the one workspace query; no extra API calls. The last view is remembered per person; the pin button fixes a view as the default and wins over the last view.

## Filters (one bar, remembered per person)

- **All / Needs me.** Needs me = the open task is addressed to the designer, or with no task the stage belongs to Design.
- **What's due** (any of): Payment = stage is production or rafter payment pending. Measurement = stage is measurement to assign / in progress, or an open measurement visit. Factory = handover to factory through ready and packed. PDI = an open PDI visit, or PDI required and not approved.
- **Where it is** (one): by the owner of the current stage (Design and Design Head, Measurement, Factory); At PDI = an open PDI visit; Dispatched = final stage.
- **Next due** = earliest of the task due date, open visit dates, dispatch dates not yet dispatched, and future installation and handover dates. Red dot = before today; amber = within 3 days. Amount due = balance of the first payment gate with a balance, as sent by the server.
- Rows combine with AND; What's due with OR. On desktop the chips use short names (Payment, Measurement, Factory, PDI) so both groups fit; phones get the full names in a Filter sheet.

## Checks (real results)

- `npm run typecheck`: passed. `npm run build`: compiled, all routes built. `vitest`: 49 of 49 passed. ESLint on changed files: clean.
- Seen in the browser with the QA designer login: Cards, Board, List, Calendar, Timeline, the view dropdown, filter chips and the phone Filter sheet; light and dark. No page-level horizontal scroll at 375 px (Cards and Calendar checked at phone width).

## Skipped or to confirm

- Board on the designer page is not drag-and-drop: stages change only through actions (existing rule).
- Orders in Accounts verification or with the dispatch team (before Dispatched) have no "Where it is" chip; they show under All.
- No "done" flag exists for installation or handover dates, so past ones are not marked overdue.
- "A client reply waiting on me" has no field of its own; it is covered only when the server raises a task for the designer.
- View switcher and filters are on the designer page only; other departments got the shared visual upgrade.

**Summary**
1. Sunrooof now has a calmer 45/45/10 palette, glass chrome and tighter shared components across every screen.
2. Designers get Cards, Board, List, Calendar and Timeline under one remembered filter bar, all computed in the browser from existing data.
3. Typecheck, build and tests pass; open points are listed above.
