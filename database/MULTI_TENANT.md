# Multi-organisation tenancy

## Verified repository architecture

Leadgerix is a Vite/React single-page app. Supabase Auth issues the sign-in sessions, and `supabase/functions/ledgerix-api/index.ts` currently serves inventory operations with the Supabase Data API and a server-only key. An Express/Postgres backend also exists in the repository, but `render.yaml` deploys only the static Vite app and frontend code calls the Supabase Edge Function; that Express backend is not the production data path. The checked-in SQL defines the initial tenant tables without a schema qualifier, so PostgreSQL creates them in `public`; migration 002 adds Auth links and RLS. `public_requests` is a separate platform-wide feature.

The production database catalog and authenticated live application were not available for this change. The existing SQL files describe the expected schema, but operators must compare them with the live catalog before rollout. The live site could not be inspected through the available browser access, and no production login credentials were present in the current conversation.

## Tenant design

- `platform.organisations` is the control-plane registry. It stores the organisation status, provisioning state, validated slug, and server-generated schema name.
- `platform.organisation_memberships` maps each Supabase Auth UUID to one organisation and one tenant-local `users.id`. Role and account status continue to come from the tenant's `users` row.
- `platform.platform_admins` is the internal identity registry for the single Leadgerix owner account. `ADMIN` is reserved for that account. Customer organisations use only `MANAGER`, `USER`, and `VIEWER`; customer account roles cannot grant Leadgerix-wide access.
- New slugs use lowercase letters, digits, and dashes. The database schema name is derived as `tenant_<slug-with-underscores>`; client requests never supply schema names.
- Existing users keep the `loginId@ledgerix.invalid` Auth address. New organisations use `loginId+<slug>@ledgerix.invalid`; sign-in therefore asks for the organisation code, not a schema or database identifier.
- Tenant operations use `LEDGERIX_DATABASE_URL` from the Edge Function and a `ledgerix_runtime` database role. Requests resolve the organisation from the verified Auth UUID, set `search_path` and tenant context inside a transaction, and rely on tenant-specific RLS policies as a second check. The pooled connection's context is transaction-local.
- Leadgerix-managed legal, billing, contract, lifecycle, and provisioning data lives on the central organisation registry. The primary manager is an explicit flag on the organisation membership; a partial unique index allows no more than one. Tenant account APIs cannot change or delete that membership, and manager replacement is restricted to the Leadgerix Admin and recorded in the audit log.
- Organisation logos use the private `organisation-logos` Supabase Storage bucket. The Edge Function accepts only PNG, JPEG, or WebP content up to 2 MiB, validates the file signature and image dimensions, creates a unique object, updates the registry reference, and then cleans up the prior object. It returns short-lived signed display URLs.
- Platform activity combines central administrative audit events with bounded, paginated reads of each registered tenant's existing `activity_logs` table. It does not accept client-supplied schema names.
- Supabase Auth remains the identity provider. The database connection is used only by the trusted Edge Function; it is not exposed to the browser.

Supabase's Data API requires custom schemas to be added to a static exposed-schema list. That makes it unsuitable as the per-tenant query router for schemas created dynamically by this app. Supabase documents direct PostgreSQL connections from Edge Functions, which is the route used here. The runtime role is deliberately separate from `postgres` and has no schema-creation privilege; the `SECURITY DEFINER` provisioning function accepts only validated `tenant_...` names.

The runtime role is a trusted backend credential with access to tenant tables; it is never safe to expose to the browser. The RLS policies catch mismatched tenant routing inside the application. They do not protect the database from an attacker who has obtained the runtime credential and can set its transaction context directly, so keep this secret restricted and rotate it if exposure is suspected.

## Migrations and rollout

