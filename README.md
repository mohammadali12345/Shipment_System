# Shipping Management ERP

Shipping management ERP for a Turkey to Lebanon shipping company: receiving, shipments, air and sea loads, arrival, deliveries, driver cash, merchants, invoices, a ledger-based finance module, reversals, cash control and an audit log. React frontend + Node/Fastify API + PostgreSQL.

Status: staging-ready, **not yet approved for real production** (see `docs/FINAL_PRODUCTION_READINESS_REPORT.md`).

## Architecture

| Layer | Stack |
|-------|-------|
| Frontend | React 19, Vite 8, TypeScript, React Router, TanStack React Query, Tailwind CSS 4 |
| Backend | Node.js 20+, Fastify 5, TypeScript, Zod |
| Database | PostgreSQL 16, Prisma ORM |
| Auth | JWT (httpOnly cookie + bearer), Argon2 password hashing |

```
/src              React frontend (FROZEN UI — data via React Query + REST)
/server           Fastify REST API
/prisma           Schema, migrations, seed
/docker-compose.yml   Local PostgreSQL
```

## Requirements

- Node.js 20+
- PostgreSQL 16 (via Docker recommended)
- npm

## Quick Start

### 1. PostgreSQL

Docker (recommended):

```bash
docker compose up -d
```

This starts PostgreSQL on `localhost:5432` with credentials matching `.env.example`.

### 2. Environment

```bash
cp .env.example .env
# Edit JWT_SECRET to a random string >= 32 characters
# VITE_API_BASE_URL=/api  (uses Vite dev proxy to API)
```

### 3. Install & database

Seed data (`npm run db:seed`) is **development/demo data only** — not actual client historical business data.

```bash
npm install
cd server && npm install && cd ..
npm run db:generate
npm run db:migrate
# the seed erases data and needs a password for the test accounts (there is no default):
SEED_PASSWORD='<a random password of at least 12 characters>' npm run db:seed
```

### 4. Run

```bash
# Terminal 1 — API
npm run dev:server

# Terminal 2 — Frontend
npm run dev
```

Open **http://127.0.0.1:5173/login**

- Frontend: http://127.0.0.1:5173/
- API: http://127.0.0.1:3001/api
- Health: http://127.0.0.1:3001/health

The Vite dev server proxies `/api` and `/health` to the backend on port 3001.

## Development Users

The development users exist only in the isolated test database created by `npm run db:seed`. Their password comes from the `SEED_PASSWORD` setting (see `prisma/seed.ts`); it is never written in this file.

The seed erases every record, so it refuses to run unless the database is named `*_test` or `*_dev`.

| Email | Role |
|-------|------|
| owner@dev.shiperp.local | OWNER |
| admin@dev.shiperp.local | ADMIN |
| turkey@dev.shiperp.local | TURKEY_OPERATIONS |
| lebanon@dev.shiperp.local | LEBANON_OPERATIONS |
| finance@dev.shiperp.local | FINANCE |
| driver@dev.shiperp.local | DRIVER |

## Deployment (staging)

The one-week client trial runs on **Cloudflare Pages** (screens), **Render** (API) and **Supabase** (PostgreSQL), all with sample data only.
Everything about it, including the free-plan limits, is in `docs/STAGING_HOSTING_CLOUDFLARE_RENDER_SUPABASE.md`; the configuration files are `wrangler.toml`, `functions/` and `render.yaml`. No secret is stored in this repository: they are typed into each provider's dashboard.

## Security notes

- Never commit `.env` files, database dumps or backups (they are ignored by `.gitignore`); `npm run scan:secrets` and a pre-commit hook (`npm run hooks:install`) check every commit.
- Admin is the highest authority; the Owner holds a smaller explicit list and cannot grant itself rights (`docs/PERMISSION_MATRIX.md`).
- The old shared development password is refused by the password rules; staging accounts get unique random passwords and must change them at first sign in.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Frontend dev server |
| `npm run dev:server` | Backend dev server |
| `npm run dev:all` | Both concurrently |
| `npm run build` | Frontend production build |
| `npm run build:server` | Backend build (generates the Prisma client, compiles to `server/dist`) |
| `npm run db:migrate` | Apply Prisma migrations |
| `npm run db:seed` | Seed **development/demo** data |
| `npm run test:server` | Backend tests (loads root `.env` automatically) |

## Frontend Integration Status

All main pages load data from the REST API via React Query. `MockDataProvider` is not used in the production app tree. Legacy mock files remain under `src/data/mock/` for reference only.

