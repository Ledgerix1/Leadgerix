-- Additive control plane for schema-per-organisation tenancy.
-- Existing business tables remain in public during the staged rollout.

CREATE SCHEMA IF NOT EXISTS platform;

CREATE TABLE IF NOT EXISTS platform.organisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 160),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  schema_name TEXT NOT NULL UNIQUE CHECK (schema_name ~ '^tenant_[a-z0-9_]{1,48}$' OR schema_name = 'public' OR schema_name = 'ledgerix'),
  contact_person TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE')),
  provisioning_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (provisioning_status IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED')),
  provisioning_error TEXT,
  schema_version INTEGER NOT NULL DEFAULT 0 CHECK (schema_version >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS organisations_status_idx ON platform.organisations(status, provisioning_status);

CREATE TABLE IF NOT EXISTS platform.organisation_memberships (
  auth_user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organisation_id UUID NOT NULL REFERENCES platform.organisations(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL,
  login_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organisation_id, user_id),
  UNIQUE (organisation_id, login_id)
);

CREATE INDEX IF NOT EXISTS organisation_memberships_org_idx
  ON platform.organisation_memberships(organisation_id, login_id);

CREATE TABLE IF NOT EXISTS platform.platform_admins (
  auth_user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  organisation_id UUID REFERENCES platform.organisations(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  description TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS platform_audit_logs_created_idx ON platform.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS platform_audit_logs_org_idx ON platform.audit_logs(organisation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS platform.tenant_migrations (
  schema_name TEXT NOT NULL,
  version INTEGER NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (schema_name, version)
);

-- The current tenant's actual schema is public. Keep it there until the
-- separately reviewed 005 migration is scheduled with the new API release.
INSERT INTO platform.organisations
  (id, name, slug, schema_name, status, provisioning_status, schema_version)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'Ledgerix', 'ledgerix', 'public', 'ACTIVE', 'ACTIVE', 1)
ON CONFLICT (slug) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM platform.organisations
    WHERE id='00000000-0000-4000-8000-000000000001'
      AND slug='ledgerix' AND schema_name='public'
      AND status='ACTIVE' AND provisioning_status='ACTIVE'
  ) THEN
    RAISE EXCEPTION 'The initial Ledgerix tenant registry entry conflicts with an existing row';
  END IF;
END;
$$;

INSERT INTO platform.tenant_migrations(schema_name, version)
VALUES ('public', 1)
ON CONFLICT DO NOTHING;

INSERT INTO platform.organisation_memberships (auth_user_id, organisation_id, user_id, login_id)
SELECT u.auth_user_id, o.id, u.id, lower(u.login_id)
FROM public.users AS u
JOIN platform.organisations AS o ON o.slug = 'ledgerix'
WHERE u.auth_user_id IS NOT NULL
ON CONFLICT (auth_user_id) DO NOTHING;

-- Database access for the Edge Function uses a dedicated, non-owner runtime role.
-- Create this role once from a privileged migration session; do not connect the
-- application using postgres or another BYPASSRLS role.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledgerix_runtime') THEN
    CREATE ROLE ledgerix_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END;
$$;

GRANT USAGE ON SCHEMA platform, public TO ledgerix_runtime;
GRANT SELECT ON platform.organisations, platform.organisation_memberships,
  platform.platform_admins, platform.tenant_migrations TO ledgerix_runtime;
GRANT SELECT, INSERT ON platform.audit_logs TO ledgerix_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA platform TO ledgerix_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.users, public.parts, public.locations,
  public.counting_records, public.activity_logs TO ledgerix_runtime;

ALTER TABLE platform.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.organisation_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.tenant_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.counting_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ledgerix_runtime_users ON public.users;
CREATE POLICY ledgerix_runtime_users ON public.users TO ledgerix_runtime
  USING (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001')
  WITH CHECK (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001');
DROP POLICY IF EXISTS ledgerix_runtime_parts ON public.parts;
CREATE POLICY ledgerix_runtime_parts ON public.parts TO ledgerix_runtime
  USING (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001')
  WITH CHECK (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001');
DROP POLICY IF EXISTS ledgerix_runtime_locations ON public.locations;
CREATE POLICY ledgerix_runtime_locations ON public.locations TO ledgerix_runtime
  USING (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001')
  WITH CHECK (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001');
DROP POLICY IF EXISTS ledgerix_runtime_records ON public.counting_records;
CREATE POLICY ledgerix_runtime_records ON public.counting_records TO ledgerix_runtime
  USING (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001')
  WITH CHECK (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001');
DROP POLICY IF EXISTS ledgerix_runtime_activity ON public.activity_logs;
CREATE POLICY ledgerix_runtime_activity ON public.activity_logs TO ledgerix_runtime
  USING (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001')
  WITH CHECK (current_setting('app.organisation_id', true) = '00000000-0000-4000-8000-000000000001');

DROP POLICY IF EXISTS runtime_read_organisations ON platform.organisations;
CREATE POLICY runtime_read_organisations ON platform.organisations
  FOR SELECT TO ledgerix_runtime
  USING (current_setting('app.platform_admin', true) = 'true'
    OR id = nullif(current_setting('app.organisation_id', true), '')::UUID);

DROP POLICY IF EXISTS runtime_read_memberships ON platform.organisation_memberships;
CREATE POLICY runtime_read_memberships ON platform.organisation_memberships
  FOR SELECT TO ledgerix_runtime
  USING (auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID
    OR current_setting('app.platform_admin', true) = 'true');

DROP POLICY IF EXISTS runtime_read_platform_admins ON platform.platform_admins;
CREATE POLICY runtime_read_platform_admins ON platform.platform_admins
  FOR SELECT TO ledgerix_runtime
  USING (auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID);

DROP POLICY IF EXISTS runtime_write_audit_logs ON platform.audit_logs;
CREATE POLICY runtime_write_audit_logs ON platform.audit_logs
  FOR INSERT TO ledgerix_runtime
  WITH CHECK (current_setting('app.platform_admin', true) = 'true');

DROP POLICY IF EXISTS runtime_read_tenant_migrations ON platform.tenant_migrations;
CREATE POLICY runtime_read_tenant_migrations ON platform.tenant_migrations
  FOR SELECT TO ledgerix_runtime
  USING (current_setting('app.platform_admin', true) = 'true');

-- Provisioning stays inside a controlled SECURITY DEFINER function. The caller
-- cannot choose SQL identifiers outside the validated tenant_ namespace.
CREATE OR REPLACE FUNCTION platform.provision_tenant_schema(p_schema_name TEXT, p_organisation_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
DECLARE
  v_schema TEXT := p_schema_name;
BEGIN
  IF v_schema !~ '^tenant_[a-z0-9_]{1,48}$' THEN
    RAISE EXCEPTION 'Invalid tenant schema name';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.organisations WHERE id=p_organisation_id AND schema_name=v_schema) THEN
    RAISE EXCEPTION 'Tenant registry entry does not match schema';
  END IF;

  IF to_regnamespace(v_schema) IS NULL THEN
    EXECUTE format('CREATE SCHEMA %I', v_schema);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM platform.tenant_migrations
    WHERE schema_name = v_schema AND version = 1
  ) THEN
    IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=v_schema AND t.typname='user_role') THEN
      EXECUTE format('CREATE TYPE %I.user_role AS ENUM (''MANAGER'', ''USER'', ''VIEWER'')', v_schema);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=v_schema AND t.typname='record_status') THEN
      EXECUTE format('CREATE TYPE %I.record_status AS ENUM (''ACTIVE'', ''INACTIVE'')', v_schema);
    END IF;

    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        login_id TEXT NOT NULL UNIQUE,
        password_hash TEXT,
        role %1$I.user_role NOT NULL DEFAULT 'USER',
        status %1$I.record_status NOT NULL DEFAULT 'ACTIVE',
        phone_number TEXT CHECK (phone_number IS NULL OR length(phone_number) <= 40),
        address TEXT CHECK (address IS NULL OR length(address) <= 1000),
        designation TEXT CHECK (designation IS NULL OR length(designation) <= 120),
        profile_picture_object_path TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_login_at TIMESTAMPTZ,
        auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL
      )
    $q$, v_schema);
    EXECUTE format(
      'ALTER TABLE %I.users ADD CONSTRAINT users_role_no_admin_check CHECK (role::text <> ''ADMIN'')',
      v_schema
    );
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.parts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        part_number TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL,
        unit_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
        status %1$I.record_status NOT NULL DEFAULT 'ACTIVE',
        created_by UUID REFERENCES %1$I.users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    $q$, v_schema);
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.locations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        status %1$I.record_status NOT NULL DEFAULT 'ACTIVE',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    $q$, v_schema);
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.counting_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        part_id UUID REFERENCES %1$I.parts(id) ON DELETE RESTRICT,
        location_id UUID NOT NULL REFERENCES %1$I.locations(id) ON DELETE RESTRICT,
        quantity NUMERIC(14,3) NOT NULL CHECK (quantity >= 0),
        unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
        total_value NUMERIC(16,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
        remarks TEXT NOT NULL DEFAULT '',
        counted_by UUID NOT NULL REFERENCES %1$I.users(id) ON DELETE RESTRICT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        part_number TEXT NOT NULL,
        part_description TEXT NOT NULL,
        counted_by_name TEXT NOT NULL
      )
    $q$, v_schema);
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.activity_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES %1$I.users(id) ON DELETE SET NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id UUID,
        description TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    $q$, v_schema);

    EXECUTE format('CREATE INDEX IF NOT EXISTS parts_description_search_idx ON %I.parts USING GIN (to_tsvector(''simple'', description))', v_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS locations_name_search_idx ON %I.locations USING GIN (to_tsvector(''simple'', name))', v_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS counting_records_part_idx ON %I.counting_records(part_id)', v_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS counting_records_location_idx ON %I.counting_records(location_id)', v_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS counting_records_counted_by_idx ON %I.counting_records(counted_by)', v_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS counting_records_created_at_idx ON %I.counting_records(created_at DESC)', v_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS activity_logs_created_at_idx ON %I.activity_logs(created_at DESC)', v_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS activity_logs_user_idx ON %I.activity_logs(user_id)', v_schema);

    EXECUTE format('CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON %I.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', v_schema);
    EXECUTE format('CREATE TRIGGER parts_set_updated_at BEFORE UPDATE ON %I.parts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', v_schema);
    EXECUTE format('CREATE TRIGGER locations_set_updated_at BEFORE UPDATE ON %I.locations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', v_schema);
    EXECUTE format('CREATE TRIGGER counting_records_set_updated_at BEFORE UPDATE ON %I.counting_records FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', v_schema);

    EXECUTE format('ALTER TABLE %I.users ENABLE ROW LEVEL SECURITY', v_schema);
    EXECUTE format('ALTER TABLE %I.parts ENABLE ROW LEVEL SECURITY', v_schema);
    EXECUTE format('ALTER TABLE %I.locations ENABLE ROW LEVEL SECURITY', v_schema);
    EXECUTE format('ALTER TABLE %I.counting_records ENABLE ROW LEVEL SECURITY', v_schema);
    EXECUTE format('ALTER TABLE %I.activity_logs ENABLE ROW LEVEL SECURITY', v_schema);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO ledgerix_runtime', v_schema);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO ledgerix_runtime', v_schema);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO ledgerix_runtime', v_schema);

    EXECUTE format('CREATE POLICY tenant_context_users ON %I.users TO ledgerix_runtime USING (current_setting(''app.organisation_id'', true) = %L) WITH CHECK (current_setting(''app.organisation_id'', true) = %L)', v_schema, p_organisation_id::TEXT, p_organisation_id::TEXT);
    EXECUTE format('CREATE POLICY tenant_context_parts ON %I.parts TO ledgerix_runtime USING (current_setting(''app.organisation_id'', true) = %L) WITH CHECK (current_setting(''app.organisation_id'', true) = %L)', v_schema, p_organisation_id::TEXT, p_organisation_id::TEXT);
    EXECUTE format('CREATE POLICY tenant_context_locations ON %I.locations TO ledgerix_runtime USING (current_setting(''app.organisation_id'', true) = %L) WITH CHECK (current_setting(''app.organisation_id'', true) = %L)', v_schema, p_organisation_id::TEXT, p_organisation_id::TEXT);
    EXECUTE format('CREATE POLICY tenant_context_records ON %I.counting_records TO ledgerix_runtime USING (current_setting(''app.organisation_id'', true) = %L) WITH CHECK (current_setting(''app.organisation_id'', true) = %L)', v_schema, p_organisation_id::TEXT, p_organisation_id::TEXT);
    EXECUTE format('CREATE POLICY tenant_context_activity ON %I.activity_logs TO ledgerix_runtime USING (current_setting(''app.organisation_id'', true) = %L) WITH CHECK (current_setting(''app.organisation_id'', true) = %L)', v_schema, p_organisation_id::TEXT, p_organisation_id::TEXT);

    INSERT INTO platform.tenant_migrations(schema_name, version) VALUES (v_schema, 1)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN 1;
END;
$$;

REVOKE ALL ON FUNCTION platform.provision_tenant_schema(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION platform.provision_tenant_schema(TEXT, UUID) TO ledgerix_runtime;

-- Runtime writes to control-plane tables are gated by an authenticated platform
-- context, and are performed only from the Edge Function after Auth checks.
GRANT INSERT (name, slug, schema_name, contact_person, contact_email, contact_phone, status, provisioning_status)
  ON platform.organisations TO ledgerix_runtime;
GRANT UPDATE (name, contact_person, contact_email, contact_phone, status, provisioning_status,
  provisioning_error, schema_version, updated_at) ON platform.organisations TO ledgerix_runtime;
GRANT INSERT (auth_user_id, organisation_id, user_id, login_id)
  ON platform.organisation_memberships TO ledgerix_runtime;
GRANT UPDATE (login_id) ON platform.organisation_memberships TO ledgerix_runtime;

DROP POLICY IF EXISTS runtime_admin_organisations ON platform.organisations;
CREATE POLICY runtime_admin_organisations ON platform.organisations
  FOR ALL TO ledgerix_runtime
  USING (current_setting('app.platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.platform_admin', true) = 'true');

DROP POLICY IF EXISTS runtime_admin_memberships ON platform.organisation_memberships;
CREATE POLICY runtime_admin_memberships ON platform.organisation_memberships
  FOR ALL TO ledgerix_runtime
  USING (current_setting('app.platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.platform_admin', true) = 'true');

DROP POLICY IF EXISTS runtime_tenant_membership_insert ON platform.organisation_memberships;
CREATE POLICY runtime_tenant_membership_insert ON platform.organisation_memberships
  FOR INSERT TO ledgerix_runtime
  WITH CHECK (
    organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID
    AND auth_user_id = nullif(current_setting('app.provisioned_auth_user_id', true), '')::UUID
  );

DROP POLICY IF EXISTS runtime_tenant_membership_update ON platform.organisation_memberships;
CREATE POLICY runtime_tenant_membership_update ON platform.organisation_memberships
  FOR UPDATE TO ledgerix_runtime
  USING (organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID)
  WITH CHECK (organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID);

DROP POLICY IF EXISTS runtime_admin_platform_admins ON platform.platform_admins;
CREATE POLICY runtime_admin_platform_admins ON platform.platform_admins
  FOR ALL TO ledgerix_runtime
  USING (current_setting('app.platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.platform_admin', true) = 'true');
