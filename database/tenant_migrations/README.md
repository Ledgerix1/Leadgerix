# Tenant migration files

The provisioning function in migration 004 creates schema version 1. Add later, forward-only tenant migrations here as `002_short_description.sql`, `003_short_description.sql`, and so on.

Files run in numeric order by `npm run migrate:tenants`. They execute inside a transaction with `search_path` set from the validated organisation registry. Write SQL against the current tenant schema using unqualified tenant table names; use fully qualified `platform.*` only for shared control-plane objects. Include any required indexes, constraints, RLS policies, grants to `ledgerix_runtime`, and safe defaults in the migration.

The runner applies each migration and records `platform.tenant_migrations` plus `organisations.schema_version` atomically. A failed migration rolls back that tenant's transaction and stops the rollout. Fix the migration and rerun it after inspecting the affected schema. New tenant schemas must receive the newest migration logic in `platform.provision_tenant_schema` as part of the same database release so they start at the latest version.

Run this command only with a privileged `LEDGERIX_MIGRATION_DATABASE_URL` held by the deploy operator. Never configure that URL in the Edge Function or frontend.
