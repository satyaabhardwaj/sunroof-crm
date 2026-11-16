# Sunrooof frontend

Next.js 15 App Router and TypeScript at the repository root (`src/`). The FastAPI backend keeps all business rules and permissions.

## Structure (16 November 2026 upgrade)

- Routes: `/design`, `/design-head`, `/measurement`, `/accounts`, `/factory` (each login is sent to its own; admins and readers can open all), `/tasks`, `/settings`, `/ui-kit` (component showcase), plus the proxied sign-in pages and `/client/*`.
- `src/app/(dashboard)/layout.tsx` checks the session on the server and renders `AppShell` (sidebar, top bar, bell, account menu, phone tab bar).
- `src/components/ui` design system; `layout` shell; `kanban` drag-and-drop board; `orders` shared order sheet (Design and Design Head); `design`, `design-head`, `measurement`, `accounts`, `factory`, `tasks` feature folders.
- `src/hooks`: one TanStack Query workspace query per department and one hook file per domain (`use-staff`, `use-visits`, `use-drawings`, `use-payments`, `use-factory`, `use-order-details`, `use-tasks`, `use-notifications`, `use-uploads`, `use-orders`); `use-ui-store` (Zustand).
- `src/lib`: `api-client.ts` (only HTTP client), `backend-proxy.ts`, `schemas/sunroof.ts` (Zod), `money.ts`, `dates.ts`, `stages.ts`. `src/types/sunroof.ts` matches the backend.
- Rules for new screens: [SUNROOOF-DESIGN-SYSTEM](SUNROOOF-DESIGN-SYSTEM.md). Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` (never while `npm run dev` runs in the same folder).

The earlier single-component workflow screens (`src/components/deals/workflow`) and the generic CRM pages (contacts, companies, deals, activities, reports, settings sub-pages) were removed in the cleanup; their history is in git.

## Sign-in: the CRM's own login (14 November 2026)

Clerk was removed. Sign-in is the existing CRM login: email + password, authenticator codes, password reset, and the 20-minute idle sign-out.

- The browser only talks to the Next.js origin. `src/app/api/[...path]/route.ts` forwards `/api/*` to FastAPI with the `crm_session` cookie (`src/lib/backend-proxy.ts`).
- `/login`, `/security`, `/forgot-password`, `/reset-password` and `/auth-assets/*` are FastAPI's own pages, served through the same proxy.
- Writes are accepted only when the request's `Origin` matches the Next.js host; the proxy then sends them on with the backend's origin, which is what FastAPI checks.
- `src/app/(dashboard)/layout.tsx` asks FastAPI who is signed in. Signed out → `/login`; authenticator setup required → `/security`; backend not running → a notice.
- `useIdleSession` (same rules as the old `session.js`): only real input renews the session, at most every 30 s; polling never does; tabs share activity.
- A 401 from any API call goes to `/login?expired=1`.

## Run locally

1. `npm ci`
2. Start the backend (`Start CRM.cmd` on Windows → 4301; on this Mac the QA backend `.local/sunroof-qa/serve.py` → 4302).
3. `CRM_BACKEND_URL=http://127.0.0.1:4301 npm run dev` (use 4302 for the QA backend), then open http://127.0.0.1:4303/.
4. `npm run typecheck` and `npm run build`.

Open the site on `127.0.0.1` or `localhost` consistently; the session cookie belongs to the host name you signed in on.

## Verification — 14 November 2026

- Typecheck and `npm run build` pass.
- Against the QA backend on 4302: signed out `/design` redirects to `/login`; the login page and its assets load through the proxy; a wrong password returns the backend's message; a signed-in session loads the Design workspace (8 orders) with no console errors; "Start design" saved through the proxy; writes from another origin or without an origin get 403.
- Not yet checked: signing in by typing a password in the browser, authenticator (MFA) sign-in, and password reset through the proxy.

## Hosting

Run FastAPI as its own service and set `CRM_BACKEND_URL` on the Next.js server; the browser never needs the backend address. No cloud deployment is authorized without the owner's explicit approval.
