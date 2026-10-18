# Manual test of the whole shipping business (Turkey to Lebanon)

Prepared 15/10/2026, updated 17/10/2026 for goods funding and commission, invoices, expense categories and the new load stages. You enter every record by hand; nothing is inserted or imported for you.
The guide follows the real screens, field names and permissions of the application as it is today (the commit "Phase D: customer invoices" and later).

## Files (read in this order)

| File | What it is |
|---|---|
| `00-backup-and-cleanup-plan.md` | the verified backup, what is in the database, what was cleared on 15/10/2026 and what was kept (DONE box at the top). |
| `01-test-data.md` | all records to type: 3 merchants, 3 customers, 3 employees, 3 drivers, 3 receivings, 4 shipments, 3 loads, deliveries, payments, hand overs, advances, expenses |
| `02-step-by-step.md` | the exact order, with role, page, what to type, what should happen, and what means a bug |
| `03-financial-verification.md` | expected balance after each step for customers, merchants, cashboxes, drivers, employees, income, expenses, profit |
| `04-checklist.md` | Pass / Fail sheet (84 steps and the money checkpoints) |
| `05-findings-and-questions.md` | rules the app follows today, 20 things missing or odd (F-01..F-20), 14 questions for you (Q-01..Q-14) |

## Where to test
In the **real application** at `http://127.0.0.1:5173`. Its business data was cleared on 15/10/2026 (you approved; see the DONE box in `00`). You have since entered your own test records there; they were never touched by me. The expected numbers in `02` and `03` match only if you enter exactly the data in `01` on an empty system. With your own records, use the same logic and compare against the rules in `05`, or ask me for the expected figures for your data.

## Where to start
1. **Cashboxes are named** (done 15/10/2026, owner approved): Turkey Cash USD, Lebanon Cash USD, Lebanon Safe USD, Turkey Cash TRY, Lebanon Cash LBP. All five are at 0.00 with no entries.
2. Open `02-step-by-step.md` and begin at **A1** (sign in with each role). Then A2, A3 and so on in order.
3. Mark each step in `04-checklist.md`. Compare money with `03-financial-verification.md` after each Part.
4. Answer the questions in `05` when you can; they do not block the first steps.

## Logins
The accounts you already use: Owner, Admin, Finance, Turkey, Lebanon, Driver. Use a private window for each so you can switch quickly. Passwords are never written in these files.

## What the 84 steps cover
- Setup and permissions: logins, settings, merchants, customers (rules, credit limit, rates), employees, drivers.
- Goods in Turkey: three receivings; goods paid by the customer directly versus by the company; the three old goods-payment fields prove they post nothing.
- Shipments: default rate, customer rate, credit-limit stop and manager approval, a shipment made without receiving.
- Loads: Air and Sea, method mismatch, status path, locks after arrival, Turkey expenses in USD and TRY (kept apart).
- Money in Lebanon: advance payment, arrival and charges, pay-before-release customer (stop, partial payment, approval, finish), pay-later customer (partial payment, failed delivery, reassignment), driver on the phone.
- Driver cash: full, part and second hand over, missing money with a reason, earnings kept back by the owner only, pay earnings, driver advance and pay-back.
- Company money: goods payments from customers (not income), merchant payments, cash transfers between USD cashboxes, employee advances, Lebanon and Finance expenses, Check Balances.
- Load stages: Arrived → Unloading → Ready for Delivery, and no driver before Ready (E2a, E2b).
- Goods funding: we pay all or part of the goods, the customer pays the rest directly, 1% commission on the funded part only, commission shown as income on its own line (B5, H3).
- Expense categories managed in Settings (A9).
- Invoices: choose shipments, check, save, download branded PDF, print plain copy, recorded versus estimated payments, saved copy never changes (Part K).
- Final checks: Money Overview, Home, Reports, statements, and a list of 19 permission and edge-case tests.

## Status tracker (keep this table up to date between sessions)

| Date | Session | Done up to | Notes |
|---|---|---|---|
| 15/10/2026 | 1 | Guide written. Backup verified. Real database business data cleared (approved). | Cashboxes named. Waiting for the owner to start at A1. |
| 17/10/2026 | 2 | Guide updated to match the current application (commission, funding, invoices, load stages, expense categories). | Owner has entered own records; expected numbers match only for the data in 01. |
| | | | |
