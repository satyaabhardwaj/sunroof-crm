# Sunrooof design system and data layer

Phase 3, 16 November 2026. Every new screen (Phase 4) uses only what is here. See the components live at **`/ui-kit`** (signed in), with Light/Dark buttons.

## Tokens (`src/app/globals.css`, `tailwind.config.ts`)

Colours are CSS variables holding RGB channels, so Tailwind opacity works (`bg-primary/10`). Use the semantic names, never hex.

| Token (Tailwind) | Light | Dark | Use |
|---|---|---|---|
| `background` | #F6F5FA | #121019 | page |
| `surface`, `surface-2` | #FFFFFF, #EFEEF6 | #1B1824, #252130 | cards, inputs; table headers, hover |
| `foreground`, `muted-foreground` | #1E1B2E, #5A5670 | #F2F0FA, #ABA6C0 | text, secondary text |
| `border`, `input` | #DCDAE8, #8C88A3 | #34304A, #7D7899 | dividers; control borders (3:1) |
| `primary` / `primary-foreground` | #514380 / #FFFFFF | #B9ADF2 / #1B1530 | main action, focus ring |
| `accent` / `accent-foreground` | #E9E8F8 / #3D3266 | #2C2744 / #DCD6FF | selected, secondary buttons |
| `success`, `warning`, `danger`, `info` (+ `-soft`) | #1E7A4C, #8A5A00, #B42318, #1F5FA8 | #62CF96, #F0B44C, #FF8F85, #8DB9F0 | status text; soft = its background |
| `peach` / `peach-foreground`, `sky` / `sky-foreground` | #F5B69E / #6E2E12, #8DB9F0 / #163E6E | same fills / #4A1D0A, #0F2A4D | brand fills (Design Head, Measurement) |

**Contrast (measured):** every text pair is at least 4.5:1 in both modes; control borders and the focus ring at least 3:1. Lowest: light `success` on `success-soft` 4.64, light `input` border 3.41. Full list in the commit that added this file (`tokens.py` output): foreground on background 15.5 / 16.7, muted on surface 7.0 / 7.4, primary button 8.5 / 8.6, danger button 6.6 / 8.6.

**Theme:** light by default. `<html data-theme="dark">` forces dark; `data-theme="system"` follows the device. `ThemeSync` (`src/components/layout/theme.tsx`) applies the user's choice; mount it in the Phase 4 layout once the legacy screens (light-only) are gone.

**Type** (system font stack, no bundled fonts): `text-caption` 12/16 · `text-footnote` 13/18 · `text-callout` 14/20 · `text-body` 15/22 · `text-headline` 17/24 semibold · `text-title` 20/26 · `text-title-lg` 24/30 · `text-display` 30/36. Money and counts: add `tabular`.

