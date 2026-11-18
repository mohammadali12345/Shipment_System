-- Add unique constraint on package_bag_number for receivings.
-- PostgreSQL's unique index allows multiple NULLs by default, so receivings without
-- a bag number are unaffected. Only two non-null bag numbers that are identical are blocked.
--
-- If this migration fails with "could not create unique index", duplicate bag numbers exist
-- in the receivings table. Run:
--   SELECT package_bag_number, COUNT(*) FROM receivings
--   WHERE package_bag_number IS NOT NULL GROUP BY package_bag_number HAVING COUNT(*) > 1;
-- to find them, then clear the duplicates manually before re-applying.

CREATE UNIQUE INDEX "receivings_package_bag_number_key"
  ON "receivings" ("package_bag_number")
  WHERE "package_bag_number" IS NOT NULL;
