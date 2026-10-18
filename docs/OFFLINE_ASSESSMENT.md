# Offline support: assessment and recommendation

Written 15/10/2026. **Nothing described under "Proposed" has been built. It needs the owner's approval.**

## 1. Two different problems

| | A. Works without internet | B. Works when the server cannot be reached |
|---|---|---|
| What it means | The app, its server and its database all run on a computer or office network. Staff on that network keep working when the internet is down. | A person keeps working on their own device even when the server is unreachable, and the work is sent later. |
| Who it helps | Anyone on the same office network as the server. | Anyone cut off from the server: a phone out of coverage, one office losing its link to the other. |
| Main difficulty | Where the server lives, power, backups. | Two people changing the same thing, rules that need the server's current data, money. |

**Important fact for this business:** Turkey and Lebanon are two offices that share one set of records (customers, shipments, money). Whatever you choose, **they must reach the same server to see each other's work**. Running the server in one office makes that office independent of the internet, but the other office still needs a link to it.

## 2. What exists today (found by reading the code)

| Part | State today |
|---|---|
| Screens and scripts | A service worker saves the app's files, so the app opens without internet. It never saves server answers (it is set to "network only" for every `/api` call, including money). |
| Reading old information | Lists the person already opened (customers, merchants, employees, drivers, receivings, shipments, loads, deliveries, settings lists) are saved in the browser and shown again when the server is unreachable, with a "cached data, balances may be stale" warning. Money, accounts, reports, expenses, collections, dashboard and settings are **never** saved. Customer detail pages are not restored. |
| Saving work offline | Only **two** actions can be queued: **create a customer** and **receive goods**. They wait in the browser's database (IndexedDB), in order (customer before its receiving), and are sent when the server is back. Each carries a unique id so a retry cannot create a duplicate. A "Sync Center" shows pending, failed and conflicting items. |
| Everything else | Needs the server. Money actions (payments, collections, hand overs, advances, expenses, transfers, counts), shipments, loads, arrival, deliveries, edits, archive and delete all say "requires a connection" when offline. |
| Indicators | A pill shows Online / Cannot reach server / Syncing / Pending sync. |
| Server protection | Many tables already have a unique `clientMutationId`, so the server ignores a repeated request instead of creating a second record: customers, receivings, shipments, loads, deliveries, collections, ledger entries, expenses, settlements, transfers, hand overs. Receivings, shipments, loads and deliveries also have a `version` number. |
| Security | Cached lists live unencrypted in the browser's local storage on that device. The sign-in cookie lasts 8 hours. Permissions are checked by the server on every request, so a queued action is checked again when it is sent. |

## 3. Honest limits of any offline design

1. **Caching pages is not offline work.** Opening a screen is easy. Saving a shipment that depends on the customer's current status, credit limit, rate and load is not.
2. **The server decides rules.** A customer on hold, a credit limit, a load that already arrived, "pay before release": when an offline action reaches the server those rules may now say no. The person who typed it is no longer there. This is why shipment and load work should not be queued blindly.
3. **Numbers are assigned by the server** (C-001, SHP-00012, receipt numbers). Offline, a record only has a temporary name; anything printed offline would show the wrong number.
4. **Money must never be queued** (see below).
5. **Two people editing the same record** need a clear rule (last write wins is unsafe for money and loads).
6. **A device can be lost.** Offline data stored on it needs protection.
7. **Permissions can change while a device is offline.** A person disabled by the Admin keeps an offline copy until it expires.

## 4. Options

### Option 1: run everything on a local server (solves A)
Put the back end, PostgreSQL and the built app on one office computer. Staff open `http://<server>:3001` on the office network.
- **Works with internet down:** yes, for everyone on that network.
- **Code change:** very small (serve the built app from the same server, a configuration for the address). No change to business rules.
- **You must add:** a dedicated computer that stays on, a UPS, daily automatic backups to a second disk and off-site, HTTPS or a trusted LAN, a restore test.
- **Limits:** the other office needs a link to this server (VPN or secure tunnel). If the server computer fails, everyone stops until it is restored.
- **Cost:** about 1 to 2 days to set up and test, plus the hardware.

### Option 2: hosted server with a safer limited offline mode (recommended with Option 1's backup discipline)
Keep **one central server** (office computer or a rented server). Strengthen what already exists instead of adding a new engine:
1. Keep the **read cache**, make the stale warning clearer, show the time of last refresh, and encrypt or limit what is stored for shared devices (sign out clears it; this exists).
2. Keep the **queue for the two actions that are safe**: create customer and receive goods in Turkey. They create records that do not change any money and have no hard rules.
3. Add a **"Draft" status in plain English**: queued records show as "Waiting to send", cannot be printed with a final number, and are listed in the Sync Center with a clear fix for each failure.
4. Add a **conflict screen** for the two queued actions (for example a customer with the same phone already exists): the person chooses "Use the existing one" or "Create anyway", never silently.
5. Everything else stays online-only with a clear message ("You are offline. This needs the server because it changes money / shipments").
- **Cost:** about 3 to 5 days.
- **Risk:** low. Nothing changes how money or shipments are posted.

### Option 3: queue more actions (shipments, load assignment, arrival, deliveries)
Technically possible because the server already ignores duplicates and has version numbers, but each action needs: a local copy of the rules, ordering between actions (shipment before load before arrival), what to do when the server refuses, and a conflict screen per action.
- **Cost:** 3 to 6 weeks and a lot of testing.
- **Risk:** medium to high. A shipment queued offline can be refused hours later; an arrival can charge customers on stale data.
- **Recommendation:** **do not build now.** Revisit only after Options 1 and 2 are in daily use and you can name which action actually blocks your staff during outages.

### Option 4: money offline (payments, collections, hand overs, advances, transfers, expenses)
**Not recommended and not proposed.** Money affects balances other people rely on (cash in a box, what a customer owes, what a driver holds). Entering it offline invites duplicates, wrong balances and disputes. The current rule stays: **money actions need the server**. For a driver without signal the safe practice is to write the amount on paper and enter it when back in coverage; the driver screen already holds cash separately until a hand over.

### Option 5: each office has its own server and they synchronise
Full two-way database replication with conflict resolution. **Not recommended**: very high complexity and risk for a business whose main rule is "money records must be exactly right".

## 5. Recommendation

1. **Decide where the server lives.** This is the real answer to "what if the internet drops". My recommendation: **one central server that is always on** (an office computer in the main office, or a small rented server), with a VPN so the other office and phones reach it.
2. **Do Option 1 and Option 2 together:** local/central server hardening and backups, plus the limited safe offline mode (read cache, receive goods, create customer, clear indicators and conflict handling).
3. **Keep money, shipments, loads, arrival and deliveries online-only.** They still show a calm offline message and never lose typed data (forms already keep a draft).
4. **Do not build Option 3/4/5** unless a real outage shows a need.

## 6. What I need from you
- **Where will the live system run?** (one office computer, both offices, or a rented server). This decides Option 1's work.
- **What do your staff do when the connection drops today?** (which screen, how often, how long). I will use that to decide whether anything beyond Option 2 is worth building.
- **Approval** to build Option 2 (about 3 to 5 days), and the hardware/backup plan for Option 1.

Until you approve, no synchronisation code will be changed.
