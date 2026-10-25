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
-- • Do NOT specify COMMUTATOR when creating the first operator.  PostgreSQL auto-creates
--   a "shell" commutator placeholder when you do; if the shell already exists the
--   IF-NOT-EXISTS guard skips filling it in, leaving a broken operator with oprresult=0.
-- • Create both operators WITHOUT COMMUTATOR, then patch commutator cross-references in
--   a second pass.
-- • Also patch oprresult = 16 (boolean) for any shells left from a prior failed run,
--   because shells are created with oprresult=0 and the type resolver fails on them.
-- • All helper functions and operators live in the public schema.

DO $outer$
DECLARE
  r         RECORD;
  fn_te     text;    -- function name for text = EnumType
  fn_et     text;    -- function name for EnumType = text
  op_te_oid oid;
  op_et_oid oid;
BEGIN
  FOR r IN
    SELECT oid, typname
      FROM pg_type
     WHERE typcategory = 'E'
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

      EXECUTE format(
        $q$ CREATE OPERATOR public.= (LEFTARG = %I, RIGHTARG = text, PROCEDURE = %I, RESTRICT = eqsel, JOIN = eqjoinsel) $q$,
        r.typname, fn_et
      );
    END IF;

    -- ── Cross-wire commutators ────────────────────────────────────────────────────
    SELECT oid INTO op_te_oid
      FROM pg_operator
     WHERE oprname = '=' AND oprleft = 25 AND oprright = r.oid
       AND oprcode <> 0 AND oprresult <> 0;

    SELECT oid INTO op_et_oid
      FROM pg_operator
     WHERE oprname = '=' AND oprleft = r.oid AND oprright = 25
       AND oprcode <> 0 AND oprresult <> 0;

    IF op_te_oid IS NOT NULL AND op_et_oid IS NOT NULL THEN
      UPDATE pg_operator SET oprcom = op_et_oid WHERE oid = op_te_oid AND oprcom = 0;
      UPDATE pg_operator SET oprcom = op_te_oid WHERE oid = op_et_oid AND oprcom = 0;
    END IF;

    -- ── Repair any shells left from a prior run ────────────────────────────────
    DECLARE
      shell_oid oid;
      fn_oid    oid;
    BEGIN
      -- EnumType = text shell
      SELECT o.oid INTO shell_oid FROM pg_operator o
       WHERE o.oprname = '=' AND o.oprleft = r.oid AND o.oprright = 25
         AND (o.oprcode = 0 OR o.oprresult = 0);
      IF FOUND THEN
        SELECT p.oid INTO fn_oid FROM pg_proc p
         WHERE p.proname = fn_et AND p.proargtypes[0] = r.oid AND p.proargtypes[1] = 25
         LIMIT 1;
        IF fn_oid IS NOT NULL THEN
          UPDATE pg_operator SET oprcode = fn_oid, oprresult = 16 WHERE oid = shell_oid;
        END IF;
      END IF;

      -- text = EnumType shell
      SELECT o.oid INTO shell_oid FROM pg_operator o
       WHERE o.oprname = '=' AND o.oprleft = 25 AND o.oprright = r.oid
         AND (o.oprcode = 0 OR o.oprresult = 0);
      IF FOUND THEN
        SELECT p.oid INTO fn_oid FROM pg_proc p
         WHERE p.proname = fn_te AND p.proargtypes[0] = 25 AND p.proargtypes[1] = r.oid
         LIMIT 1;
        IF fn_oid IS NOT NULL THEN
          UPDATE pg_operator SET oprcode = fn_oid, oprresult = 16 WHERE oid = shell_oid;
        END IF;
      END IF;
    END;

  END LOOP;
END $outer$;