1. Take and verify a production backup. Compare the live catalog with migrations 001–003, including enum types, grants, RLS, views, triggers, functions, and the Auth foreign key. Do not assume the migration files are the live schema.
2. Create a strong password for `ledgerix_runtime` using the deployment secret manager. Apply `database/migrations/004_platform_tenants.sql` from a privileged migration connection. It creates the registry, backfills linked public users into the initial `ledgerix` organisation, enables runtime RLS, and installs the controlled schema provisioner. It does not move or drop tenant data.
3. Set the Edge Function secret `LEDGERIX_DATABASE_URL` to a Supabase transaction-pooler URL for `ledgerix_runtime`. Keep the password out of the repository, browser variables, shell history, and logs. Use `prepare: false` with the transaction pooler. Verify a runtime connection and the `/me` route before deploying the updated frontend.
4. Create the Leadgerix owner account as a confirmed Supabase Auth user. Then, in a privileged SQL session, insert only that Auth UUID into `platform.platform_admins`. This technical table stores the single Leadgerix Admin identity; it is not a customer organisation role. Migration 012 enforces one row and fails safely if multiple accounts are present. Do not expose a public signup path for this table.
5. Deploy the Edge Function and frontend. Verify legacy `public` tenant login and workflows before opening organisation creation. Create two disposable organisations in a non-production project and exercise direct API isolation, suspension, account deactivation, backup/restore, and tenant migrations.
6. After deployment checks pass, schedule `database/migrations/005_move_initial_tenant_to_ledgerix.sql` in a maintenance window. It transactionally moves the existing tenant tables and enum types to `ledgerix`, preserves UUIDs, relationships, indexes, triggers, and row data, then updates the registry. `public.public_requests` remains platform-wide. The application must be on the new tenant-aware Edge Function before this migration runs.
7. For later tenant data-model changes, add the next numbered SQL file to `database/tenant_migrations/` and update `platform.provision_tenant_schema` in the same database release so new organisations start at that version. Run `npm run migrate:tenants` explicitly with the privileged `LEDGERIX_MIGRATION_DATABASE_URL` in the deployment environment; it applies each version to all fully provisioned schemas and records progress per schema.

8. `database/migrations/006_organisation_administration.sql` adds legal and contract fields, primary-manager membership protection, tenant-safe profile updates, activity read policies, and the private logo bucket configuration when Supabase Storage is present. It is versioned and runs only through an explicitly reviewed migration process; the local database scripts apply it only to `ledgerix_dev` and `ledgerix_test`.
9. `database/migrations/007_subscriptions_notifications.sql` adds subscription entitlements, protects subscription fields from tenant edits, and adds recipient-scoped platform and tenant notifications. It is included in the local setup and test databases; it has not been applied to a hosted database.
10. `database/migrations/008_organisation_access.sql` tracks welcome-email delivery without storing access links and adds the initial primary-manager username check. `database/migrations/010_immutable_organisation_codes.sql` removes that coupling: an organisation code is its own stable sign-in mapping, so changing the primary manager no longer renames the code. The Leadgerix Admin code-change flow synchronizes synthetic Auth addresses while keeping account login IDs, internal organisation IDs, and tenant schemas intact. Both migrations are included in local setup and test databases; neither has been applied to a hosted database.
11. `database/migrations/009_user_profiles_and_username_checks.sql` adds personal profile columns, a private profile-picture bucket, and a per-Leadgerix-Admin username-check rate limit. Apply it before deploying the My Profile and username availability Edge Function routes. New tenant schemas receive these fields during provisioning. It is included in local setup and test databases; it has not been applied to a hosted database.
12. Organisation profile fields reuse the existing `name`, `slug`, contact, legal, contract, and private logo columns added in migrations 004, 006, and 007. The `slug` remains protected by its lowercase format check and unique constraint; code changes do not alter `schema_name`. Profile-picture operations use the private `organisation-logos` bucket and Leadgerix Admin endpoints for this dashboard.
13. `database/migrations/011_organisation_deactivation_timestamp.sql` adds `deactivated_at`, carries forward timestamps from earlier inactive rows, and keeps deactivation metadata protected from tenant-context profile edits. Deactivation records lifecycle state and audit history while preserving the organisation row and tenant data; no permanent-delete API is exposed.
14. `database/migrations/012_leadgerix_admin_and_customer_roles.sql` reserves `ADMIN` for the single Leadgerix owner account, converts existing customer `ADMIN` accounts to `MANAGER`, prevents future customer `ADMIN` assignments, and restricts the central owner identity to one row. Review the owner account rows before applying it; the migration stops if it finds more than one.
15. `database/migrations/013_public_request_user_history.sql` adds a verified Auth-user link to existing public enquiries and complaints, plus a private status-transition table. It backfills ownership only where an older request's tenant user ID maps to the initial Ledgerix membership; it does not invent old status events. For a hosted project already on migrations 001–012, apply only 013, then deploy the Edge Function and frontend. The status update RPC accepts changes only from an active Leadgerix Admin.

