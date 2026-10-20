-- Persist the effective subscription choice and recipient-scoped in-app alerts.
-- Local setup/test scripts apply this migration; production remains untouched.

ALTER TABLE platform.organisations
  ADD COLUMN subscription_plan_id TEXT NOT NULL DEFAULT 'silver',
  ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN subscription_entitlements JSONB,
  ADD COLUMN logo_sha256 TEXT,
  ADD CONSTRAINT organisations_subscription_plan_check
    CHECK (subscription_plan_id IN ('silver', 'gold', 'platinum', 'custom')),
  ADD CONSTRAINT organisations_subscription_status_check
    CHECK (subscription_status IN ('ACTIVE', 'TRIAL', 'SUSPENDED', 'EXPIRED', 'CANCELLED')),
  ADD CONSTRAINT organisations_custom_entitlements_check
    CHECK (
      (subscription_plan_id = 'custom' AND
        subscription_entitlements IS NOT NULL AND
        jsonb_typeof(subscription_entitlements) = 'object' AND
        coalesce((subscription_entitlements->>'managers') ~ '^(0|[1-9][0-9]*)$', false) AND
        coalesce((subscription_entitlements->>'users') ~ '^(0|[1-9][0-9]*)$', false) AND
        coalesce((subscription_entitlements->>'viewers') ~ '^(0|[1-9][0-9]*)$', false) AND
        coalesce((subscription_entitlements->>'listings') ~ '^(0|[1-9][0-9]*)$', false)) OR
      (subscription_plan_id <> 'custom' AND subscription_entitlements IS NULL)
    ),
  ADD CONSTRAINT organisations_logo_sha256_check
    CHECK (logo_sha256 IS NULL OR logo_sha256 ~ '^[0-9a-f]{64}$');

-- Recover only creators that are proven by the original creation audit event.
-- Rows without a reliable Leadgerix Admin actor stay unresolved (NULL).
WITH creator_events AS (
  SELECT DISTINCT ON (a.organisation_id)
    a.organisation_id, a.actor_auth_user_id
  FROM platform.audit_logs a
  JOIN platform.platform_admins p ON p.auth_user_id = a.actor_auth_user_id
  WHERE a.action = 'ORGANISATION_CREATED'
    AND a.organisation_id IS NOT NULL
  ORDER BY a.organisation_id, a.created_at, a.id
)
UPDATE platform.organisations o
SET created_by = c.actor_auth_user_id
FROM creator_events c
WHERE o.id = c.organisation_id AND o.created_by IS NULL;

GRANT INSERT (
  subscription_plan_id, subscription_status, subscription_entitlements
) ON platform.organisations TO ledgerix_runtime;
GRANT UPDATE (
  subscription_plan_id, subscription_status, subscription_entitlements, logo_sha256
) ON platform.organisations TO ledgerix_runtime;

-- The tenant-scoped profile update trigger must keep the new subscription
-- entitlement columns writable only from an authorised Leadgerix Admin context.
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
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.updated_by IS DISTINCT FROM nullif(current_setting('app.auth_user_id', true), '')::UUID THEN
    RAISE EXCEPTION 'Only permitted organisation profile fields can be changed in tenant context';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE platform.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_auth_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_scope TEXT NOT NULL CHECK (recipient_scope IN ('PLATFORM', 'TENANT')),
  organisation_id UUID REFERENCES platform.organisations(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 1000),
  entity_type TEXT,
  entity_id UUID,
  link TEXT CHECK (link IS NULL OR link = '/admin/organisations'),
  event_key TEXT NOT NULL CHECK (length(event_key) BETWEEN 1 AND 128),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  CONSTRAINT notifications_scope_organisation_check
    CHECK (recipient_scope <> 'TENANT' OR organisation_id IS NOT NULL),
  CONSTRAINT notifications_event_key_unique UNIQUE (recipient_auth_user_id, event_key)
);

CREATE INDEX platform_notifications_recipient_created_idx
  ON platform.notifications(recipient_auth_user_id, created_at DESC);
CREATE INDEX platform_notifications_unread_idx
  ON platform.notifications(recipient_auth_user_id, created_at DESC)
  WHERE read_at IS NULL;

ALTER TABLE platform.notifications ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON platform.notifications TO ledgerix_runtime;
GRANT UPDATE (read_at) ON platform.notifications TO ledgerix_runtime;

CREATE POLICY runtime_read_own_notifications ON platform.notifications
  FOR SELECT TO ledgerix_runtime
  USING (
    recipient_auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID
    AND (
      (recipient_scope = 'PLATFORM' AND current_setting('app.platform_admin', true) = 'true')
      OR (recipient_scope = 'TENANT' AND organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID)
    )
  );

-- Tenant managers may only create this event for the creator stored on their
-- own registry row. The notification carries no submitted recipient identity.
CREATE POLICY runtime_insert_creator_profile_notification ON platform.notifications
  FOR INSERT TO ledgerix_runtime
  WITH CHECK (
    recipient_scope = 'PLATFORM'
    AND type = 'ORGANISATION_PROFILE_UPDATED'
    AND title = 'Organisation Profile Updated'
    AND entity_type = 'ORGANISATION'
    AND entity_id = organisation_id
    AND link = '/admin/organisations'
    AND organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID
    AND EXISTS (
      SELECT 1 FROM platform.organisation_memberships m
      WHERE m.organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID
        AND m.auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID
    )
    AND recipient_auth_user_id = (
      SELECT o.created_by FROM platform.organisations o WHERE o.id = organisation_id
    )
  );

CREATE POLICY runtime_update_own_notification_read_state ON platform.notifications
  FOR UPDATE TO ledgerix_runtime
  USING (
    recipient_auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID
    AND (
      (recipient_scope = 'PLATFORM' AND current_setting('app.platform_admin', true) = 'true')
      OR (recipient_scope = 'TENANT' AND organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID)
    )
  )
  WITH CHECK (
    recipient_auth_user_id = nullif(current_setting('app.auth_user_id', true), '')::UUID
    AND (
      (recipient_scope = 'PLATFORM' AND current_setting('app.platform_admin', true) = 'true')
      OR (recipient_scope = 'TENANT' AND organisation_id = nullif(current_setting('app.organisation_id', true), '')::UUID)
    )
  );

COMMENT ON COLUMN platform.organisations.subscription_plan_id IS 'Authoritative plan identifier resolved against the shared subscriptionPlans.js configuration.';
COMMENT ON COLUMN platform.organisations.subscription_entitlements IS 'Validated custom account/listing quantities; runtime resolves these through the shared tier matcher.';
COMMENT ON TABLE platform.notifications IS 'Recipient-scoped in-app notifications, separate from activity and audit logs.';
COMMENT ON COLUMN platform.notifications.event_key IS 'Idempotency key unique per recipient to prevent duplicate delivery on retries.';
