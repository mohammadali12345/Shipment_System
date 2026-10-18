# Client source workbooks (Phase I.5)

Place the **real client Excel/CSV files** here for inspection and mapping.

- Do **not** commit sensitive production data to git unless you explicitly choose to (see `.gitignore`).
- After files are added, run from repo root:

```bash
npm run inspect:workbooks
```

Reports are written to `docs/client-workbook-reviews/`. Mapping templates (human-verified) go in `docs/client-workbook-mappings/`.

Before any sample import with writes:

1. Follow `docs/POSTGRES_BACKUP_RESTORE.md`
2. Record backup path in `docs/sample-migration-log.md`
3. Run preview-only first (`npm run sample:import -- --preview-only`)