The SQL files are versioned migration artifacts. This repository does not apply them to a hosted Supabase project; compare the live catalog and apply only migrations that are still pending. Never rerun a migration that is already applied.

## Recovery

Tenant creation records `PENDING`/`PROVISIONING`, `ACTIVE`, or `FAILED`. Failed attempts retain a safe generic error and can be retried by submitting the same slug; a committed active organisation returns idempotently. Auth users created before a failed tenant write are deleted as compensation. If that cleanup itself fails, remove the orphan Auth account through the operator console after checking the membership registry.

For the initial schema move, the 005 file includes a transaction-wrapped rollback sequence. Run it only in maintenance mode and only after verifying `ledgerix` and `public` object ownership. Do not drop a tenant schema as a rollback shortcut. For a failed tenant provisioning attempt, preserve the registry row and retry; inspect the tenant migration version before any manual cleanup.

## Leadgerix Admin bootstrap

The single Leadgerix owner account must be created deliberately by an operator. Example after creating and confirming the Auth account:

```sql
INSERT INTO platform.platform_admins (auth_user_id, name)
SELECT id, 'Leadgerix Owner'
FROM auth.users
WHERE id = '<confirmed-auth-user-uuid>'
ON CONFLICT (auth_user_id) DO NOTHING;
```

Replace the UUID with the exact owner Auth identity created by the operator. Never use an organisation user ID here. Keep the Auth account and database session under the normal production access controls.

## Current product boundaries

- `ADMIN` is the single Leadgerix owner account and has company-wide dashboard access. Customer organisations use `MANAGER`, `USER`, and `VIEWER` only. Migration 012 converts legacy customer `ADMIN` rows to `MANAGER` and blocks them from being reassigned.
- Tenant login IDs are unique within each organisation. The organisation code disambiguates Auth addresses.
- Public complaints and enquiry queues are company-wide data and are visible only to the Leadgerix Admin.
- New organisation creation uses one username for the organisation and its automatically provisioned primary manager. A server-generated high-entropy initial password is passed directly to Supabase Auth and is never returned or persisted as plaintext. The welcome email sends a single-use setup/recovery link to the organisation's official contact email; password setup happens at `/reset-password`. The Leadgerix Admin can resend that message. Additional user recovery links remain one-time links and are never written to audit logs.
- New tenant schemas are provisioned at schema version 1. Future changes need a versioned migration applied to every registered tenant schema before provisioning is advanced.
- The automated cross-schema test uses the local `ledgerix_test` database and refuses other database names, non-loopback hosts, or unexpected database roles. It applies the numbered database migrations locally before running fixture-backed checks. The local Auth catalog shim does not implement Supabase Auth or JWT validation.

## Local PostgreSQL development and integration testing

The local setup is separate from Supabase and production. It uses PostgreSQL 17.11, matching the PostgreSQL 17.11 version recorded by the linked Supabase CLI metadata in this checkout. The migrations use `pgcrypto` and PostgreSQL enums, generated columns, RLS, and `SECURITY DEFINER` functions. No other extension is required by the checked-in migrations.

There is also an existing browser-only demo mode: `VITE_LOCAL_DB=true` is already set in the tracked `.env.localdb`, and `npm run dev:local` stores demo data in the browser's IndexedDB. That mode does not use PostgreSQL. The PostgreSQL setup below is for server-side schema development, migration verification, and database integration tests; the browser must continue to access data through an API rather than connect directly to PostgreSQL.

