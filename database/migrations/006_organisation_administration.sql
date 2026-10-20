-- Organisation administration metadata, immutable primary-manager membership,
-- and server-only logo storage configuration. This migration is not applied to
-- any hosted database by this repository's local setup scripts.

ALTER TABLE platform.organisations
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS logo_object_path TEXT,
  ADD COLUMN IF NOT EXISTS gst_number TEXT,
  ADD COLUMN IF NOT EXISTS legal_name TEXT,
  ADD COLUMN IF NOT EXISTS registered_address TEXT,
  ADD COLUMN IF NOT EXISTS billing_address TEXT,
  ADD COLUMN IF NOT EXISTS contract_number TEXT,
  ADD COLUMN IF NOT EXISTS contract_start_date DATE,
  ADD COLUMN IF NOT EXISTS contract_end_date DATE,
  ADD COLUMN IF NOT EXISTS contract_status TEXT NOT NULL DEFAULT 'UNSPECIFIED',
  ADD COLUMN IF NOT EXISTS contract_notes TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE platform.organisations
  ADD CONSTRAINT organisations_gst_number_format_check
    CHECK (gst_number IS NULL OR gst_number ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  ADD CONSTRAINT organisations_contract_status_check
    CHECK (contract_status IN ('UNSPECIFIED', 'TRIAL', 'ACTIVE', 'EXPIRED', 'CANCELLED')),
  ADD CONSTRAINT organisations_contract_dates_check
    CHECK (contract_start_date IS NULL OR contract_end_date IS NULL OR contract_end_date >= contract_start_date),
  ADD CONSTRAINT organisations_text_lengths_check
    CHECK (
      (description IS NULL OR length(description) <= 4000) AND
      (legal_name IS NULL OR length(legal_name) <= 200) AND
      (registered_address IS NULL OR length(registered_address) <= 2000) AND
      (billing_address IS NULL OR length(billing_address) <= 2000) AND
      (contract_number IS NULL OR length(contract_number) <= 120) AND
      (contract_notes IS NULL OR length(contract_notes) <= 4000)
    );

CREATE INDEX IF NOT EXISTS organisations_gst_number_idx ON platform.organisations(gst_number) WHERE gst_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS organisations_contract_status_idx ON platform.organisations(contract_status, contract_end_date);

ALTER TABLE platform.organisation_memberships
  ADD COLUMN IF NOT EXISTS is_primary_manager BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS organisation_memberships_one_primary_manager_idx
  ON platform.organisation_memberships(organisation_id)
  WHERE is_primary_manager;

-- Preserve compatibility for an existing tenant only when it has exactly one
-- active manager/admin identity. Ambiguous legacy organisations require an
-- explicit platform-admin ownership assignment after migration.
DO $$
DECLARE
  v_org RECORD;
BEGIN
  FOR v_org IN
    SELECT id, schema_name FROM platform.organisations
    WHERE schema_name ~ '^(public|ledgerix|tenant_[a-z0-9_]{1,48})$'
  LOOP
    EXECUTE format($q$
      WITH eligible AS (
        SELECT u.auth_user_id, u.id AS user_id
        FROM %1$I.users AS u
        JOIN platform.organisation_memberships AS m
          ON m.organisation_id = $1 AND m.user_id = u.id AND m.auth_user_id = u.auth_user_id
        WHERE u.status = 'ACTIVE' AND u.auth_user_id IS NOT NULL AND u.role::text IN ('ADMIN', 'MANAGER')
      ), only_manager AS (
        SELECT auth_user_id, user_id FROM eligible
        WHERE (SELECT count(*) FROM eligible) = 1
      )
      UPDATE platform.organisation_memberships AS m
      SET is_primary_manager = TRUE
      FROM only_manager AS p
      WHERE m.organisation_id = $1 AND m.auth_user_id = p.auth_user_id AND m.user_id = p.user_id
    $q$, v_org.schema_name) USING v_org.id;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION platform.guard_primary_manager_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, platform
AS $$
BEGIN
  IF current_user <> 'ledgerix_runtime' OR current_setting('app.platform_admin', true) = 'true' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.is_primary_manager AND current_setting('app.platform_admin', true) IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION 'Primary manager membership cannot be deleted through tenant account management';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.is_primary_manager IS DISTINCT FROM NEW.is_primary_manager
     AND current_setting('app.platform_admin', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Primary manager designation requires platform administration';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_primary_manager_membership ON platform.organisation_memberships;
CREATE TRIGGER guard_primary_manager_membership
  BEFORE UPDATE OR DELETE ON platform.organisation_memberships
  FOR EACH ROW EXECUTE FUNCTION platform.guard_primary_manager_membership();

GRANT INSERT (
  name, slug, schema_name, contact_person, contact_email, contact_phone, status, provisioning_status,
  description, gst_number, legal_name, registered_address, billing_address, contract_number,
  contract_start_date, contract_end_date, contract_status, contract_notes, created_by, updated_by
) ON platform.organisations TO ledgerix_runtime;
GRANT UPDATE (
  name, contact_person, contact_email, contact_phone, status, provisioning_status,
  provisioning_error, schema_version, updated_at, description, logo_object_path,
  gst_number, legal_name, registered_address, billing_address, contract_number,
  contract_start_date, contract_end_date, contract_status, contract_notes, updated_by, deleted_at
) ON platform.organisations TO ledgerix_runtime;
GRANT UPDATE (is_primary_manager) ON platform.organisation_memberships TO ledgerix_runtime;

DROP POLICY IF EXISTS runtime_update_organisation_profile ON platform.organisations;
CREATE POLICY runtime_update_organisation_profile ON platform.organisations
  FOR UPDATE TO ledgerix_runtime
  USING (id = nullif(current_setting('app.organisation_id', true), '')::UUID)
  WITH CHECK (id = nullif(current_setting('app.organisation_id', true), '')::UUID);

CREATE OR REPLACE FUNCTION platform.guard_organisation_profile_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, platform
AS $$
BEGIN
  IF current_user <> 'ledgerix_runtime' OR current_setting('app.platform_admin', true) = 'true' THEN
    RETURN NEW;
  END IF;
  IF current_setting('app.organisation_id', true) IS NULL
     OR current_setting('app.organisation_id', true) <> OLD.id::TEXT
     OR NEW.slug IS DISTINCT FROM OLD.slug
     OR NEW.schema_name IS DISTINCT FROM OLD.schema_name
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.provisioning_status IS DISTINCT FROM OLD.provisioning_status
     OR NEW.provisioning_error IS DISTINCT FROM OLD.provisioning_error
     OR NEW.schema_version IS DISTINCT FROM OLD.schema_version
     OR NEW.gst_number IS DISTINCT FROM OLD.gst_number
     OR NEW.legal_name IS DISTINCT FROM OLD.legal_name
     OR NEW.registered_address IS DISTINCT FROM OLD.registered_address
     OR NEW.billing_address IS DISTINCT FROM OLD.billing_address
     OR NEW.contract_number IS DISTINCT FROM OLD.contract_number
     OR NEW.contract_start_date IS DISTINCT FROM OLD.contract_start_date
     OR NEW.contract_end_date IS DISTINCT FROM OLD.contract_end_date
     OR NEW.contract_status IS DISTINCT FROM OLD.contract_status
     OR NEW.contract_notes IS DISTINCT FROM OLD.contract_notes
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.updated_by IS DISTINCT FROM nullif(current_setting('app.auth_user_id', true), '')::UUID THEN
    RAISE EXCEPTION 'Only permitted organisation profile fields can be changed in tenant context';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_organisation_profile_update ON platform.organisations;
CREATE TRIGGER guard_organisation_profile_update
  BEFORE UPDATE ON platform.organisations
  FOR EACH ROW EXECUTE FUNCTION platform.guard_organisation_profile_update();

DROP POLICY IF EXISTS runtime_read_organisation_members ON platform.organisation_memberships;
CREATE POLICY runtime_read_organisation_members ON platform.organisation_memberships
  FOR SELECT TO ledgerix_runtime
  USING (organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID);

DROP POLICY IF EXISTS runtime_read_platform_audit_logs ON platform.audit_logs;
CREATE POLICY runtime_read_platform_audit_logs ON platform.audit_logs
  FOR SELECT TO ledgerix_runtime
  USING (current_setting('app.platform_admin', true) = 'true');

DROP POLICY IF EXISTS runtime_write_tenant_audit_logs ON platform.audit_logs;
CREATE POLICY runtime_write_tenant_audit_logs ON platform.audit_logs
  FOR INSERT TO ledgerix_runtime
  WITH CHECK (
    organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID
    AND actor_auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID
  );

-- Keep logos private. Only the trusted Edge Function uses the service key to
-- upload, replace, remove, or issue short-lived display links for these files.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      VALUES ('organisation-logos', 'organisation-logos', FALSE, 2097152,
        ARRAY['image/png', 'image/jpeg', 'image/webp']::text[])
      ON CONFLICT (id) DO UPDATE SET
        public = FALSE,
        file_size_limit = 2097152,
        allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]
    $q$;
  END IF;
END;
$$;