**Space** 4/8 pt grid (Tailwind's default scale). **Radius** `rounded-sm` 8, `rounded` 12, `rounded-lg` 16, `rounded-xl` 22. **Elevation** `shadow-1` (cards), `shadow-2` (raised), `shadow-3` (sheets, menus, toasts). **Z-index** `z-sticky` 20, `z-nav` 30, `z-overlay` 40, `z-modal` 50, `z-popover` 60, `z-toast` 70. **Motion** 120 / 180 / 240 ms, `ease-out`; animations `fade-in`, `rise-in`, `sheet-in`, `sheet-up`, `shimmer`. All motion stops under `prefers-reduced-motion`.

**Touch:** controls are 40 px with a mouse and **44 px on touch** (`[@media(pointer:coarse)]`), `size-tap`, `min-h-tap`. Checked: no control under 44 px at 375 px wide.

## Glass material

`.material-glass` is for **floating chrome only**: top bar, sidebar, sheet header, popovers, menus, the phone tab bar. Never behind tables, forms or money.

- surface at 72% (light) / 70% (dark), `saturate(180%) blur(20px)`, hairline inner highlight;
- solid `surface` when blur is unsupported, under `prefers-reduced-transparency`, and a plain border under `forced-colors`.

## Components (`src/components/ui`)

| Component | Notes |
|---|---|
| `Button` | `default`, `secondary`, `outline`, `ghost`, `destructive`, `link`; sizes `sm`, `md`, `lg`, `icon`; `loading` shows a spinner and keeps the width |
| `Input`, `Textarea`, `Select` (native, best on phones), `Checkbox`, `Label` | `aria-invalid` turns the border red |
| `Field` | label + control + hint + error; wires `id`, `aria-describedby`, `aria-invalid`; error has `role="alert"` |
| `MoneyInput` | type rupees ("1,50,000"); value is **integer paise**; Indian grouping on blur |
| `Card` (+ Header, Title, Description, Content, Footer), `Badge` (8 tones), `StagePill` | stage coloured by owner: Design Head peach, Designer primary, Measurement sky, Accounts warning, Factory info, Dispatch success |
| `Dialog` | centred on desktop, bottom sheet on phones; focus trapped, Escape closes |
| `Sheet` | order details from the right (full screen on phones), glass header |
| `DropdownMenu`, `Popover`, `Tooltip`, `Tabs` | Radix; keyboard complete. Tooltips are never the only place information lives |
| `Table` parts, `DataTable` | `DataTable` = TanStack Table (sorting, `aria-sort`) + react-virtual (only visible rows render); rows open on click or Enter |
| `Skeleton`, `SkeletonList`, `EmptyState`, `ErrorState` (Try again), `Notice` | every screen: skeleton while loading, empty state with the reason, error with retry |
| `Toaster` / `toast` | success and error feedback (sonner) |

`cn()` (`src/lib/utils.ts`) knows the custom type scale, so `cn("text-primary-foreground", "text-callout")` keeps both.

## Data layer (`src/hooks`, `src/lib`, `src/types`)

- **Types:** `src/types/sunroof.ts` matches `backend/sunroof.py` `project()` (every field, including `partCodes`, `cashFlow.rafter`, the six key dates, issue status, `rev`). `src/types/deal.ts` re-exports it for the legacy screens.
- **Schemas:** `src/lib/schemas/sunroof.ts`, one Zod schema per Pydantic input model, with the same limits and the same "reason required when rejecting" rules. `uploadType()` picks the content type from the file name (fixes `.dwg`).
- **Money:** `src/lib/money.ts`: `rupeesToPaise` (string parsing, no float maths), `formatMoney` (₹1,50,000), `formatLakh`.
- **Stages:** `src/lib/stages.ts`: the 20 stages, owners, labels and tones.
- **API:** `src/lib/api-client.ts`: one shared axios client; `ApiError` carries the status and the backend's own message (403s no longer hide the reason); 401 → `/login?expired=1`; `uploadFile` has no timeout and reports progress.
- **Queries:** `useWorkspace(dept)` is the one query per department (`["workspace", dept]`), refreshed every 10 s while visible and on focus, **paused while a form has unsaved input** (`useEditing(isDirty)`).
- **Writes:** `useSunroofMutation` adds the cached revision, puts the returned workspace into the cache, shows a toast, and on **409 refetches while the form keeps its values**. Optimistic updates only for the bell (seen, hide).
- **Domain hooks (one file each):** `use-staff` (team, skills, targets, allocation, assignment, skill-matrix CSV, members, Zoho sync), `use-order-details` (contact, profile, money, areas, dates), `use-visits` (calendar, book, auto-book, visit actions, review), `use-drawings` (start, submit, head review, send to client, client decision, handover), `use-payments` (submit, review), `use-factory` (factory steps incl. resolve, dispatch), `use-tasks`, `use-notifications`, `use-uploads` (with progress), `use-orders` (search and person filter, `useOrder`).
- **Client state:** `useUi` (Zustand): open order sheet, search, person filter, phone nav, edit counter, view per department, theme, sidebar (remembered in the browser).

## Rules for Phase 4

1. Forms: React Hook Form + `zodResolver(schema)` + `Field`; call `useEditing(formState.isDirty)`.
2. Money: `MoneyInput` only; show with `formatMoney`.
3. Every list/page: `SkeletonList` → `ErrorState` with `refetch` → `EmptyState` → content.
4. Order details open in a `Sheet`; confirmations in a `Dialog`.
5. No hex colours, no new global CSS, no `any`.
6. The legacy CSS (`src/components/deals/workflow/styles`) is scoped to `#workflow-root` where it styled plain elements; delete it with the legacy screens.
