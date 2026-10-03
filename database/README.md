# Ledgerix Database

The PostgreSQL schema is stored in `migrations/001_initial_schema.sql`.

Phase 1 does not run migrations automatically and does not touch existing browser data.

To apply the initial schema after PostgreSQL is configured:

```bash
psql "$DATABASE_URL" -f database/migrations/001_initial_schema.sql
```

The migration creates the users, parts, locations, counting_records, and activity_logs tables, including indexes, role/status constraints, foreign keys, and server-side total value calculation.
