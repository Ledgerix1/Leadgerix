# Leadgerix Database

Leadgerix runs on Supabase PostgreSQL and uses Supabase Edge Functions for API access.

## Apply database migrations

If the Leadgerix schema is not installed, apply `migrations/001_initial_schema.sql` first. Then apply `migrations/002_supabase_auth_and_api.sql` in the Supabase Dashboard **SQL Editor**. The second migration links Supabase Auth users to existing profiles, enables RLS on application tables, preserves unmatched counting entries, and adds an atomic backup restore function for the trusted API.

The first migration is initial-only; do not re-run it when its tables and types already exist. Apply migration 002 once after migration 001.

Migration `013_public_request_user_history.sql` adds the authenticated ownership link and real status-transition history to the existing `public.public_requests` records. For an installation already brought through migration 012, apply only migration 013; do not rerun earlier migrations. Apply it before deploying the Edge Function that calls the new RPCs. Compare the live schema first if the hosted database was updated manually or is behind that version.

The Edge Function uses Supabase Auth and its server-only secret key for identity and Auth administration. Tenant SQL runs through a dedicated `ledgerix_runtime` Postgres role configured as `LEDGERIX_DATABASE_URL`; the browser never receives that connection string and does not query tenant tables directly. Tenant identity and role are resolved from the control-plane mapping and tenant-local user profile on every protected request.

For the multi-organisation rollout, see [MULTI_TENANT.md](MULTI_TENANT.md). Migration SQL is versioned and must be reviewed against the hosted catalog before an operator applies a pending version. Migration 005 must run only after the tenant-aware Edge Function is deployed and a verified backup exists. Migration 009 adds profile fields for platform and tenant accounts, private profile-picture storage, and the platform username-check rate limit; deploy it before the corresponding Edge Function and frontend release.
