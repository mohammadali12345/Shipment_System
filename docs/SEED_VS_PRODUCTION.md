# Seed vs production

## Development seeding

Demo users, reference data, and fixtures are loaded **only** when you explicitly run:

```bash
npm run db:seed
```

This executes `prisma/seed.ts` via the `prisma.seed` hook in root `package.json`. It is for **local development and CI test databases**, not for live client data.

## Production must never auto-seed

Production startup **must not** import or invoke the seed script. The API entrypoint (`server/src/index.ts`) only builds the Fastify app and listens—it does **not** call `db:seed` or `prisma/seed.ts`.

Do not add seed calls to:

- `server/src/index.ts` or `server/src/app.ts`
- Docker `CMD` / platform release hooks
- `postinstall` or `start` npm scripts

If production needs initial admin users, create them through a one-off controlled process (manual SQL, audited admin invite, or a dedicated migration)—not the dev seed.

## CI

Integration tests may run `npm run db:seed` after `migrate deploy` on a disposable Postgres service. That is test infrastructure, not production behavior.
