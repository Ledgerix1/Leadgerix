-- Keep organisation codes independent from account login IDs. Codes are stable
-- sign-in mappings; promoting or replacing the primary manager must not rename
-- a tenant or change the organisation's public code.

DROP TRIGGER IF EXISTS enforce_primary_manager_username_on_organisation ON platform.organisations;
DROP TRIGGER IF EXISTS enforce_primary_manager_username_on_membership ON platform.organisation_memberships;
DROP FUNCTION IF EXISTS platform.enforce_primary_manager_username();

-- This migration deliberately leaves existing organisation codes, manager
-- login IDs, Auth addresses, and tenant schema mappings unchanged.
