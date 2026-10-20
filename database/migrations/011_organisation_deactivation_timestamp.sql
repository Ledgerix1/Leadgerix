-- Record deactivation separately from permanent deletion metadata.
ALTER TABLE platform.organisations
  ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;

-- Preserve timestamps written by the earlier inactive-status workflow.
UPDATE platform.organisations
SET deactivated_at = deleted_at
WHERE status = 'INACTIVE' AND deactivated_at IS NULL AND deleted_at IS NOT NULL;

GRANT UPDATE (deactivated_at) ON platform.organisations TO ledgerix_runtime;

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
     OR NEW.subscription_plan_id IS DISTINCT FROM OLD.subscription_plan_id
     OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
     OR NEW.subscription_entitlements IS DISTINCT FROM OLD.subscription_entitlements
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
     OR NEW.deactivated_at IS DISTINCT FROM OLD.deactivated_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.updated_by IS DISTINCT FROM nullif(current_setting('app.auth_user_id', true), '')::UUID THEN
    RAISE EXCEPTION 'Only permitted organisation profile fields can be changed in tenant context';
  END IF;
  RETURN NEW;
END;
$$;
