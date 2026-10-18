# Staging: guide for the owner and testers

Staging is a **test copy** of the system on the internet. It exists so you can try everything for about a week with made-up data before any real business information is placed online.

## The rules
1. **Only made-up records.** Do not enter real customers, phone numbers, merchants or payments. Use names such as "Test Customer 1".
2. **Two locks.** First the shared **gate** (a user name and password the browser asks for before anything loads). Then your **personal sign in**. They are different on purpose; never share your personal password.
3. **Change your temporary password at first sign in.** The system asks you. Choose a long password only you know.
4. **The orange strip at the top and the label "STAGING — test data only" at the bottom left must be visible on every page.** If you ever see a page without them, stop and tell us: you may not be on staging.
5. Sign out when you finish.
6. Money mistakes: use the **Reverse** buttons with a reason (Money, Cash, deliveries). Nothing is ever deleted.

## What is known and expected
- Offline mode is for short breaks only. If you work offline and your sign in expires, work waiting to be sent can be lost (open question Q-1 in `PRODUCTION_DECISIONS.md`). Reconnect before signing out.
- A customer created while offline cannot be chosen in "Receive goods" until it has been sent (Q-2).
- Approval limits are not set yet (no number was invented). Ask the owner before relying on them.
- Weights accept 0.01 and are stored exactly; shipping charges use the exact weight. The charge rule is in `BILLING_FORMULA.md`.

## How to report a problem (copy this into the shared findings log, one entry per problem)

```
Title:            one line, what went wrong
When:             date and time (and time zone)
Who:              your role (Owner, Turkey, Lebanon, Finance, Admin)
Page:             the address or the screen name
What I did:       1. ... 2. ... 3. ...
What I expected:  ...
What happened:    ... (copy the red message exactly)
Money involved?   yes/no. If yes: customer or driver, amount, currency, and the number shown on screen (for example COL-0012)
Screenshot:       attach one; blur nothing, there is no real data
How bad:          Blocks my work / Wrong money or wrong number / Confusing / Cosmetic
```

Rules for reports: one problem per entry; never paste passwords or the gate password; if the money looks wrong, **do not try to fix it by entering more transactions**, report it first.

## Daily check by the administrator (about 5 minutes)
1. The site opens through the gate and the staging strip is visible.
2. `https://<address>/ready` answers `{"ok":true}`.
3. Last night's backup file exists (`backups/staging`), and the nightly data checks reported nothing to fix (or an alert arrived).
4. New entries in the findings log; anything marked "Wrong money" is handled first.

## End of the week
Export the findings log; decide between **tear down** (delete the server, database and volumes, revoke the gate password and every tester account, delete the offsite backups) and **converting to production** (new server, new secrets, new database, real address, `APP_ENV=production`; see `STAGING_DEPLOYMENT_PLAN.md`, sections 11 and 12).
