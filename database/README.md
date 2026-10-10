# Ledgerix Database

Ledgerix runs on Supabase PostgreSQL and uses Supabase Edge Functions for API access.

## Apply database migrations

If the Ledgerix schema is not installed, apply `migrations/001_initial_schema.sql` first. Then apply `migrations/002_supabase_auth_and_api.sql` in the Supabase Dashboard **SQL Editor**. The second migration links Supabase Auth users to existing profiles, enables RLS on application tables, preserves unmatched counting entries, and adds an atomic ADMIN-only backup restore function.

The first migration is initial-only; do not re-run it when its tables and types already exist. Apply migration 002 once after migration 001.

The Edge Function accesses the database with its server-only Supabase secret key and checks each user's active profile and role. Browser requests do not query the database tables directly.
