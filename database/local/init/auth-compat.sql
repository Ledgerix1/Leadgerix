-- Minimal local stand-in for the Supabase Auth catalog dependency.
-- This does not implement Supabase Auth or authenticate application requests.
CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION ledgerix_local_owner;

CREATE TABLE IF NOT EXISTS auth.users (
  id UUID PRIMARY KEY,
  email TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

REVOKE ALL ON SCHEMA auth FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA auth TO service_role;