### Docker setup (recommended)

Required dependencies are Docker Engine, Docker Compose v2, and Node.js with the repository's installed dependencies. Docker is available in the development environment used for this change. No `psql` client is needed on the host.

Configure random credentials in an ignored file, then start the local-only PostgreSQL service:

```sh
npm run db:local:configure
npm run db:local:up
npm run db:local:ready
```

The service binds only to `127.0.0.1:5436` by default. The port is configurable with `LEDGERIX_LOCAL_POSTGRES_PORT` in `database/local/.env.local`. Its named Docker volume persists across `down`; stopping the service does not remove database files. PostgreSQL 17.11 creates two databases on first start:

- `ledgerix_dev` for local development and tenant-migration work.
- `ledgerix_test` for disposable integration-test fixtures.

The container creates a local migration owner, the restricted `ledgerix_runtime` login, and local compatibility roles named `anon`, `authenticated`, and `service_role`. The migration owner is a superuser inside this local container only. The runtime role has no superuser, database-creation, role-creation, or RLS-bypass privileges. It cannot create schemas directly; migration 004's validated `SECURITY DEFINER` provisioner does that. Do not use the local owner URL as an application runtime URL.

The migrations refer to Supabase's `auth.users`. The Docker initialization creates a minimal local `auth.users` table and the role names required by the repository SQL. This is only a catalog/FK compatibility shim; it is not a local Supabase Auth server and does not verify JWTs, create Auth users through the API, or exercise the Edge Function over HTTP.

### Environment variables

`npm run db:local:configure` creates `database/local/.env.local` with two random 32-byte passwords and mode `0600`. That file is ignored by Git. `database/local/.env.example` contains placeholders only. These variables are separate from the frontend `.env.example`, the root `.env`, and all Supabase deployment secrets.

The local file defines:

| Variable | Purpose |
| --- | --- |
| `LEDGERIX_LOCAL_POSTGRES_PORT` | Loopback host port for Docker PostgreSQL (default `5436`). |
| `LEDGERIX_LOCAL_POSTGRES_PASSWORD` | Local-only migration-owner password. |
| `LEDGERIX_LOCAL_RUNTIME_PASSWORD` | Local-only restricted runtime password. |
| `LEDGERIX_LOCAL_DATABASE_URL` | Migration-owner connection to `ledgerix_dev`. |
| `LEDGERIX_LOCAL_RUNTIME_DATABASE_URL` | Runtime-role connection to `ledgerix_dev`. |
| `LEDGERIX_LOCAL_MIGRATION_DATABASE_URL` | Privileged URL for the tenant migration runner in local mode. |
| `LEDGERIX_TEST_DATABASE_URL` | Migration-owner connection to `ledgerix_test`. |
| `LEDGERIX_TEST_RUNTIME_DATABASE_URL` | Restricted runtime connection to `ledgerix_test`. |
| `LEDGERIX_ALLOW_TEST_DB` | Explicit integration-test opt-in; must be `true`. |
| `LEDGERIX_CONFIRM_TEST_DB_RESET` | Must be set to exactly `ledgerix_test` for the explicit reset command. |

The test and setup scripts validate the URL protocol, loopback hostname, configured port, exact database name, and expected role before connecting. They never fall back to `DATABASE_URL`, `LEDGERIX_DATABASE_URL`, or `LEDGERIX_MIGRATION_DATABASE_URL`. Connection strings and passwords are not logged. If changing the port, update the port in all local URLs too.

### Migration sequence and setup

`npm run db:local:setup` applies the repository migrations in numeric order, 001 through 013, against `ledgerix_dev`. `npm run db:test:setup` applies the same migrations only to `ledgerix_test`. The setup runner checks for partial or untracked Leadgerix objects, records local migration state, and verifies that `005_move_initial_tenant_to_ledgerix.sql` moved the initial five tenant tables and their enum types into `ledgerix`, while leaving `public.public_requests` in `public`. Local setup never applies migrations to a hosted database.

