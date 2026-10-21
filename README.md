# Leadgerix

Leadgerix is a spare-parts audit ledger. Render hosts the Vite/React frontend, Supabase Auth manages sign-in, and a Supabase Edge Function serves protected inventory operations. The public site includes the homepage, plans, contact, help, support, complaints, and feedback routes.

## Brand artwork

The app uses `public/brand/leadgerix-logo-full.png` for the full logo on the landing page and sign-in screen, and as the social preview image. Its wordmark spells `LEADGERIX`; the LX mark, tagline, and transparency are preserved. The compact logo and mark assets are LX-only and remain unchanged.

## Local development

```bash
npm install
```

### Test the app without Supabase

Start the app in local database mode:

```bash
npm run dev:local
```

This mode uses the browser's IndexedDB (`ledgerix-local-v1`) instead of Supabase. On first run it creates a local Leadgerix Admin, an organisation manager, and sample inventory with 1,000 parts and counting entries. The manager can explore customer organisation screens; the Leadgerix Admin can open organisation management and the protected complaints and enquiries queues.

Demo sign-in:

- Organisation manager: `admin` / `Ledgerix123!`
- Leadgerix Admin: `leadgerix-admin` / `LeadgerixOwner123!`

Changes made in this mode stay in this browser and do not affect Supabase or the deployed app. To restore the original sample data, open your browser's developer tools, go to **Application → IndexedDB**, delete `ledgerix-local-v1`, and reload the page. Do not deploy a build made with the `localdb` mode.

Public contact and support submissions are disabled in local demo mode, even if Supabase frontend variables are present. The Leadgerix Admin queues therefore show a real empty state in this browser-only demo; no sample complaints or feedback are inserted. To view submitted records, use Supabase-backed local development with the Leadgerix owner account registered in `platform.platform_admins`, migration `003_public_requests.sql`, and the deployed `ledgerix-api` function. The PostgreSQL setup below is for schema development and integration tests; `npm run dev:local` does not connect the browser to that database.

### Local PostgreSQL for development and testing

For local PostgreSQL schema work and database integration tests, install Docker Engine with Docker Compose v2, then run:

```bash
npm run db:local:configure # once; creates ignored local credentials
npm run db:local:up
npm run db:local:ready
npm run db:local:setup   # prepares ledgerix_dev with migrations 001–009
npm run test:tenant-isolation # prepares ledgerix_test and runs the integration checks
```

