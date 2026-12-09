# Zoho writeback: handoff (9 Dec 2026)

Everything stays local and in **dry run**. Nothing was sent to Zoho, nothing was pushed, deployed or merged.

## What changed

| Area | Change |
|---|---|
| `backend/zoho_push.py` | The outbox's send path. A run **claims** its rows (`status 'sending'`, `claim_id`) and commits before calling Zoho, then records each answer on the rows it still holds. Every answer is classified: `sent`, `retry` (back-off 15, 30, 60, 120 min, 5 tries), `unknown` (a create with a lost answer) or `failed` (Zoho refused the data, so a person looks). Adds the **immediate writeback** (`ready`, `send_now`, `kick`), the per-deal status (`deal_status`), the configurable interval (`batch_hours`) and the next-batch time (`next_slot`). |
| `backend/migrations/versions/0020_zoho_push_safety.py` | Outbox columns `claim_id`, `claimed_at`, `attempts`, `next_try_at`; statuses `sending`, `unknown`, `superseded`; table `zoho_push_runs` (one row per scheduled slot). **Needs 0019** (`0019_psm_dashboard.py`, from the PSM dashboard work in this folder, not yet committed). |
| `sales_sheet.py`, `sales_payments.py`, `sunroof.py`, `sales_history.py` | Each path that can make a deal qualify calls `zoho_push.kick(engine, deal)` after its save commits. |
| `GET /api/sales/zoho-sync/{deal}` | What became of a deal's changes. A sales manager sees only their own deals. |
| `src/components/sales/zoho-sync-card.tsx` | A "Zoho" card on the lead's Payments and accounts tab. A change shows **Zoho confirmed** only when Zoho answered success; otherwise it shows waiting, not sent (dry run), failed and retrying at a time, refused (with Zoho's message), or no answer (needs a check). It polls every 4 s only while something is on its way. |

## The immediate writeback: the three conditions

A deal's queued changes go at once, instead of at the next batch, when all three hold together (`zoho_push.qualifies`):

| Condition (brief) | Mapped to | Becomes true through |
|---|---|---|
| Order closed | A `sales_closures` row for the deal (the closure form is saved) | The closure form (`POST /api/sales/closure`) |
| Amount approved | `sales_marks.pipeline_disposition = 'Closed'` (the Sales Head approves the closure and its value; this drives achieved and incentives) | The sheet, leads table or Master data (`POST /api/sales/sheet/lead`); an Admin's history recover (import of a saved day) |
| Amount closed / finalised | The CRM order's bank / management split is set (`obv` + `bankPct`, so the bank amount for Zoho is known) | The Accounts money form (`/api/sunroof/orders/{id}/money`); Sales' split (`/api/sales/orders/{deal}/money`); background: `link_order` after Zoho creates the order, which sends that deal's next changes in the same run |

**Assumption to confirm:** "approved" = the Sales Head's Closed, and "finalised" = the split set. If you meant another field (for example Zoho's `Management_Discount_Approved1`), change `qualifies()` in one place.

Orders imported from Zoho have no CRM closure form, so they never qualify for the immediate send. Their changes go with the batch.

## Flow defects fixed

1. **A lost answer could make a duplicate order.** One transaction held the rows across the Zoho calls, so a server stop after Zoho wrote but before the commit left them `queued`, and the next batch created them again. Claims are now committed first. An unanswered create becomes `unknown` and is matched against the mirror (an Orders V2 record with that deal) before anything is sent again.
2. **Failed rows were never retried** (listed as still open in CLAUDE.md). Passing failures now retry with back-off. Refusals wait for a person.
3. **An old value could land after a new one.** A retried update now drops every field that a newer change to the same record carries; with nothing left it becomes `superseded`.
4. **A corrected closure form during the create made a second order.** A create now waits while another create for the same thing is in flight or done. `link_order` turns a waiting create into an update of the record Zoho made.
5. **Two clocks could run the same batch** (the clock starts in every `create_app`). Taking a slot is now an insert into `zoho_push_runs`, so only one run gets it.
6. **An immediate send would have moved the batch clock.** The last batch used to be read from the outbox's `batch_at`, and the empty-batch marker rows polluted the outbox. Slots now live in their own table.
7. **A redundant writeback.** Sales' money form queued the bank amount on every save, even when the bank part did not change (e.g. free accessories %). It now queues only on a change, as the Accounts form already did.
8. **A CRM-made deal's order stayed unsent.** `link_deal` rewrote Zoho's new deal id only on `queued` rows, so a claimed (`sending`) order kept naming the old `crm-` id and went back to the queue. Fixed.
9. **Echo.** Checked: a Zoho pull only writes the mirror and never queues anything, so imported values are never sent back. Pinned by a test.

