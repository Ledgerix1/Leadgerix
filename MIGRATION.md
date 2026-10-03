# Ledgerix Data Migration Strategy

Phase 1 keeps the existing frontend and localStorage behavior unchanged. No localStorage key is deleted or overwritten by the backend foundation.

## Migration sources

Ledgerix can receive existing data from:

- `ledgerix.parts` in browser localStorage
- `ledgerix.records` in browser localStorage
- Existing JSON backup files from the Backup view
- Customer CSV/XLS/XLSX part files

## Planned migration flow

1. Export the current browser data or download a Ledgerix JSON backup.
2. Export customer part data as CSV/XLS/XLSX when needed.
3. Validate rows before insertion into PostgreSQL.
4. Create or match users, parts, and locations.
5. Import counting records using part and location relationships.
6. Recalculate total values on the server.
7. Compare imported counts, quantities, and totals with the original export.
8. Only after verification, switch the frontend data source from localStorage to the API.
9. Keep the existing backup export available during the transition.

No destructive migration is planned. Existing browser data remains the fallback until the API migration is explicitly completed.

## Authentication transition

Phase 2 adds backend authentication without changing existing parts or counting records. Until the users table is connected, development authentication may use `AUTH_USERS_JSON` with bcrypt `passwordHash` values. No plaintext password is accepted as a stored user field. PostgreSQL users will become the authoritative authentication source after the database phase.
