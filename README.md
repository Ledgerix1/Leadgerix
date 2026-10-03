# Ledgerix

Ledgerix is a spare-parts audit ledger. The current frontend remains runnable with Vite and localStorage while the backend/PostgreSQL foundation is introduced in phases.

## Current frontend

```bash
npm install
npm run dev
npm run build
```

## Backend foundation

```bash
npm install --prefix backend
npm run check --prefix backend
npm run dev --prefix backend
```

The backend health endpoint is available at `http://localhost:3001/api/health`.

## Environment

Copy `.env.example` to `.env` and configure `DATABASE_URL`, `PORT`, `FRONTEND_URL`, and a strong `AUTH_SECRET`. Do not commit `.env` or real secrets.

Until the PostgreSQL users migration is connected, local backend testing can use `AUTH_USERS_JSON`. It must contain bcrypt hashes, never plaintext passwords. Generate a hash with:

```bash
npm run hash-password --prefix backend -- '<temporary-password>'
```

Then place the returned hash in an `AUTH_USERS_JSON` user record in `.env`. This is a development fallback only; the database-backed users table will become the source of truth in a later phase.

After PostgreSQL is configured and the schema migration has run, create the first administrator with:

```bash
npm run create-admin
```

The password is entered interactively without being displayed and is stored only as a bcrypt hash.

## Database

After PostgreSQL is available, apply the initial schema:

```bash
psql "$DATABASE_URL" -f database/migrations/001_initial_schema.sql
```

See [MIGRATION.md](MIGRATION.md) for the planned localStorage, JSON, and Excel migration process.

Authentication, user management, API-backed data, reports, and production deployment are planned for later phases.
