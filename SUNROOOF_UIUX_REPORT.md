# Sunrooof UI/UX report

17 November 2026 · branch `sunrooof-design` · frontend only (`src/`). No backend, API, money maths, stage or role change. No new libraries.

## What changed

- **Colour, matched to the sign-in screen (45 / 45 / 10):** about 45% lavender-white canvas (`#E9E8F8`, the sign-in canvas), 45% white rounded surfaces, 10% powder blue with a deep-blue accent and navy ink. The sidebar is the sign-in screen's powder-blue panel with its soft rings. Light and dark; text pairs kept at AA.
- **Shared components (every screen gets these):** tokens and larger radii in `globals.css`; system font stack with Inter; segmented control; glass with a specular edge on the top bar and sheets only (solid fallback kept); `Sheet` can open from the bottom for phones; `SkeletonBoard`; the empty state is now a white card. The top bar no longer repeats the page title in large type; it shows the workspace and the date.
- **Designer page:** large title with the order count, pill search, a view menu and the pin; four summary tiles that are also filters; chip filters on one or two lines. With no orders at all, the tiles and chips are hidden and one clear empty card is shown.

## Views (menu, top right)

Cards, Kanban (stage columns with a stripe in the owner's colour), List (sortable: client, stage, designer, next due, due date, amount due), Calendar (month and week; each order on its next due date), Timeline (one row per order with its dates). All read the one workspace query; no extra API calls. The last view is remembered per person; the pin fixes a view as the default and wins over the last view.

## Filters (one bar, remembered per person)

- **Tiles:** All orders, Needs me, Overdue (next due date before today), Due in 3 days. Needs me = the open task is addressed to the designer, or with no task the stage belongs to Design.
- **What's due** (any of): Payment = stage is production or rafter payment pending. Measurement = stage is measurement to assign / in progress, or an open measurement visit. Factory = handover to factory through ready and packed. PDI = an open PDI visit, or PDI required and not approved.
- **Where it is** (one): by the owner of the current stage (Design and Design Head, Measurement, Factory); At PDI = an open PDI visit; Dispatched = final stage.
- **Next due** = earliest of the task due date, open visit dates, dispatch dates not yet dispatched, and future installation and handover dates. Red dot = before today; amber = within 3 days. Amount due = balance of the first payment gate with a balance, as sent by the server.
- Rows combine with AND; What's due with OR. On desktop the chips use short names (Payment, Measurement, Factory, PDI) so both groups fit; phones get the full names in a Filter sheet.

## Checks (real results)

- `npm run typecheck`: passed. `npm run build`: compiled, all routes built. `vitest`: 49 of 49 passed. ESLint on changed files: clean.
- Seen in the browser with the QA designer login: Cards, Kanban, List, Calendar, Timeline, the view menu, tiles, chips and the phone Filter sheet. The final palette was checked on Cards and Kanban (light, dark, phone width); List, Calendar and Timeline were checked before the palette change only. The empty workspace was not seen (the QA login has orders).

## Skipped or to confirm

- Sample data: the app has no seeder for sample orders (`db:seed` creates an empty workspace), and none was added to any database.
- Kanban on the designer page is not drag-and-drop: stages change only through actions (existing rule).
- Orders in Accounts verification or with the dispatch team (before Dispatched) have no "Where it is" chip; they show under All.
- No "done" flag exists for installation or handover dates, so past ones are not marked overdue.
- "A client reply waiting on me" has no field of its own; it is covered only when the server raises a task for the designer.
- View switcher and filters are on the designer page only; other departments got the shared visual upgrade.

**Summary**
1. The app now uses the sign-in screen's palette (lavender canvas, white cards, powder-blue sidebar) on every screen.
2. Designers get Cards, Kanban, List, Calendar and Timeline under summary tiles and one remembered filter bar, all computed in the browser from existing data.
3. Typecheck, build and tests pass; open points are listed above.
