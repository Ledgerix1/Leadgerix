-- Personal profile fields and private profile-picture storage for every account.
-- Username checks are rate-limited per authenticated platform administrator.

ALTER TABLE platform.platform_admins
  ADD COLUMN IF NOT EXISTS phone_number TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS designation TEXT,
  ADD COLUMN IF NOT EXISTS profile_picture_object_path TEXT;

ALTER TABLE platform.platform_admins
  ADD CONSTRAINT platform_admins_profile_lengths_check CHECK (
    (phone_number IS NULL OR length(phone_number) <= 40) AND
    (address IS NULL OR length(address) <= 1000) AND
    (designation IS NULL OR length(designation) <= 120)
  );

GRANT UPDATE (name, phone_number, address, designation, profile_picture_object_path, updated_at)
  ON platform.platform_admins TO ledgerix_runtime;

CREATE TABLE IF NOT EXISTS platform.username_availability_limits (
  auth_user_id UUID PRIMARY KEY REFERENCES platform.platform_admins(auth_user_id) ON DELETE CASCADE,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  check_count INTEGER NOT NULL DEFAULT 0 CHECK (check_count >= 0)
);

ALTER TABLE platform.username_availability_limits ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON platform.username_availability_limits TO ledgerix_runtime;
DROP POLICY IF EXISTS runtime_admin_username_availability_limits ON platform.username_availability_limits;
CREATE POLICY runtime_admin_username_availability_limits ON platform.username_availability_limits
  FOR ALL TO ledgerix_runtime
  USING (
    current_setting('app.platform_admin', true) = 'true' AND
    auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID
  )
  WITH CHECK (
    current_setting('app.platform_admin', true) = 'true' AND
    auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID
  );

DO $$
DECLARE
  tenant RECORD;
BEGIN
  FOR tenant IN
    SELECT schema_name FROM platform.organisations
    WHERE schema_name ~ '^(public|ledgerix|tenant_[a-z0-9_]{1,48})$'
  LOOP
    IF to_regclass(format('%I.users', tenant.schema_name)) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format($sql$
      ALTER TABLE %1$I.users
        ADD COLUMN IF NOT EXISTS phone_number TEXT,
        ADD COLUMN IF NOT EXISTS address TEXT,
        ADD COLUMN IF NOT EXISTS designation TEXT,
        ADD COLUMN IF NOT EXISTS profile_picture_object_path TEXT
    $sql$, tenant.schema_name);
    EXECUTE format($sql$
      DO $constraint$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_profile_lengths_check'
          AND conrelid = %1$L::regclass) THEN
          ALTER TABLE %2$I.users ADD CONSTRAINT users_profile_lengths_check CHECK (
            (phone_number IS NULL OR length(phone_number) <= 40) AND
            (address IS NULL OR length(address) <= 1000) AND
            (designation IS NULL OR length(designation) <= 120)
          );
        END IF;
      END;
      $constraint$
    $sql$, tenant.schema_name || '.users', tenant.schema_name);
  END LOOP;
END;
$$;

-- New tenant schemas receive the same personal profile columns during provisioning.
CREATE OR REPLACE FUNCTION platform.add_tenant_profile_columns(p_schema_name TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
BEGIN
  IF p_schema_name !~ '^tenant_[a-z0-9_]{1,48}$' OR
    current_setting('app.platform_admin', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Invalid tenant schema name';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.organisations WHERE schema_name=p_schema_name) THEN
    RAISE EXCEPTION 'Tenant schema is not registered';
  END IF;
  EXECUTE format($sql$
    ALTER TABLE %1$I.users
      ADD COLUMN IF NOT EXISTS phone_number TEXT,
      ADD COLUMN IF NOT EXISTS address TEXT,
      ADD COLUMN IF NOT EXISTS designation TEXT,
      ADD COLUMN IF NOT EXISTS profile_picture_object_path TEXT
  $sql$, p_schema_name);
  EXECUTE format($sql$
    DO $constraint$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_profile_lengths_check'
        AND conrelid = %1$L::regclass) THEN
        ALTER TABLE %2$I.users ADD CONSTRAINT users_profile_lengths_check CHECK (
          (phone_number IS NULL OR length(phone_number) <= 40) AND
          (address IS NULL OR length(address) <= 1000) AND
          (designation IS NULL OR length(designation) <= 120)
        );
      END IF;
    END;
    $constraint$
  $sql$, p_schema_name || '.users', p_schema_name);
END;
$$;

REVOKE ALL ON FUNCTION platform.add_tenant_profile_columns(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION platform.add_tenant_profile_columns(TEXT) TO ledgerix_runtime;

-- The bucket stays private. Only the authenticated Edge Function uses the
-- service key after deriving the user's own object path from the verified token.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    EXECUTE $sql$
      INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      VALUES ('profile-pictures', 'profile-pictures', FALSE, 2097152,
        ARRAY['image/png', 'image/jpeg', 'image/webp']::text[])
      ON CONFLICT (id) DO UPDATE SET
        public = FALSE,
        file_size_limit = 2097152,
        allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]
    $sql$;
  END IF;
END;
$$;
