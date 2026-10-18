# Production deployment guide

High-level layout for Ship ERP. This document does **not** perform a deploy for you—it describes how components fit together.

## Architecture

| Layer | Technology | Notes |
|--------|------------|--------|
| Frontend | Static files (Vite build) | Served by CDN or reverse proxy |
| Backend | Node.js 22+, Fastify | `npm run build:server` → `node server/dist/index.js` |
| Database | PostgreSQL 16+ | Migrations via `npm run db:migrate:deploy` |

## HTTPS

- Terminate TLS at a load balancer or reverse proxy (nginx, Caddy, cloud LB).
- Set `CORS_ORIGIN` to the **frontend** origin (e.g. `https://app.example.com`).
- Set `COOKIE_SECURE=true` (default in production) so auth cookies are HTTPS-only.
- Point `VITE_API_BASE_URL` at the public API URL when building the frontend.

## Environment variables

Required in production (see `.env.example` **Production** section):

- `NODE_ENV=production`
- `DATABASE_URL` (with TLS/pool params as needed)
- `JWT_SECRET` (≥32 chars, not documented defaults)
- `CORS_ORIGIN`
- `JWT_EXPIRES_IN`, `PORT` as needed
- `VITE_API_BASE_URL` at **build time** for the frontend

Optional: `LOG_LEVEL`, `COOKIE_SECURE` (defaults true in production).

## Frontend hosting

```bash
npm ci
npm run build
```

Deploy `dist/` to static hosting. Configure the host to serve `index.html` for SPA routes. API calls go to `VITE_API_BASE_URL`.

## Backend hosting

```bash
npm ci
npm ci --prefix server
npm run db:migrate:deploy
npm run build:server
cd server && node dist/index.js
```

Bind the process to the interface your platform expects (often `0.0.0.0`—adjust `server/src/index.ts` or use a process manager that sets `HOST` if you add that later).

Health checks:

- `GET /health` — process up
- `GET /ready` — PostgreSQL reachable

## PostgreSQL

Use a managed service or hardened self-hosted instance. See [PRODUCTION_DATABASE.md](./PRODUCTION_DATABASE.md).

## Persistent storage

- **Uploads / documents**: if stored on local disk, mount a persistent volume and back it up with your file backup strategy.
- **Backups**: store `backups/*.dump` on durable storage; see [POSTGRES_BACKUP_RESTORE.md](./POSTGRES_BACKUP_RESTORE.md).

## Logging

Fastify/Pino logs to stdout. Set `LOG_LEVEL=info` in production. Authorization headers and cookies are redacted. Forward logs to your aggregator (CloudWatch, Loki, Datadog, etc.).

## Process restart

### systemd (example)

```ini
[Unit]
Description=Ship ERP API
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/shipment-system/server
EnvironmentFile=/opt/shipment-system/.env
ExecStart=/usr/bin/node dist/index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

### PM2 (example)

```bash
cd /opt/shipment-system/server
pm2 start dist/index.js --name ship-erp-api
pm2 save
```

After deploy: migrate → restart API → verify `/ready` and login.