## Sync interval

Every **3 hours** (IST 0, 3, 6 … 21), from `zoho_push_map.json → batch.hours`. Override with `ZOHO_PUSH_EVERY_HOURS=n` in `.env.local` (1–24). The immediate send is on by default (`ZOHO_PUSH_IMMEDIATE=0` turns it off) and, like everything else, only dry-runs until `ZOHO_PUSH=live`.

## Checks run (observed)

- `pytest backend/tests`: **285 passed, 25 skipped** (the skips need services not running here).
- New `backend/tests/test_zoho_writeback.py` (14 tests, local database plus a stand-in for Zoho):
  - an incomplete order does not send;
  - each condition alone is not enough;
  - the final qualifying change sends at once;
  - a scheduled run overlapping the immediate send sends once;
  - two simultaneous runs send each row once;
  - a partial failure retries only the failed row after back-off;
  - a refusal waits;
  - after a restart mid-send, an update is retried and a create is reconciled from the mirror, never re-sent;
  - a newer edit during an older write wins;
  - an old failed write covered by a newer one is superseded;
  - a corrected closure form during the create becomes an update;
  - a slot runs once across two clocks;
  - imports never echo;
  - the interval is configurable.
- **Mutation check:** breaking the claim filter failed 2 of the new tests, and removing the superseded rule failed 2 more. Restored: all pass.
- `vitest`: 3,884 passed. `eslint src`: clean. `tsc`: clean. `next build`: succeeds.
- **Browser** (4303, production build): the Zoho card on a lead's Payments and accounts tab at desktop and at 375 px.

## Not verified (needs a Zoho sandbox)

- Zoho's real answers to a batch PUT/POST: the per-record `status` and `code` values. Retryable codes are taken from Zoho's documented ones (`INTERNAL_ERROR`, `RATE_LIMIT_EXCEEDED`, `TOO_MANY_REQUESTS`, `LIMIT_EXCEEDED`, `INVALID_TOKEN`).
- Whether Zoho's Order Status blueprint accepts a direct update (noted in `zoho_push_map.json`).
- Reconciling a lost Deals create, a Note or a file upload: these stay `unknown` for a person, because the mirror cannot match them safely.
- A run that is still sending after 15 minutes is treated as dead. A batch that slow would then show its creates as `unknown` (never duplicated).

## Not done

- The brief mentions a **supplied frontend reference**, but none came with the message. The status card follows the existing sales pages' look. Send the reference and the card (or a fuller sync page) will be matched to it.
- `/debug`, `/doctor` and `/workflows` are not installed as skills here. Their checks were done by hand (test runs, mutation check, server logs). `/gstack-ship` was not run, because it pushes and opens a PR. Its local part (full tests and build) ran instead.

## Run it locally

```bash
.venv/bin/python scripts/local_pg.py        # database (if not running)
.venv/bin/python scripts/run_backend.py     # 4301
npx next build && npx next start -p 4303 -H 127.0.0.1
.venv/bin/python -m backend.zoho_push status   # queue, mode, batch hours
.venv/bin/python -m pytest -q backend/tests/test_zoho_writeback.py
```

## Waiting for your "go live"

1. Confirm the condition mapping above and the stage map in `zoho_push_map.json`.
2. Point the backend at a Zoho **sandbox** and run one batch with `ZOHO_PUSH=live`, to see real answers.
3. Then production: `ZOHO_PUSH=live` in `.env.local`, restart the backend. Writes stay off until then.
