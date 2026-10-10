# Ledgerix

Ledgerix is a spare-parts audit ledger. The frontend is a static React app, Supabase Auth manages sign-in, and a Supabase Edge Function serves the protected inventory API.

## Local development

```bash
npm install
```

Copy `.env.example` to `.env.local` for local Vite development. The project URL and publishable key are already included; replace the publishable key if you rotate it. Vite exposes `VITE_` variables to the browser, so only the publishable key belongs there—never put the Supabase secret key in a `VITE_` variable.

This app is a Vite/React SPA, not Next.js: Next.js `NEXT_PUBLIC_` variables, `page.tsx`, `cookies()`, and Next middleware are not used. `@supabase/supabase-js` persists the browser session and automatically refreshes its token; a server-side cookie helper from `@supabase/ssr` is not needed for this static frontend.

```bash
npm run dev
npm run build
```

The app calls the deployed Edge Function, so configure its allowed origins to include `http://localhost:5173` when developing locally.

## Supabase setup and deployment

1. In the Supabase Dashboard **SQL Editor**, apply `database/migrations/001_initial_schema.sql` only if the Ledgerix schema is not already installed. Then apply `database/migrations/002_supabase_auth_and_api.sql`.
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

3. Install/use the Supabase CLI, link this project, set the Edge Function secrets from **API Keys**, and deploy:

   ```bash
   npx supabase login
   npx supabase link --project-ref ibiquwwhktoudxcptans
   npx supabase secrets set SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY SUPABASE_SECRET_KEY=YOUR_SECRET_KEY SUPABASE_JWKS_URL=https://ibiquwwhktoudxcptans.supabase.co/auth/v1/.well-known/jwks.json
   npx supabase functions deploy ledgerix-api
   ```

   `SUPABASE_SECRET_KEY` is server-only. Do not add it to the frontend `.env`, GitHub variables, or source control. Supabase supplies `SUPABASE_URL` to the Edge Function runtime.

4. In the GitHub repository, add Actions variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in a GitHub Actions environment named `VITE_SUPABASE_URL` (**Settings → Environments**). The build workflow reads variables from this environment. Set Pages to use **GitHub Actions** under **Settings → Pages**. The workflow deploys the frontend on pushes to `master`; its browser bundle contains only the publishable key.

5. In Supabase **Authentication → URL Configuration**, add `https://01harshitshukla.github.io/Ledgerix/` as a redirect URL if needed. The current login uses confirmed Auth users and does not send confirmation emails.

The Edge Function uses the secret key only server-side and performs role checks before protected database operations. RLS is enabled on the application tables with no browser table access; the browser calls the Edge Function using the publishable key and the signed-in user's token.

Existing browser `localStorage` data is not uploaded automatically. Download a Ledgerix JSON backup before switching; an ADMIN can restore it from the Backup screen. Restore replaces the shared live inventory for all users. See [MIGRATION.md](MIGRATION.md) for details.
