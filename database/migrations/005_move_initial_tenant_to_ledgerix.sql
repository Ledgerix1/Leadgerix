-- PREPARED ROLLOUT STEP: apply only after the new Edge Function has been
-- deployed with tenant-context routing and after a verified database backup.
-- This transaction preserves UUIDs, table data, foreign keys, indexes, triggers,
-- enum values, and the Auth relationship. It does not move public web requests.

BEGIN;

CREATE SCHEMA IF NOT EXISTS ledgerix;

DO $$
BEGIN
  IF to_regclass('public.users') IS NULL OR to_regclass('public.parts') IS NULL
     OR to_regclass('public.locations') IS NULL OR to_regclass('public.counting_records') IS NULL
     OR to_regclass('public.activity_logs') IS NULL THEN
    RAISE EXCEPTION 'Expected Ledgerix tenant tables were not found in public';
  END IF;
  IF to_regclass('ledgerix.users') IS NOT NULL THEN
    RAISE EXCEPTION 'ledgerix.users already exists; inspect the schema before retrying';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.organisations WHERE slug='ledgerix' AND schema_name='public') THEN
    RAISE EXCEPTION 'Initial tenant registry is not ready for the schema move';
  END IF;
END;
$$;

ALTER TYPE public.user_role SET SCHEMA ledgerix;
ALTER TYPE public.record_status SET SCHEMA ledgerix;

ALTER TABLE public.users SET SCHEMA ledgerix;
ALTER TABLE public.parts SET SCHEMA ledgerix;
ALTER TABLE public.locations SET SCHEMA ledgerix;
ALTER TABLE public.counting_records SET SCHEMA ledgerix;
ALTER TABLE public.activity_logs SET SCHEMA ledgerix;

GRANT USAGE ON SCHEMA ledgerix TO ledgerix_runtime;

UPDATE platform.organisations
SET schema_name = 'ledgerix', updated_at = NOW()
WHERE slug = 'ledgerix' AND schema_name = 'public';

INSERT INTO platform.tenant_migrations(schema_name, version)
VALUES ('ledgerix', 1)
ON CONFLICT DO NOTHING;
DELETE FROM platform.tenant_migrations WHERE schema_name='public' AND version=1;

ALTER FUNCTION public.restore_inventory(JSONB, JSONB, UUID) SET search_path = ledgerix;

COMMIT;

-- Rollback procedure (run only with the app in maintenance mode):
-- BEGIN;
-- ALTER FUNCTION public.restore_inventory(JSONB, JSONB, UUID) RESET search_path;
-- ALTER TABLE ledgerix.activity_logs SET SCHEMA public;
-- ALTER TABLE ledgerix.counting_records SET SCHEMA public;
-- ALTER TABLE ledgerix.locations SET SCHEMA public;
-- ALTER TABLE ledgerix.parts SET SCHEMA public;
-- ALTER TABLE ledgerix.users SET SCHEMA public;
-- ALTER TYPE ledgerix.user_role SET SCHEMA public;
-- ALTER TYPE ledgerix.record_status SET SCHEMA public;
-- UPDATE platform.organisations SET schema_name='public', updated_at=NOW() WHERE slug='ledgerix';
-- DELETE FROM platform.tenant_migrations WHERE schema_name='ledgerix' AND version=1;
-- INSERT INTO platform.tenant_migrations(schema_name,version) VALUES ('public',1) ON CONFLICT DO NOTHING;
-- COMMIT;
