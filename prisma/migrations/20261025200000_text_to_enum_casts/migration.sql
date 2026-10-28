-- Prisma 6 binds enum WHERE parameters with the generic text OID rather than the
-- specific enum type OID, even for non-batched queries inside $transaction.
-- PostgreSQL's polymorphic anyenum = anyenum operator does not match when one argument
-- is typed as text, so every Prisma 6 query that filters an enum column fails with:
--   "operator does not exist: <EnumType> = text"
--
-- Fix: create explicit = operators (with boolean result) for both directions —
-- text = EnumType and EnumType = text — for every enum type in the database.
-- A specific operator is more specific than anyenum = anyenum and PostgreSQL's
-- operator resolution picks it first.
--
-- Technique notes
-- ───────────────
-- • Create text = EnumType (op1) WITHOUT COMMUTATOR first.
-- • Create EnumType = text (op2) WITH COMMUTATOR = =.
--   PostgreSQL's DDL path (OperatorCreate → OperatorUpd via CatalogTupleUpdate)
--   automatically back-fills op1's commutator to point to op2.  This internal
--   path works without superuser — verified on PostgreSQL 15 with a restricted
--   non-superuser role equivalent to Supabase's pooler role.
-- • Direct SQL UPDATE on pg_catalog.pg_operator is NOT used: that requires UPDATE
--   privilege on system catalogs, which Supabase's pooler role does not have.
-- • ALTER OPERATOR SET (COMMUTATOR = ...) is NOT used: PostgreSQL 15 does not
--   support changing the commutator attribute after operator creation.
-- • All helper functions and operators live in the public schema.

DO $outer$
DECLARE
  r     RECORD;
  fn_te text;    -- function name for text = EnumType
  fn_et text;    -- function name for EnumType = text
BEGIN
  FOR r IN
    SELECT oid, typname
      FROM pg_type
     WHERE typcategory = 'E'
       AND typnamespace = 'public'::regnamespace   -- public schema only; skips Supabase-internal auth/storage enums
     ORDER BY typname
  LOOP
    fn_te := '_p6eq_t_'  || lower(substring(r.typname, 1, 40));
    fn_et := '_p6eq_'    || lower(substring(r.typname, 1, 40)) || '_t';

    -- ── text = EnumType ──────────────────────────────────────────────────────────
    EXECUTE format(
      $q$
        CREATE OR REPLACE FUNCTION public.%I(text, %I)
        RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS
        $f$ SELECT $1::%I = $2 $f$
      $q$,
      fn_te, r.typname, r.typname
    );

    IF NOT EXISTS (
      SELECT 1 FROM pg_operator
       WHERE oprname    = '='
         AND oprleft    = 25          -- text OID
         AND oprright   = r.oid
         AND oprcode   <> 0           -- skip unfilled shells
         AND oprresult <> 0           -- skip shells with missing result type
    ) THEN
      -- Drop any shell left from a previous run
      BEGIN
        EXECUTE format(
          $q$ DROP OPERATOR IF EXISTS public.= (text, %I) $q$,
          r.typname
        );
      EXCEPTION WHEN OTHERS THEN NULL;
      END;

      EXECUTE format(
        $q$ CREATE OPERATOR public.= (LEFTARG = text, RIGHTARG = %I, PROCEDURE = %I, RESTRICT = eqsel, JOIN = eqjoinsel) $q$,
        r.typname, fn_te
      );
    END IF;

    -- ── EnumType = text ──────────────────────────────────────────────────────────
    EXECUTE format(
      $q$
        CREATE OR REPLACE FUNCTION public.%I(%I, text)
        RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS
        $f$ SELECT $1 = $2::%I $f$
      $q$,
      fn_et, r.typname, r.typname
    );

    IF NOT EXISTS (
      SELECT 1 FROM pg_operator
       WHERE oprname    = '='
         AND oprleft    = r.oid
         AND oprright   = 25          -- text OID
         AND oprcode   <> 0
         AND oprresult <> 0
    ) THEN
      BEGIN
        EXECUTE format(
          $q$ DROP OPERATOR IF EXISTS public.= (%I, text) $q$,
          r.typname
        );
      EXCEPTION WHEN OTHERS THEN NULL;
      END;

      -- COMMUTATOR = = tells PostgreSQL to look up =(text, EnumType) already created
      -- above and set both operators' commutator OIDs via its internal DDL path.
      -- This requires no superuser privilege (confirmed: works for restricted role).
      EXECUTE format(
        $q$ CREATE OPERATOR public.= (LEFTARG = %I, RIGHTARG = text, PROCEDURE = %I, RESTRICT = eqsel, JOIN = eqjoinsel, COMMUTATOR = =) $q$,
        r.typname, fn_et
      );
    END IF;

  END LOOP;
END $outer$;
