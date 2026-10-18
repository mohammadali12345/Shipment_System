# Clone to running

Exact commands from a fresh clone to a running dev stack. Adjust paths if your clone location differs.

## Prerequisites

- Node.js 22+
- Docker (for local PostgreSQL) or an existing Postgres with `DATABASE_URL`

## Steps

```bash
git clone <repository-url> shipment-system
cd shipment-system

cp .env.example .env
# Edit .env if needed (DATABASE_URL, JWT_SECRET)

npm ci
npm ci --prefix server

docker compose up -d postgres
# Wait until Postgres is healthy

npx prisma validate
npm run db:migrate:deploy
npm run db:seed

npm run build:server
npm run build

# Terminal A — API
npm run dev:server

# Terminal B — frontend
npm run dev
```

Open the Vite URL (default `http://127.0.0.1:5173`). API default: `http://127.0.0.1:3001`.

## Production-like run (no seed)

```bash
npm ci
npm ci --prefix server
cp .env.example .env
# Set NODE_ENV=production, real JWT_SECRET, CORS_ORIGIN, DATABASE_URL

npm run db:migrate:deploy
npm run build:server
npm run build
node server/dist/index.js
# Serve frontend `dist/` with your static host
```

Do **not** run `npm run db:seed` on production databases. See [SEED_VS_PRODUCTION.md](./SEED_VS_PRODUCTION.md).

## Tests (optional)

Unit tests (no database):

```bash
npm run test --prefix server
```

Integration tests (PostgreSQL + seed):

```bash
export RUN_DB_INTEGRATION=1
npm run db:migrate:deploy
npm run db:seed
npm run test --prefix server
```
