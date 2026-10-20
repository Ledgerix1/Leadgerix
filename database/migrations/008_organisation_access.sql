-- Keep the organisation login username and the primary manager login ID in
-- sync, and track secure welcome/setup email delivery without storing links.

ALTER TABLE platform.organisations
  ADD COLUMN welcome_email_status TEXT NOT NULL DEFAULT 'NOT_SENT',
  ADD COLUMN welcome_email_last_attempt_at TIMESTAMPTZ,
  ADD COLUMN welcome_email_sent_at TIMESTAMPTZ,
  ADD CONSTRAINT organisations_welcome_email_status_check
    CHECK (welcome_email_status IN ('NOT_SENT', 'PENDING', 'SENT', 'FAILED'));

GRANT UPDATE (slug, welcome_email_status, welcome_email_last_attempt_at, welcome_email_sent_at)
  ON platform.organisations TO ledgerix_runtime;

CREATE OR REPLACE FUNCTION platform.enforce_primary_manager_username()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, platform
AS $$
DECLARE
  v_organisation_id UUID;
  v_organisation_username TEXT;
  v_manager_username TEXT;
BEGIN
  IF TG_TABLE_NAME = 'organisations' THEN
    v_organisation_id := NEW.id;
  ELSE
    IF TG_OP = 'INSERT' AND NOT NEW.is_primary_manager THEN
      RETURN NULL;
    ELSIF TG_OP = 'UPDATE' AND NOT OLD.is_primary_manager AND NOT NEW.is_primary_manager THEN
      RETURN NULL;
    END IF;
    v_organisation_id := NEW.organisation_id;
  END IF;

  SELECT slug INTO v_organisation_username
  FROM platform.organisations WHERE id = v_organisation_id;
  SELECT login_id INTO v_manager_username
  FROM platform.organisation_memberships
  WHERE organisation_id = v_organisation_id AND is_primary_manager
  LIMIT 1;

  IF v_manager_username IS NOT NULL AND v_manager_username IS DISTINCT FROM v_organisation_username THEN
    RAISE EXCEPTION 'Organisation username must equal its primary manager login username';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS enforce_primary_manager_username_on_organisation ON platform.organisations;
CREATE CONSTRAINT TRIGGER enforce_primary_manager_username_on_organisation
  AFTER INSERT OR UPDATE OF slug ON platform.organisations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION platform.enforce_primary_manager_username();

DROP TRIGGER IF EXISTS enforce_primary_manager_username_on_membership ON platform.organisation_memberships;
CREATE CONSTRAINT TRIGGER enforce_primary_manager_username_on_membership
  AFTER INSERT OR UPDATE OF organisation_id, login_id, is_primary_manager ON platform.organisation_memberships
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION platform.enforce_primary_manager_username();
