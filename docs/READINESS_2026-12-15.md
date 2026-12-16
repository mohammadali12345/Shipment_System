# Readiness pass — offline, notifications, server safety (2026-12-15)

Built and tested locally only. Not published.

## Offline

What works now, tested on a production build with the network switched off:

- The app opens with no connection (reload, new tab, reopened app) for someone who signed in on that device
  before with "offline saving" switched on in Settings. Saved lists show (customers, goods received, shipments,
  loads, the driver's deliveries).
- New customers and goods received can be saved with no connection. They are sent by themselves as soon as the
  server answers again, exactly once.
- Work waiting to be sent is no longer erased when the person signs out or the session ends; it is sent when that
  same person signs in again. Each person only sends their own saved work.
- Money actions (collections, payments, expenses, hand-overs) still need a connection, on purpose. With no
  connection they now say so at once instead of staying on "Saving…".

Fixed:
- No connection showed "the staging server is waking up" and blocked the app.
- Reopening the app with no connection went to the sign-in page.
- Every save was silently held while offline, so offline saving never queued anything (stuck on "Saving…").
- Pages showed an error instead of the saved list when the app was opened with no connection.
- Saved work was erased on sign-out or when the session ended.
- Saved work was only sent on the browser's "back online" signal, not when the server woke up again.

## Notifications

- Bell: each alert group loads on its own; a failure shows "Alerts could not be loaded" instead of "nothing needs
  attention". The bell refreshes after every save and when the tab comes back into view.
- Faster: drivers' money for the bell is read in two queries in total instead of three per driver.
- "Driver held cash more than 3 days" counts from the oldest cash still held (was: from the last hand-over).
- New bell lines: failed WhatsApp messages, cash counts to approve, refunds to decide, how long the oldest
  customer payment notice has waited.
- Customer page: shows when a reported payment was received or not received (with the reason); re-checks itself.
- WhatsApp: numbers are put in international form (Lebanon 961, Turkey 90); failed sends retry by themselves
  every minute; "Try again" button on WhatsApp History; no double sends; 15 s time limit on each send; delivery
  reports from Meta must carry Meta's signature.
- Day boundaries use the Beirut calendar day, also on clock-change days.

## Server safety

- Sign-in limits cannot be dodged by faking the visitor address (once PROXY_SHARED_SECRET is set on both sides);
  extra limit per account name.
- Requests time out after 60 s; fewer database connections by default (6).
- Money entries and the audit trail cannot be changed or deleted in the database (migration
  20261215100000_ledger_audit_permanent). Corrections stay reversals. Planned clean-ups switch the guard off for one
  transaction with `SET LOCAL ship_erp.maintenance = 'on'`.
- The server stops and restarts cleanly after an unexpected programming error.
- Content-Security-Policy added in report-only mode.

## Settings the owner adds (names only)

- Render and Pages: `PROXY_SHARED_SECRET` (same value, 24+ characters).
- Render, when WhatsApp is switched on: `WABA_APP_SECRET`.
- Optional, after checking the Supabase pooler accepts it: `DB_STATEMENT_TIMEOUT_MS=30000`.

## Not code: needs the owner or hosting accounts

- The hosted system is a staging stack (name, banner, gate password, free plans).
- Render free plan sleeps after ~15 minutes: the first request then waits up to a minute.
- Supabase free plan has no automatic backups.
- No uptime monitor or error reporting service yet.
- Rotate the remaining shared passwords on real accounts.
- WhatsApp messages for "arrived", "out for delivery", "delivered" need approved Meta templates first.
