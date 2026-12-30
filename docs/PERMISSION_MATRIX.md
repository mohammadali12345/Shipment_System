# Permission matrix

Generated from the real route table and role defaults (`server/src/scripts/generate-permission-matrix.ts`). Do not edit by hand; regenerate after any permission change.

Principles: Admin is the highest authority and controls users, roles, permissions, security settings and the audit log. Owner holds an explicit list below Admin, cannot grant itself rights and cannot escalate through the API. A permission added later is **not** inherited by Owner. Admin can grant an individual person extra permissions, except the reserved ones.

Reserved for Admin (cannot be granted): `users:manage`, `security:manage`. Admin-default only (grantable): `audit:read`, `finance:reverse`, `finance:approve`, `cash:write`, `invoices:void`.

## Default rights by role

| Permission | Admin | Owner | Finance | Turkey | Lebanon | Driver |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `customers:read` | yes | yes | yes | yes | yes |  |
| `customers:write` | yes | yes |  | yes |  |  |
| `customers:override` | yes | yes |  |  |  |  |
| `customers:export` | yes | yes | yes |  |  |  |
| `handovers:read` | yes | yes | yes |  | yes |  |
| `handovers:write` | yes | yes | yes |  | yes |  |
| `handovers:net` | yes | yes |  |  |  |  |
| `receiving:read` | yes | yes |  | yes |  |  |
| `receiving:write` | yes | yes |  | yes |  |  |
| `shipments:read` | yes | yes |  | yes | yes |  |
| `shipments:write` | yes | yes |  | yes |  |  |
| `loads:read` | yes | yes |  | yes | yes |  |
| `loads:write` | yes | yes |  | yes |  |  |
| `arrival:read` | yes | yes |  |  | yes |  |
| `arrival:write` | yes | yes |  |  | yes |  |
| `drivers:read` | yes | yes |  |  | yes |  |
| `drivers:write` | yes | yes |  |  | yes |  |
| `deliveries:read` | yes | yes |  |  | yes | yes |
| `deliveries:write` | yes | yes |  |  | yes | yes |
| `deliveries:assign` | yes | yes |  |  | yes |  |
| `collections:read` | yes | yes | yes |  | yes | yes |
| `collections:write` | yes | yes |  |  | yes | yes |
| `accounts:read` | yes | yes | yes |  |  |  |
| `accounts:write` | yes | yes | yes |  |  |  |
| `finance:read` | yes | yes | yes |  |  |  |
| `finance:write` | yes | yes | yes |  |  |  |
| `finance:sensitive` | yes | yes | yes |  |  |  |
| `finance:reverse` | yes |  |  |  |  |  |
| `finance:approve` | yes |  |  |  |  |  |
| `cash:write` | yes |  |  |  |  |  |
| `cash:count` | yes | yes | yes |  |  |  |
| `expenses:read` | yes | yes | yes | yes | yes |  |
| `expenses:write` | yes | yes | yes | yes | yes |  |
| `settlements:read` | yes | yes | yes |  |  |  |
| `settlements:write` | yes | yes | yes |  |  |  |
| `reports:read` | yes | yes | yes |  |  |  |
| `reports:profit` | yes | yes | yes |  |  |  |
| `settings:read` | yes | yes |  |  |  |  |
| `settings:write` | yes | yes |  |  |  |  |
| `merchants:read` | yes | yes | yes | yes |  |  |
| `merchants:write` | yes | yes |  | yes |  |  |
| `users:manage` | yes |  |  |  |  |  |
| `security:manage` | yes |  |  |  |  |  |
| `audit:read` | yes |  |  |  |  |  |
| `records:archive` | yes | yes |  |  |  |  |
| `records:delete` | yes | yes |  |  |  |  |
| `invoices:read` | yes | yes | yes |  |  |  |
| `invoices:write` | yes | yes |  |  |  |  |
| `invoices:void` | yes |  |  |  |  |  |
| `imports:read` | yes | yes | yes | yes |  |  |
| `imports:write` | yes | yes |  | yes |  |  |
| `imports:commit` | yes | yes | yes | yes |  |  |
| `imports:financial` | yes | yes | yes |  |  |  |
| `exports:read` | yes | yes | yes | yes | yes |  |
| `system-flow:read` | yes | yes | yes | yes | yes |  |

## API routes (185)

Auth = needs a signed-in user. Open = no sign-in needed.

