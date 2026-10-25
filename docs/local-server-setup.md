# Local Office Server — Windows Setup Guide

> **Status: skeleton only.** The architecture is ready to use, but do NOT set this up in a real office until the office location is confirmed and a dedicated PC is chosen.

This document walks through running the entire ERP stack (database, API, web frontend) on a single Windows PC in the office — no internet connection required after the initial setup.

---

## Prerequisites

Install these once on the office PC:

| Software | Version | Download |
|----------|---------|---------|
| Docker Desktop for Windows | Latest stable | https://www.docker.com/products/docker-desktop/ |
| Git for Windows | Any recent | https://git-scm.com/downloads |

After installing Docker Desktop, open it and confirm it shows **"Engine running"** in the bottom-left.

---

## First-time setup

### 1. Clone the repository

Open **PowerShell** and run:

```powershell
cd C:\ERP
git clone <repository-url> Shipment_System
cd Shipment_System
```

Replace `<repository-url>` with the real Git remote URL.

### 2. Create the environment file

```powershell
Copy-Item env.local.example .env.local
```

Open `.env.local` in Notepad and fill in:

- **`POSTGRES_PASSWORD`** — a strong password (letters, numbers, symbols). Write it down somewhere safe; you will need it for backups.
- **`JWT_SECRET`** — 48+ random characters. Generate one with:
  ```powershell
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```
- **`CORS_ORIGIN`** — leave as `http://localhost` if only this PC will use the app. Change to `http://<PC's LAN IP>` (e.g. `http://192.168.1.10`) if other office PCs should open it in their browsers.

### 3. Start the stack

```powershell
docker compose -f docker-compose.local.yml --env-file .env.local up -d --build
```

The first run downloads images and builds the containers — this takes a few minutes. Subsequent starts are fast.

### 4. Run database migrations

```powershell
docker compose -f docker-compose.local.yml exec api npx prisma migrate deploy
```

This is required on first setup and after every update that includes new migrations.

### 5. Open the app

Navigate to **http://localhost** (or the LAN IP you set in `CORS_ORIGIN`) in any browser on the office network.

Log in with the admin credentials that were seeded during migration.

---

## Daily use

The stack starts automatically when Docker Desktop starts (containers have `restart: unless-stopped`). You can also control it manually:

```powershell
# Start (after a reboot or explicit stop)
docker compose -f docker-compose.local.yml --env-file .env.local up -d

# Stop (does not delete data)
docker compose -f docker-compose.local.yml down

# View logs (Ctrl+C to exit)
docker compose -f docker-compose.local.yml logs -f
```

---

## Updating the software

```powershell
# 1. Pull the latest code
git pull

# 2. Rebuild and restart
docker compose -f docker-compose.local.yml --env-file .env.local up -d --build

# 3. Apply any new migrations
docker compose -f docker-compose.local.yml exec api npx prisma migrate deploy
```

---

## Backups

Run the backup script to save a timestamped database dump to `backups\`:

```powershell
.\scripts\backup-local.ps1
```

A file like `backups\ship_erp_local_2026-10-25_14-30.dump` is created. Copy these files to an external drive or a cloud storage folder regularly.

See `scripts\backup-local.ps1` and `scripts\restore-local.ps1` for details.

---

## Restoring from a backup

```powershell
.\scripts\restore-local.ps1 -BackupFile backups\ship_erp_local_2026-10-25_14-30.dump
```

> **Warning:** This overwrites the current database. Back up first if in doubt.

---

## Finding the PC's LAN IP address

```powershell
ipconfig | Select-String "IPv4"
```

Look for the address on the local network adapter (usually starts with `192.168.` or `10.`).

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| "Cannot connect to Docker daemon" | Open Docker Desktop and wait for the engine to start |
| Port 80 already in use | Change `WEB_PORT=8080` in `.env.local` and open `http://localhost:8080` |
| Port 3001 already in use | Change `API_PORT=3002` in `.env.local` |
| Database password errors after `.env.local` change | Stop the stack, run `docker volume rm ship-erp-local_local_pg_data`, then start fresh (this deletes all data — restore from backup if needed) |
| App shows "API not reachable" | Check that the API container is running: `docker compose -f docker-compose.local.yml ps` |
