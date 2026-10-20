#!/bin/sh
set -eu

psql --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --set=runtime_password="$LEDGERIX_LOCAL_RUNTIME_PASSWORD" <<'SQL'
SELECT format(
  'CREATE ROLE ledgerix_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L',
  :'runtime_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledgerix_runtime')
\gexec

SELECT 'CREATE ROLE anon NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
\gexec
SELECT 'CREATE ROLE authenticated NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
\gexec
SELECT 'CREATE ROLE service_role NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role')
\gexec

SELECT format('CREATE DATABASE %I OWNER %I', 'ledgerix_test', 'ledgerix_local_owner')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'ledgerix_test')
\gexec
SQL

for database in ledgerix_dev ledgerix_test; do
  psql --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$database" \
    --file=/docker-entrypoint-initdb.d/auth-compat.sql
done