| Method | Route | Access | Required permission |
|---|---|---|---|
| GET | `/api/accounts/:id/ledger` | Auth | `accounts:read` |
| GET | `/api/accounts/:id` | Auth | `accounts:read` |
| GET | `/api/accounts` | Auth | `accounts:read` |
| POST | `/api/advances` | Auth | `finance:write` |
| GET | `/api/airports-ports` | Auth | `loads:read` |
| GET | `/api/areas` | Auth | `customers:read` |
| GET | `/api/audit/filters` | Auth | `audit:read` |
| GET | `/api/audit` | Auth | `audit:read` |
| POST | `/api/auth/change-password` | Auth | any signed-in user |
| POST | `/api/auth/login` | Open |  |
| POST | `/api/auth/logout` | Auth | any signed-in user |
| GET | `/api/auth/me` | Auth | any signed-in user |
| POST | `/api/cash/counts/:id/decision` | Auth | `finance:approve` |
| GET | `/api/cash/counts` | Auth | `finance:read` |
| POST | `/api/cash/counts` | Auth | `cash:count` |
| GET | `/api/cash/movements` | Auth | `finance:read` |
| POST | `/api/cash/movements` | Auth | `cash:write` |
| GET | `/api/cash/summary` | Auth | `finance:read` |
| GET | `/api/cashboxes` | Auth | any signed-in user |
| POST | `/api/charges` | Auth | `finance:write` |
| GET | `/api/collections` | Auth | `collections:read` |
| POST | `/api/collections` | Auth | `collections:write` |
| GET | `/api/currencies` | Auth | any signed-in user |
| GET | `/api/customers/:id/delete-eligibility` | Auth | `customers:write`, `records:delete` |
| DELETE | `/api/customers/:id` | Auth | `customers:write`, `records:delete` |
| GET | `/api/customers/:id` | Auth | `customers:read` |
| PATCH | `/api/customers/:id` | Auth | `customers:write` |
| GET | `/api/customers/code-check` | Auth | `customers:write` |
| GET | `/api/customers/code-preview` | Auth | `customers:read` |
| GET | `/api/customers/duplicate-check` | Auth | `customers:read` |
| GET | `/api/customers` | Auth | `customers:read` |
| POST | `/api/customers` | Auth | `customers:write` |
| GET | `/api/dashboard/alerts` | Auth | any signed-in user |
| GET | `/api/dashboard/analytics` | Auth | any signed-in user |
| GET | `/api/dashboard/today` | Auth | any signed-in user |
| GET | `/api/dashboard` | Auth | any signed-in user |
| GET | `/api/debts` | Auth | `accounts:read` |
| POST | `/api/deliveries/:id/assign-driver` | Auth | `deliveries:assign` |
| PATCH | `/api/deliveries/:id/driver-earning` | Auth | `deliveries:write` |
| PATCH | `/api/deliveries/:id/status` | Auth | `deliveries:write` |
| GET | `/api/deliveries/:id` | Auth | `deliveries:read` |
| POST | `/api/deliveries/bulk-assign-driver` | Auth | `deliveries:assign` |
| POST | `/api/deliveries/bulk-plan-driver` | Auth | `deliveries:assign` |
| GET | `/api/deliveries/warehouse-distribution` | Auth | `deliveries:read` |
| GET | `/api/deliveries` | Auth | `deliveries:read` |
| GET | `/api/documents/accounts/:id/statement` | Auth | `accounts:read` |
| GET | `/api/documents/collections/:id/receipt` | Auth | `collections:read` |
| GET | `/api/documents/customers/:id/statement` | Auth | `customers:read` |
| GET | `/api/documents/drivers/:id/delivery-sheet` | Auth | `drivers:read` |
| GET | `/api/documents/loads/:id/manifest` | Auth | `loads:read` |
| GET | `/api/documents/receivings/:id/packing-list` | Auth | `receiving:read` |
| GET | `/api/documents/reports/:reportKey/pdf` | Auth | `reports:read` |
| GET | `/api/documents/reports/collections` | Auth | `collections:read` |
| POST | `/api/drivers/:id/advance-repayments` | Auth | `finance:write` |
| POST | `/api/drivers/:id/advances` | Auth | `finance:write` |
| GET | `/api/drivers/:id/delete-eligibility` | Auth | `drivers:write`, `records:delete` |
| POST | `/api/drivers/:id/earnings-payouts` | Auth | `finance:write` |
| GET | `/api/drivers/:id/money` | Auth | `handovers:read` |
| DELETE | `/api/drivers/:id` | Auth | `drivers:write`, `records:delete` |
| GET | `/api/drivers/:id` | Auth | `drivers:read` |
| PATCH | `/api/drivers/:id` | Auth | `drivers:write` |
| GET | `/api/drivers/me/money` | Auth | `deliveries:read` |
| GET | `/api/drivers` | Auth | `drivers:read` |
| POST | `/api/drivers` | Auth | `drivers:write` |
| GET | `/api/employees/:id/delete-eligibility` | Auth | `finance:write`, `records:delete` |
| DELETE | `/api/employees/:id` | Auth | `finance:write`, `records:delete` |
| GET | `/api/employees/:id` | Auth | `finance:read` |
| PATCH | `/api/employees/:id` | Auth | `finance:write` |
| GET | `/api/employees` | Auth | `finance:read` |
| POST | `/api/employees` | Auth | `finance:write` |
| GET | `/api/expense-categories` | Auth | any signed-in user |
| GET | `/api/expenses` | Auth | `expenses:read` |
| POST | `/api/expenses` | Auth | `expenses:write` |
| GET | `/api/exports/accounts/:id/ledger` | Auth | `accounts:read` |
| GET | `/api/exports/collections` | Auth | `collections:read` |
| GET | `/api/exports/customers` | Auth | `customers:read`, `customers:export` |
| GET | `/api/exports/debts` | Auth | `accounts:read` |
| GET | `/api/exports/deliveries` | Auth | `deliveries:read` |
| GET | `/api/exports/expenses` | Auth | `expenses:read` |
| GET | `/api/exports/loads` | Auth | `loads:read` |
| GET | `/api/exports/receivings` | Auth | `receiving:read` |
| GET | `/api/exports/reports/:reportKey` | Auth | `reports:read` |
| GET | `/api/exports/shipments` | Auth | `shipments:read` |
| GET | `/api/finance/approval-limits` | Auth | `finance:read` |
| PUT | `/api/finance/approval-limits` | Auth | `security:manage` |
| GET | `/api/finance/cashboxes/:accountId/daily` | Auth | `finance:read` |
| GET | `/api/finance/data-checks` | Auth | `finance:sensitive` |
| GET | `/api/finance/merchant-payables` | Auth | `finance:read` |
| GET | `/api/finance/office-expenses` | Auth | `finance:sensitive` |
| POST | `/api/gate/lock` | Open |  |
| GET | `/api/gate/status` | Open |  |
| POST | `/api/gate/unlock` | Open |  |
| GET | `/api/goods-commission` | Auth | any signed-in user |
| GET | `/api/transfer-fee` | Auth | any signed-in user |
| GET | `/api/goods-types` | Auth | `receiving:read` |
| GET | `/api/handovers/overview` | Auth | `handovers:read` |
| GET | `/api/handovers` | Auth | `handovers:read` |
| POST | `/api/handovers` | Auth | `handovers:write` |
| POST | `/api/imports/:jobId/cancel` | Auth | `imports:write` |
| POST | `/api/imports/:jobId/commit` | Auth | `imports:commit` |
| GET | `/api/imports/:jobId/issues` | Auth | `imports:read` |
| GET | `/api/imports/:jobId/mapping` | Auth | `imports:read` |
| POST | `/api/imports/:jobId/validate` | Auth | `imports:write` |
| GET | `/api/imports/:jobId` | Auth | `imports:read` |
| POST | `/api/imports/upload` | Auth | `imports:write` |
| GET | `/api/imports` | Auth | `imports:read` |
| GET | `/api/invoices/:id/pdf` | Auth | `invoices:read` |
| POST | `/api/invoices/:id/void` | Auth | `invoices:void` |
| GET | `/api/invoices/:id` | Auth | `invoices:read` |
| GET | `/api/invoices/customers/:customerId/shipments` | Auth | `invoices:read` |
| GET | `/api/invoices/customers/:customerId` | Auth | `invoices:read` |
| POST | `/api/invoices/preview` | Auth | `invoices:write` |
| POST | `/api/invoices` | Auth | `invoices:write` |
| GET | `/api/loads/:id/delete-eligibility` | Auth | `loads:write`, `records:delete` |
| POST | `/api/loads/:id/process-arrival` | Auth | `arrival:write` |
| PATCH | `/api/loads/:id/status` | Auth | any signed-in user |
| DELETE | `/api/loads/:id` | Auth | `loads:write`, `records:delete` |
| GET | `/api/loads/:id` | Auth | `loads:read` |
| PATCH | `/api/loads/:id` | Auth | `loads:write` |
| GET | `/api/loads` | Auth | `loads:read` |
| POST | `/api/loads` | Auth | `loads:write` |
| GET | `/api/merchants/:id/delete-eligibility` | Auth | `merchants:write`, `records:delete` |
| DELETE | `/api/merchants/:id` | Auth | `merchants:write`, `records:delete` |
| GET | `/api/merchants/:id` | Auth | `merchants:read` |
| PATCH | `/api/merchants/:id` | Auth | `merchants:write` |
| GET | `/api/merchants` | Auth | `merchants:read` |
| POST | `/api/merchants` | Auth | `merchants:write` |
| GET | `/api/money/overview` | Auth | `finance:sensitive` |
| POST | `/api/payments` | Auth | `finance:write` |
| GET | `/api/pricing-rules` | Auth | `shipments:read` |
| POST | `/api/receivings/:id/confirm-goods` | Auth | `receiving:write` |
| PATCH | `/api/receivings/:id/confirm-weight` | Auth | `receiving:write` |
| POST | `/api/receivings/:id/confirm-whatsapp` | Auth | `receiving:write` |
| POST | `/api/receivings/:id/create-shipment` | Auth | `shipments:write` |
| POST | `/api/receivings/:id/lines` | Auth | `receiving:write` |
| GET | `/api/receivings/:id` | Auth | `receiving:read` |
| GET | `/api/receivings` | Auth | `receiving:read` |
| POST | `/api/receivings` | Auth | `receiving:write` |
| POST | `/api/repayments` | Auth | `finance:write` |
| GET | `/api/reports/:reportKey` | Auth | `reports:read` |
| GET | `/api/reversals` | Auth | `finance:read` |
| POST | `/api/reversals` | Auth | `finance:reverse` |
| GET | `/api/search` | Auth | any signed-in user |
| PATCH | `/api/settings/airports-ports/:id` | Auth | `settings:write` |
| POST | `/api/settings/airports-ports` | Auth | `settings:write` |
| PATCH | `/api/settings/areas/:id` | Auth | `settings:write` |
| POST | `/api/settings/areas` | Auth | `settings:write` |
| PATCH | `/api/settings/currencies/:id` | Auth | `settings:write` |
| DELETE | `/api/settings/customer-pricing-exceptions/:id` | Auth | `settings:write` |
| PATCH | `/api/settings/customer-pricing-exceptions/:id` | Auth | `settings:write` |
| GET | `/api/settings/customer-pricing-exceptions` | Auth | `settings:read` |
| POST | `/api/settings/customer-pricing-exceptions` | Auth | `settings:write` |
| PATCH | `/api/settings/expense-categories/:id` | Auth | `settings:write` |
| POST | `/api/settings/expense-categories` | Auth | `settings:write` |
| PATCH | `/api/settings/general/:key` | Auth | `settings:write` |
| PATCH | `/api/settings/goods-types/:id` | Auth | `settings:write` |
| POST | `/api/settings/goods-types` | Auth | `settings:write` |
| PATCH | `/api/settings/number-sequences/:id` | Auth | `settings:write` |
| PATCH | `/api/settings/pricing-rules/:id` | Auth | `settings:write` |
| POST | `/api/settings/pricing-rules` | Auth | `settings:write` |
| GET | `/api/settings` | Auth | `settings:read` |
| GET | `/api/settlements` | Auth | `settlements:read` |
| POST | `/api/settlements` | Auth | `settlements:write` |
| POST | `/api/shipments/:id/archive` | Auth | `shipments:write`, `records:archive` |
| POST | `/api/shipments/:id/confirm` | Auth | `shipments:write` |
| GET | `/api/shipments/:id/delete-eligibility` | Auth | `shipments:write`, `records:delete` |
| GET | `/api/shipments/:id/edit-policy` | Auth | `shipments:write` |
| POST | `/api/shipments/:id/restore` | Auth | `shipments:write`, `records:archive` |
| DELETE | `/api/shipments/:id` | Auth | `shipments:write`, `records:delete` |
| GET | `/api/shipments/:id` | Auth | `shipments:read` |
| PATCH | `/api/shipments/:id` | Auth | `shipments:write` |
| POST | `/api/shipments/assign-load` | Auth | `shipments:write` |
| POST | `/api/shipments/unassign-load` | Auth | `shipments:write` |
| GET | `/api/shipments` | Auth | `shipments:read` |
| POST | `/api/shipments` | Auth | `shipments:write` |
| POST | `/api/transfers` | Auth | `finance:write` |
| POST | `/api/users/:id/reset-password` | Auth | `users:manage` |
| POST | `/api/users/:id/sign-out-everywhere` | Auth | `users:manage` |
| POST | `/api/users/:id/unlock` | Auth | `users:manage` |
| PATCH | `/api/users/:id` | Auth | `users:manage` |
| GET | `/api/users/record-policy` | Auth | `users:manage` |
| PUT | `/api/users/record-policy` | Auth | `users:manage` |
| GET | `/api/users` | Auth | `users:manage` |
| POST | `/api/users` | Auth | `users:manage` |
| GET | `/health` | Open |  |
| GET | `/ready` | Open |  |