The databases are local and separate from Supabase. `npm run dev:local` still uses browser IndexedDB; the browser does not connect directly to PostgreSQL. Stop PostgreSQL with `npm run db:local:down` (the database volume is preserved). To explicitly recreate only the disposable test database, run `LEDGERIX_CONFIRM_TEST_DB_RESET=ledgerix_test npm run db:test:reset`. See [database/MULTI_TENANT.md](database/MULTI_TENANT.md#local-postgresql-development-and-integration-testing) for configuration, troubleshooting, and the non-Docker option.

### My Profile and username availability

Every signed-in role can edit its own name, phone number, address, designation, and profile picture from **My Profile**. Customer organisation users who are not primary managers can also change their login username; Leadgerix updates the tenant membership and generated Auth email alias together. The Leadgerix Admin sign-in ID stays read-only, and the primary manager's username must be changed from **Organisations** so the organisation identifier and all existing Auth identities stay in sync. Personal email addresses are not stored in the current account model; the organisation's official contact email remains separate.

Profile pictures use the private Supabase Storage bucket `profile-pictures`; the Edge Function validates image type, signature, dimensions, and the 2 MiB limit before saving. Profile and username availability schema changes are in migration `009_user_profiles_and_username_checks.sql`. The migration is prepared but has not been applied to production.

### Connect to Supabase

Copy `.env.example` to `.env.local` for Supabase-backed local development. The project URL and publishable key are already included; replace the publishable key if you rotate it. Vite exposes `VITE_` variables to the browser, so only the publishable key belongs there—never put the Supabase secret key in a `VITE_` variable. This mode connects to the configured Supabase Edge Function and database, which must be deployed first.

This app is a Vite/React SPA, not Next.js: Next.js `NEXT_PUBLIC_` variables, `page.tsx`, `cookies()`, and Next middleware are not used. `@supabase/supabase-js` persists the browser session and automatically refreshes its token; a server-side cookie helper from `@supabase/ssr` is not needed for this static frontend.

```bash
npm run dev
npm run build
npm run test:pricing
```

The Edge Function allows `http://localhost:5173` for local development. Render builds use Node.js 22 (pinned in `.node-version`) and the project's `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` environment variables.

### Primary manager account access

When the Leadgerix Admin creates an organisation, its unique organisation username is also the automatically created primary manager's login username. At sign-in, the primary manager enters that username in both the Login ID and Organisation username fields. Leadgerix generates a high-entropy initial password server-side, sends the manager a secure password setup link, and never returns or stores that password as plaintext. The setup link opens `/reset-password`, is single-use, and expires according to the Supabase Auth email-link expiry configured for the project. **Resend Welcome Email** creates and emails a fresh setup or password recovery link; it never sends an existing password.

Admin-initiated password recovery also emails a fresh link and returns only the provider's delivery status; recovery tokens are never displayed in the dashboard, API response, or audit log. These recovery messages go to the organisation's official contact email because individual email addresses are not stored for tenant accounts.

To enable these emails, configure the following as server-side Supabase Edge Function secrets (never as `VITE_` variables):

- `APP_BASE_URL`: the public app origin, such as `https://app.example.com`.
- `RESEND_API_KEY`: the Resend API key.
- `RESEND_FROM_EMAIL`: the sender identity verified with Resend.
- `LEADGERIX_LOGO_URL` (optional): a publicly reachable HTTPS full-logo URL; by default the app uses `${APP_BASE_URL}/brand/leadgerix-logo-full.png`.

In Supabase **Authentication → URL Configuration**, allow `${APP_BASE_URL}/reset-password` as a redirect URL. Confirm the email sender domain is verified in Resend and set the desired link expiry in the Supabase Auth email security settings. Delivery status `SENT` means Resend accepted the message; inbox delivery is determined by the email provider.

## Supabase setup and deployment

Multi-organisation schema design, migration order, runtime database access, Leadgerix Admin bootstrap, and rollback steps are documented in [database/MULTI_TENANT.md](database/MULTI_TENANT.md). The database migrations are prepared but have not been applied to production.

1. In the Supabase Dashboard **SQL Editor**, apply `database/migrations/001_initial_schema.sql` only if the Leadgerix schema is not already installed. Then apply `database/migrations/002_supabase_auth_and_api.sql`.
   Apply `database/migrations/003_public_requests.sql` to enable public contact, support, complaint, and feedback submissions. This is an additive migration; do not apply it automatically to production without reviewing the SQL.
2. Create Supabase Auth accounts for existing users. Supabase Auth owns passwords now, so users must receive new Supabase Auth passwords; old bcrypt hashes cannot be transferred as working Auth passwords. For each user, add a confirmed Auth user whose email is `<loginId>@ledgerix.invalid`. Then link those accounts to existing Leadgerix profiles in the SQL Editor:

   ```sql
   UPDATE public.users AS app_user
   SET auth_user_id = auth_user.id,
       password_hash = NULL
   FROM auth.users AS auth_user
   WHERE lower(auth_user.email) = lower(app_user.login_id || '@ledgerix.invalid');
   ```

   For a brand-new project, create the initial customer organisation manager as `manager@ledgerix.invalid`, then provision the initial MANAGER profile:

   ```sql
   INSERT INTO public.users (auth_user_id, name, login_id, password_hash, role, status)
   SELECT id, 'Leadgerix Organisation Manager', 'manager', NULL, 'MANAGER', 'ACTIVE'
   FROM auth.users
   WHERE lower(email) = 'manager@ledgerix.invalid'
   ON CONFLICT (auth_user_id) DO NOTHING;
   ```

3. Install/use the Supabase CLI, link this project, and deploy the Edge Function:

   ```bash
   npx supabase login
   npx supabase link --project-ref ibiquwwhktoudxcptans
   npx supabase functions deploy ledgerix-api --use-api
   ```

   Supabase injects `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS`, and `SUPABASE_SECRET_KEYS` into Edge Functions. The function uses the publishable key to validate signed-in users and the server-only secret key for database operations; never expose the secret key to the frontend or source control.

4. Deploy the frontend to Render:
   - In the Render Dashboard, select **New → Blueprint**, connect this repository, and apply the Blueprint from `render.yaml`. It creates the `ledgerix-web` Node web service, builds the Vite app with `npm ci && npm run build`, then starts `npm start` to serve `dist`.
   - The server returns the app entry page for HTML navigation requests so client-side routes survive reloads. Unknown app paths render Leadgerix's 404 page with HTTP 404 status. Missing file requests and `/api/*` receive real 404 responses; the frontend's current API calls go directly to the Supabase Edge Function.
   - Render does not allow an existing static site to change to the Node runtime. For an existing `ledgerix` static site, create this as a new service, verify it, move any custom domain to it, update Supabase `APP_ORIGINS` and Auth URL settings if the public origin changes, then retire the old static site.
   - In the Render service's environment settings, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. These are public frontend build settings; do not add the Supabase secret key to Render or expose it in any `VITE_` variable.
   - Render deploys the site on pushes to the connected branch. The build needs both Vite variables configured; changing either requires a new deploy.

5. Once Render assigns the site URL (for example, `https://ledgerix-web.onrender.com`), set `APP_ORIGINS` and `APP_BASE_URL` as Supabase Edge Function secrets. Set both to the public app origin; `APP_ORIGINS` can contain additional allowed origins separated by commas:

   ```bash
   npx supabase secrets set APP_ORIGINS=https://ledgerix-web.onrender.com APP_BASE_URL=https://ledgerix-web.onrender.com
   ```

   Secret changes take effect without redeploying an unchanged Edge Function. Keep `http://localhost:5173` in the function's built-in allowlist for local development. In Supabase **Authentication → URL Configuration**, set the Site URL to your Render URL and add `https://ledgerix-web.onrender.com/reset-password` to the redirect URL allowlist. If you later connect a custom domain, update both secrets and the Supabase URL configuration to use that origin.

The Edge Function uses the secret key only server-side and performs role checks before protected database operations. RLS is enabled on the application tables with no browser table access; the browser calls the Edge Function using the publishable key and the signed-in user's token.

Public request submissions use the same Edge Function at `POST /public-requests`. The function validates the submitted fields, applies a five-submission-per-day IP limit, and stores requests in the RLS-protected `public_requests` table. Only the server-side `service_role` can access that table. After applying migration `003_public_requests.sql`, deploy the `ledgerix-api` function to enable form submissions and the protected request-management endpoints.

Only the Leadgerix Admin can review complaints and feedback in **Complaints & feedback**, and contact enquiries and support requests in **Enquiries**. Each queue shows ticket status and opens the complete submission details; the Leadgerix Admin can update a ticket to Open, In progress, Resolved, or Closed. These views use the protected `ledgerix-api` endpoints. There are no outbound email notifications or formally monitored response times. Assign an owner to review the queues, define retention and deletion procedures, and confirm a response policy before relying on the forms operationally. Requests can still be sent directly to `leadgerix@gmail.com` if the queue is unavailable.

Product copy on the public website follows the functionality visible in the current repository and the provided feature brief. The referenced `LEDGERIX_Client_Pitch_Deck.pptx` was not included in the workspace or supplied attachment files, so it could not be used to verify additional product claims.

Existing browser `localStorage` data is not uploaded automatically. Download a Leadgerix JSON backup before switching; an organisation MANAGER can restore it from the Backup screen. Restore replaces the shared live inventory for all users. See [MIGRATION.md](MIGRATION.md) for details.
