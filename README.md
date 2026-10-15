# Ledgerix

Ledgerix is a spare-parts audit ledger. Render hosts the Vite/React frontend, Supabase Auth manages sign-in, and a Supabase Edge Function serves protected inventory operations. The public site includes the homepage, plans, contact, help, support, complaints, and feedback routes.

## Local development

```bash
npm install
```

### Test the app without Supabase

Start the app in local database mode:

```bash
npm run dev:local
```

This mode uses the browser's IndexedDB (`ledgerix-local-v1`) instead of Supabase. On first run it creates a local-only administrator and sample inventory with 1,000 parts and counting entries so the dashboard, search, locations, live sheet, part master, backup, and user management screens can be explored.

Demo sign-in:

- Login ID: `admin`
- Password: `Ledgerix123!`

Changes made in this mode stay in this browser and do not affect Supabase or the deployed app. To restore the original sample data, open your browser's developer tools, go to **Application → IndexedDB**, delete `ledgerix-local-v1`, and reload the page. Do not deploy a build made with the `localdb` mode.

Public contact and support submissions are disabled in local demo mode, even if Supabase frontend variables are present. This prevents demo browsing from writing requests to the configured live project.

### Connect to Supabase

Copy `.env.example` to `.env.local` for Supabase-backed local development. The project URL and publishable key are already included; replace the publishable key if you rotate it. Vite exposes `VITE_` variables to the browser, so only the publishable key belongs there—never put the Supabase secret key in a `VITE_` variable. This mode connects to the configured Supabase Edge Function and database, which must be deployed first.

This app is a Vite/React SPA, not Next.js: Next.js `NEXT_PUBLIC_` variables, `page.tsx`, `cookies()`, and Next middleware are not used. `@supabase/supabase-js` persists the browser session and automatically refreshes its token; a server-side cookie helper from `@supabase/ssr` is not needed for this static frontend.

```bash
npm run dev
npm run build
npm run test:pricing
```

The Edge Function allows `http://localhost:5173` for local development. Render builds use Node.js 22 (pinned in `.node-version`) and the project's `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` environment variables.

## Supabase setup and deployment

1. In the Supabase Dashboard **SQL Editor**, apply `database/migrations/001_initial_schema.sql` only if the Ledgerix schema is not already installed. Then apply `database/migrations/002_supabase_auth_and_api.sql`.
   Apply `database/migrations/003_public_requests.sql` to enable public contact, support, complaint, and feedback submissions. This is an additive migration; do not apply it automatically to production without reviewing the SQL.
2. Create Supabase Auth accounts for existing users. Supabase Auth owns passwords now, so users must receive new Supabase Auth passwords; old bcrypt hashes cannot be transferred as working Auth passwords. For each user, add a confirmed Auth user whose email is `<loginId>@ledgerix.invalid`. Then link those accounts to existing Ledgerix profiles in the SQL Editor:

   ```sql
   UPDATE public.users AS app_user
   SET auth_user_id = auth_user.id,
       password_hash = NULL
   FROM auth.users AS auth_user
   WHERE lower(auth_user.email) = lower(app_user.login_id || '@ledgerix.invalid');
   ```

   For a brand-new project, create the first confirmed Auth user as `admin@ledgerix.invalid`, then provision the initial ADMIN profile:

   ```sql
   INSERT INTO public.users (auth_user_id, name, login_id, password_hash, role, status)
   SELECT id, 'Ledgerix Admin', 'admin', NULL, 'ADMIN', 'ACTIVE'
   FROM auth.users
   WHERE lower(email) = 'admin@ledgerix.invalid'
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
   - In the Render Dashboard, select **New → Blueprint**, connect this repository, and apply the Blueprint from `render.yaml`. It creates the `ledgerix` static site, builds with `npm ci && npm run build`, publishes `dist`, and rewrites SPA routes to `index.html`.
   - In the Render service's environment settings, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. These are public frontend build settings; do not add the Supabase secret key to Render or expose it in any `VITE_` variable.
   - Render deploys the site on pushes to the connected branch. The build needs both Vite variables configured; changing either requires a new deploy.

5. Once Render assigns the site URL (for example, `https://ledgerix.onrender.com`), set `APP_ORIGINS` as a Supabase Edge Function secret to that exact origin, then redeploy `ledgerix-api`. Include any additional deployment origins that need to call the API, separated by commas:

   ```bash
   npx supabase secrets set APP_ORIGINS=https://ledgerix.onrender.com
   npx supabase functions deploy ledgerix-api --use-api
   ```

   Keep `http://localhost:5173` in the function's built-in allowlist for local development. In Supabase **Authentication → URL Configuration**, set the Site URL to your Render URL and add it to the redirect URL allowlist. If you later connect a custom domain, update `APP_ORIGINS` and the Supabase URL configuration to use that origin.

The Edge Function uses the secret key only server-side and performs role checks before protected database operations. RLS is enabled on the application tables with no browser table access; the browser calls the Edge Function using the publishable key and the signed-in user's token.

Public request submissions use the same Edge Function at `POST /public-requests`. The function validates the submitted fields, applies a five-submission-per-day IP limit, and stores requests in the RLS-protected `public_requests` table. Only the server-side `service_role` can access that table. After applying migration `003_public_requests.sql`, deploy the `ledgerix-api` function to enable form submissions and the protected request-management endpoints.

ADMIN users can review the latest complaints and feedback in **Complaints & feedback**, and contact enquiries and support requests in **Enquiries**. Each queue shows ticket status and opens the complete submission details; ADMINs can update a ticket to Open, In progress, Resolved, or Closed. These views use the protected `ledgerix-api` endpoints and are empty in local demo mode. There are no outbound email notifications or formally monitored response times. Assign an owner to review the queues, define retention and deletion procedures, and confirm a response policy before relying on the forms operationally. Requests can still be sent directly to `ledgerix1@gmail.com` if the queue is unavailable.

Product copy on the public website follows the functionality visible in the current repository and the provided feature brief. The referenced `LEDGERIX_Client_Pitch_Deck.pptx` was not included in the workspace or supplied attachment files, so it could not be used to verify additional product claims.

Existing browser `localStorage` data is not uploaded automatically. Download a Ledgerix JSON backup before switching; an ADMIN can restore it from the Backup screen. Restore replaces the shared live inventory for all users. See [MIGRATION.md](MIGRATION.md) for details.
