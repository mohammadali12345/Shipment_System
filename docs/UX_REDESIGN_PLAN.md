# UX redesign plan

Written 15/10/2026. Safe for the live system: UI and read-only data only. No change to ledger rules, permissions or stored records.

## What is wrong today (found by reading the app)

| # | Problem | Evidence |
|---|---|---|
| 1 | No place answers "how are we doing with money?" | Money has 5 tabs (Accounts & Ledger, Who Owes What, Cashboxes, Hand Over Money, Counts). The answers to the owner's questions are spread across them and the dashboard. |
| 2 | Accounting words on screen | About 200 uses of Settle, Ledger, Outstanding, Collection, Cashbox, Account, Charge, Transfer. |
| 3 | Search does not work | The header search button is disabled: "Search not available in this version". |
| 4 | The bell shows nothing useful | Notifications are not tied to real work. |
| 5 | The shipment journey shows status but not what to do next | `ShipmentJourneyTimeline` only draws steps. |
| 6 | Driver screen is the office page made narrower | Small buttons, no call or map shortcut, no done list. |
| 7 | Dashboards list numbers, show no trends | No charts. |
| 8 | Numbers appear instantly, success is a plain toast | No feedback that a payment really went through. |

## Decisions

1. **No animation library.** The app already has motion tokens, page, drawer, modal, toast and skeleton animations and honours reduced motion. I add only what is missing (animated counters, success feedback, journey transitions) with CSS and small hooks. Adding Framer Motion would add weight for no new capability.
2. **No new colour palette.** The navy, sky and status colours are already consistent. I tighten spacing, hierarchy and wording instead. A new palette would make every screen look different on the first day for no business gain.
3. **Money: one entry, answers first, actions in context.**
   * `Money` opens **Money Overview**: Money Customers Owe, Money We Owe Merchants, Cash With Drivers, Cash Available, Money We Owe Drivers, Advances Not Paid Back, This Month (money in, costs, profit). Each tile opens the page where the work is done.
   * Tabs, in this order: Overview | Customers & Merchants | Drivers' Cash | Cash | Payment History | Check Balances.
   * Actions sit where people are: "Customer Pays Us" on the customer, "Pay Merchant" on the merchant, "Hand Over" on the driver, plus one global **Quick actions** menu.
   * **Not removed:** the ledger (renamed Payment History, nothing deleted), counts, cashboxes, hand overs, audit trail, permissions. Customer money, merchant money and company income stay separate in every screen.
4. **Words.** Short, plain. See the glossary in `src/lib/terms.ts` (one place, reused).
5. **Global search and quick actions** (Ctrl+K or the header button): find customers, shipments and drivers; start common jobs by permission.
6. **Notifications = real alerts**, computed from live data (drivers holding cash, deliveries without a driver, loads to process, customers over their limit). Nothing invented.
7. **Journey with a next step.** Shipment page gets a "What happens next" card with the right button and links to the receiving, load, delivery and payment.
8. **Driver app feel.** Big targets, call and map buttons, To do / Done, money strip pinned.
9. **Charts** only where they answer a question (7-day money in vs costs, shipments by stage). SVG, no library.

## Phases (each committed and browser-tested)

A. Money Overview, tab bar, plain words on money screens
B. Global search, quick actions, real notifications
C. Shipment journey with next step and linked records
D. Role dashboards: alerts, trends, role quick actions
E. Driver mobile experience
F. Motion: counters, success feedback, journey and tab transitions
G. Full browser, role and width verification, wording sweep
