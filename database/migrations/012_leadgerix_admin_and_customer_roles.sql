-- Keep the Leadgerix owner as the only company-wide administrator.
-- Customer organisations use MANAGER, USER, and VIEWER roles only.

DO $$
DECLARE
  v_admin_count INTEGER;
BEGIN
  SELECT count(*)::integer INTO v_admin_count FROM platform.platform_admins;
  IF v_admin_count > 1 THEN
    RAISE EXCEPTION 'Found % Leadgerix admin accounts; retain the owner account before applying migration 012', v_admin_count;
  END IF;
END;
$$;

-- Migration 004 installs this SECURITY DEFINER function for every new
-- organisation. Upgrade its existing hosted definition as well, so new
-- organisations cannot receive the retired customer ADMIN enum value.
DO $$
DECLARE
  v_definition TEXT;
  v_updated_definition TEXT;
  v_old_type_definition TEXT := 'CREATE TYPE %I.user_role AS ENUM (''ADMIN'', ''MANAGER'', ''USER'', ''VIEWER'')';
  v_new_type_definition TEXT := 'CREATE TYPE %I.user_role AS ENUM (''MANAGER'', ''USER'', ''VIEWER'')';
  v_old_users_table TEXT := '        auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL
      )
    $q$, v_schema);';
  v_new_users_table TEXT := '        auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL
      )
    $q$, v_schema);
    EXECUTE format(
      ''ALTER TABLE %I.users ADD CONSTRAINT users_role_no_admin_check CHECK (role::text <> ''''ADMIN'''')'',
      v_schema
    );';
BEGIN
  SELECT pg_get_functiondef('platform.provision_tenant_schema(text,uuid)'::regprocedure)
  INTO v_definition;
  v_updated_definition := replace(v_definition, v_old_type_definition, v_new_type_definition);
  IF position('users_role_no_admin_check' IN v_updated_definition) = 0 THEN
    v_updated_definition := replace(v_updated_definition, v_old_users_table, v_new_users_table);
  END IF;
  IF position('users_role_no_admin_check' IN v_updated_definition) = 0 THEN
    RAISE EXCEPTION 'Unable to add the customer role guard to platform.provision_tenant_schema';
  END IF;
  IF v_updated_definition IS DISTINCT FROM v_definition THEN
    EXECUTE v_updated_definition;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS platform_leadgerix_admin_singleton_idx
  ON platform.platform_admins ((true));

COMMENT ON TABLE platform.platform_admins IS
  'Single Leadgerix company-owner account. Customer organisations do not receive an ADMIN role.';

DO $$
DECLARE
  v_tenant RECORD;
  v_has_constraint BOOLEAN;
BEGIN
  FOR v_tenant IN
    SELECT n.nspname AS schema_name
    FROM pg_namespace n
    WHERE (n.nspname IN ('public', 'ledgerix') OR n.nspname ~ '^tenant_[a-z0-9_]{1,48}$')
      AND to_regclass(format('%I.users', n.nspname)) IS NOT NULL
  LOOP
    EXECUTE format(
      'UPDATE %I.users SET role = ''MANAGER'' WHERE role::text = ''ADMIN''',
      v_tenant.schema_name
    );

    SELECT EXISTS (
      SELECT 1
      FROM pg_constraint c
      WHERE c.conrelid = to_regclass(format('%I.users', v_tenant.schema_name))
        AND c.conname = 'users_role_no_admin_check'
    ) INTO v_has_constraint;

    IF NOT v_has_constraint THEN
      EXECUTE format(
        'ALTER TABLE %I.users ADD CONSTRAINT users_role_no_admin_check CHECK (role::text <> ''ADMIN'') NOT VALID',
        v_tenant.schema_name
      );
    END IF;

    EXECUTE format('ALTER TABLE %I.users VALIDATE CONSTRAINT users_role_no_admin_check', v_tenant.schema_name);
  END LOOP;
END;
$$;