## Export & Documents (Phase H)

Server-side exports and PDFs respect role permissions and active filters. Maximum export size: **10,000 rows**.

| Feature | API | UI |
|---------|-----|-----|
| Customers CSV/XLSX | `GET /api/exports/customers` | Customers page |
| Receivings CSV/XLSX | `GET /api/exports/receivings` | Turkey Receiving |
| Shipments CSV/XLSX | `GET /api/exports/shipments` | (API ready) |
| Collections CSV/XLSX | `GET /api/exports/collections` | Deliveries page |
| Account ledger CSV/XLSX | `GET /api/exports/accounts/:id/ledger` | Accounts page |
| Reports CSV/XLSX | `GET /api/exports/reports/:reportKey` | Reports page |
| Customer statement PDF | `GET /api/documents/customers/:id/statement` | Customer Profile |
| Account statement PDF | `GET /api/documents/accounts/:id/statement` | Accounts page |
| Collection receipt PDF | `GET /api/documents/collections/:id/receipt` | Deliveries collections |
| Packing list PDF | `GET /api/documents/receivings/:id/packing-list` | Turkey Receiving row menu |
| Load manifest PDF | `GET /api/documents/loads/:id/manifest` | Load Detail |
| Driver delivery sheet PDF | `GET /api/documents/drivers/:id/delivery-sheet` | Drivers / Deliveries |
| Collection report PDF | `GET /api/documents/reports/collections` | Reports (driver-collections) |
| Expense / load-profit PDF | `GET /api/documents/reports/:key/pdf` | Reports page |

**Import (Phase I):** Customers CSV/XLSX via `/api/imports` and **Customers → Import**. Job history under **Settings → Import / Export**.

**Phase I.5 (client workbooks):** Copy real files into `client-data/`, then:

```bash
npm run inspect:workbooks   # writes docs/client-workbook-reviews/*.md — no DB writes
```

Before any sample commit: `docs/POSTGRES_BACKUP_RESTORE.md` + `docs/sample-migration-log.md`.

## Financial Architecture

- **Ledger-first**: balances derived from immutable `LedgerEntry` records
- **Multi-currency**: USD, LBP, TRY — never combined across currencies
- **Collections**: immutable history; delivery `amountCollected` is derived/cached
- **Goods vs shipping**: separate payment concepts on receiving vs shipment

## Tests

```bash
# Unit tests (no DB)
npm run test:server

# Integration tests (requires PostgreSQL + seeded DB)
cd server && RUN_DB_INTEGRATION=1 npm test
```

Integration tests load environment variables from the project root `.env` automatically via `server/src/tests/setupEnv.ts`.

Covers: pricing, status transitions, multi-currency separation, exports, documents, permissions.

### E2E (Playwright)

```bash
npm run test:e2e:install
E2E_OWNER_EMAIL=owner@dev.shiperp.local E2E_OWNER_PASSWORD=<password of the isolated test database account> npm run test:e2e
```

Browser tests create and change records, so they run ONLY against the isolated test stack (screens 5175, API 3002, test database on 5433), never the real application (ports 5173 and 3001). Before any test runs, `e2e/globalSetup.ts` refuses a real address or a database that is not the test one.

1. `powershell -ExecutionPolicy Bypass -File scripts/reset-isolated-test-db.ps1` (fresh seeded test database)
2. `powershell -ExecutionPolicy Bypass -File scripts/start-isolated-stack.ps1` (leave it running)
3. In another terminal: `E2E_OWNER_PASSWORD=<test password printed by the seed> npm run test:e2e`

Three offline-queue tests are marked `fixme` on purpose (known gaps listed in docs/PRODUCTION_DECISIONS.md). In CI a separate `e2e` job runs them on its own throw-away database.

### Windows: Prisma `EPERM` on generate

If `npm run dev:server` or `npx prisma generate` fails renaming `query_engine-windows.dll.node`:

1. Stop the API process (and close Prisma Studio if open).
2. From project root: `npx prisma generate`
3. Start API with `npm run dev:server:tsx` (runs from root `node_modules` + tsx, avoids stale `server/node_modules/.prisma`).

Do not delete production data. Avoid running two API instances against the same DB.

## Import / Real Client Data

Place client workbooks in `client-data/` (gitignored by default). Mapping reports are generated locally; adapters for receivings/shipments/loads/opening balances are implemented **only after** verified column mapping (Phase I.5).
