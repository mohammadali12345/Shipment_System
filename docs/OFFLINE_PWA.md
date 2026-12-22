# Offline, PWA & sync (Phase J)

PostgreSQL via the API is the **only** source of truth. Offline mode provides **continuity** (read cache + queued writes), not a second database.

## What works offline (when enabled in Settings)

- View **cached** operational queries previously loaded (customers list, master data, receivings list, etc.).
- **Queue** create customer (Turkey ops / roles with `customers:write`).
- **Queue** create receiving only after customer temp IDs are resolved on sync.

## What does NOT work offline

- Imports, exports, PDF generation.
- Collections, expenses, transfers, settlements, ledger adjustments, opening balances.
- Authoritative account balances or financial reports (not persisted in cache).
- Login token refresh — sync pauses if session expired; sign in again.

## Queue behavior

- Stored in **IndexedDB** (`ship-erp-offline`).
- Each item has `clientMutationId` for exactly-once retry on the server.
- Temp IDs (`local:customer:…`) map to server UUIDs after successful sync.
- Statuses: PENDING → SYNCING → SYNCED | FAILED | CONFLICT | CANCELLED.

## Sync on reconnect

1. `/health` check  
2. Valid auth token  
3. Web Locks (`ship-erp-sync-queue`) single-tab processor  
4. FIFO queue, dependency resolution for temp customer IDs  
5. React Query invalidation for affected keys  

## Security

- JWT remains in **sessionStorage** only (not in IndexedDB).
- Queue stores user id/email reference, not passwords.
- Financial query keys are excluded from persistence.

### Persisted React Query roots (continuity only)

Allowed when previously loaded online: `customers`, `customer`, `areas`, `goods-types`, `currencies`, `airports-ports`, `pricing-rules`, `merchants` / `merchants-domain` / `merchant`, `employees` / `employee`, `drivers` / `driver`, `receivings` / `receiving`, `shipments` / `shipment`, `loads` / `load`, `deliveries` / `delivery`.

**Blocked (never persisted):** `accounts`, `account-ledger`, `reports`, `expenses`, `settlements`, `dashboard`, `collections`, `auth`, `import-jobs`, `settings`.

IndexedDB queue stores operation payloads for `CUSTOMER_CREATE` / `RECEIVING_CREATE` / `DEPOT_COUNT` (depot carton counts, sent with the time they were made) only; offline saving is on unless switched off in Settings (no ledger, no collections).

## Troubleshooting

| Symptom | Action |
|---------|--------|
| Pending sync stuck | Settings → Sync now; check login |
| Duplicate after retry | Server should dedupe via `clientMutationId` |
| Stale balances | Expected offline — reconnect and refresh |
| SW update | Accept reload prompt; queue is preserved in IndexedDB |

## Driver role

Drivers may see cached deliveries if previously loaded. **Collection recording stays online-only.**
