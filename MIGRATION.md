# Ledgerix Data and Authentication Migration

The app now uses Supabase Auth and the `ledgerix-api` Edge Function, with the frontend hosted on Render. Inventory data is stored in Supabase PostgreSQL. Existing browser data is not removed by the app, but it is not sent to Supabase automatically.

## Migration sources

Ledgerix can receive existing data from:

- `ledgerix.parts` in browser localStorage
- `ledgerix.records` in browser localStorage
- Existing JSON backup files from the Backup view
- Customer CSV/XLS/XLSX part files

## Moving existing inventory

1. Before using the deployed Supabase-backed app, export the old browser data using the Backup screen or download a Ledgerix JSON backup.
2. Sign in as a MANAGER to the new app and verify the Supabase Auth profile has been linked as described in [README.md](README.md).
3. Use Backup → Restore and confirm the warning. This atomically replaces the shared live inventory for every user.
4. Download a new backup and compare parts, records, quantities, and values with the original.
5. Keep the original export until the comparison is complete.

Part imports from CSV/XLS/XLSX create new catalog parts in Supabase; duplicate part numbers are ignored. Counts for part numbers not in the master remain valid and are stored as unmatched entries.

## Authentication transition

Passwords are managed by Supabase Auth. Existing bcrypt password hashes cannot be used to sign in to Supabase Auth, so each existing user must be provisioned as a confirmed Auth user with email `<loginId>@ledgerix.invalid` and a new password, then linked to their existing `public.users` profile. Existing profile IDs and counting-record relationships are preserved. After linking, the old `password_hash` value is cleared.