The existing provisioner in migration 004 is then used to create the two random test tenant schemas. No replacement tenant schema is used. To run later tenant-specific migrations on the persistent local development database, use `npm run migrate:tenants:local`; the production/operator `npm run migrate:tenants` remains a separate command and reads only the operator's root `.env` configuration.

### Run the integration checks

```sh
npm run db:test:setup
npm run test:tenant-isolation
npm run test:public-request-history:db
```

`test:tenant-isolation` first ensures the isolated test schema is migrated. The Node test then connects with the owner and restricted runtime roles, creates two random organizations through `platform.provision_tenant_schema`, inserts manager, part, location, count, and activity fixtures, and removes only its own schemas and rows in a cleanup hook. It verifies migration output, tenant registry/version state, schema structure, duplicate slug and invalid schema handling, provisioner retry behavior, UUID-to-membership tenant routing, RLS reads and writes, platform table privileges, and reuse of a pooled PostgreSQL connection across two transaction-local tenant contexts. Test failures return a nonzero command status. Missing configuration is a failure with setup instructions, not a skipped test.

The database assertions exercise the actual migration provisioner, shared organisation-to-schema identity helper, and PostgreSQL tenant context/RLS used by the Edge Function. The local Auth shim has no Supabase Auth API, so this environment cannot test JWT verification, authenticated HTTP requests to the Edge Function, Supabase Auth manager-account creation, or email/password flows. Those require a separate local Supabase stack and should be tested before production rollout. The cross-schema tests make no claim that direct SQL alone verifies those HTTP authorization boundaries.

### Non-Docker PostgreSQL option

Install PostgreSQL 17.11 (or another PostgreSQL 17 minor compatible with the Supabase project) and bind it to loopback only. Use a dedicated local cluster or instance, not a shared or hosted database. As a local PostgreSQL administrator, create the database owner and runtime roles with local passwords, then create both databases:

```sql
CREATE ROLE ledgerix_local_owner LOGIN SUPERUSER;
CREATE ROLE ledgerix_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE DATABASE ledgerix_dev OWNER ledgerix_local_owner;
CREATE DATABASE ledgerix_test OWNER ledgerix_local_owner;
```

Set the two login passwords interactively with `\password ledgerix_local_owner` and `\password ledgerix_runtime`. In each database, run `database/local/init/auth-compat.sql` as a local administrator. Then configure `database/local/.env.local` using the example, set URLs to `127.0.0.1` and the chosen loopback port, and run `npm run db:local:setup` and `npm run db:test:setup`. Keep the local owner credential out of application runtime configuration.

### Stop, inspect, and reset

```sh
npm run db:local:down
npm run db:local:logs
LEDGERIX_CONFIRM_TEST_DB_RESET=ledgerix_test npm run db:test:reset
```

The down command stops the service and preserves its named volume. The reset command requires the explicit confirmation value, validates a loopback connection to exactly `ledgerix_test` as `ledgerix_local_owner`, then drops and recreates only that database and reapplies the local migrations. It does not reset `ledgerix_dev`. Do not add `docker compose down --volumes` to normal cleanup.

### Troubleshooting and production isolation

- If `db:local:ready` reports no response, check Docker is running, then inspect `npm run db:local:logs` and confirm the selected port is not already occupied.
- If the application reports password authentication failure, rerun `npm run db:local:configure` only after moving the existing ignored `.env.local` aside yourself; the configure command will not overwrite it. If the Docker volume was initialized with a different password, either use the existing local credentials or explicitly reset only the local test environment.
- If migration setup reports existing Leadgerix objects without a migration marker, it stops rather than altering the database. Inspect the selected local database; for the disposable test database only, use the explicit reset command above.
- If Docker is unavailable, follow the non-Docker setup and keep PostgreSQL bound to loopback.
- Production-looking or remote URLs fail validation because all local setup, migration, reset, and integration-test entry points accept only loopback hosts and exact local database names. The scripts select dedicated local variables and never load the production operator migration URL in local mode. Keep Supabase Edge Function secrets and production credentials out of `database/local/.env.local`.
