# Leadgerix UI audit

## Inspection scope

The checked-in source and README were inspected on 15 October 2026. The application is a Vite/React single-page app with in-app view state, Lucide icons, shared CSS, IndexedDB local demo data, Supabase Auth, and a protected Supabase Edge Function API. The README's demo mode is explicitly local-only and safe for exploration. The requested pitch deck was not present in the repository or attachment directory; product claims below use repository behavior and the written feature brief only.

The requested live site could not be opened with the available web access tool. No live credentials were present in the conversation; the README only provides the local demo credentials. Authenticated production screens and deployment parity therefore remain unverified. Findings below are based on source inspection; they do not claim browser observations.

## Verified findings and priorities

| Area / component | Finding and impact | Recommended treatment | Priority | Risk / consideration |
| --- | --- | --- | --- | --- |
| Shared design tokens | The product palette supplied with the current brief is rose (#FF597B), coral (#FF8E9E), pale pink (#F9B5D0), and light gray (#EEEEEE). | Reuse these exact colors as shared brand tokens while preserving semantic colors for success, warning, and error states. | High | Pink text and controls need dark enough pairings for readable contrast. |
| Login and brand mark | Login is a centered white form on a mostly empty background. The app uses a generic book icon, and the source tree contains no separate logo asset. | Keep the existing wordmark; use a restrained rose technical background and a precise inventory-themed icon treatment. Add clear field labels and retain demo-mode and error messaging. | High | No supplied logo asset is available in the repository; avoid claiming a bespoke logo was used. Keep form submission and auth error behavior unchanged. |
| Dashboard surfaces | KPI and activity panels are cleanly separated but flat and use the old lime color for data visualization and activity markers. | Add restrained depth, quieter pink accents, clearer number hierarchy, and subtle location bars. | Medium | Keep all metrics derived from loaded inventory; do not introduce sample values outside local demo data. |
| Navigation and hierarchy | Eight permitted modules are exposed in a single workspace sidebar; the active item is green. In-app view state and role filtering are already implemented. | Improve active/focus states and spacing using the new palette while preserving labels, permission checks, and view transitions. | Medium | Styling must not alter authorization or navigation logic. |
| Forms, tables, and feedback | The source includes count entry, catalog import/edit, live-sheet editing, search, backup, and user management. Shared controls are compact; color states are inconsistent because of hardcoded hues. | Standardize field focus, button states, table hover, status chips, toast and responsive layouts. Preserve existing validation and confirmation flows. | Medium | Changes should stay presentational; avoid submissions or destructive actions against shared data. |
| Motion and background | Existing CSS provides a toast entrance, skeleton shimmer, and reduced-motion override. The login and dashboard need restrained ambient treatment. | Use low-amplitude CSS-only illumination, section reveals, and short interaction transitions with reduced-motion and small-screen handling. | Low | Avoid a new animation dependency, large animated table content, or pointer-intercepting decoration. |
| Accessibility and responsive behavior | Focus outlines and reduced-motion rules exist. The login labels are not explicitly associated with their inputs. CSS includes mobile navigation and responsive table cards, but browser behavior could not be inspected here. | Associate login labels with inputs, retain visible focus, refine responsive spacing, and preserve the existing mobile navigation/table patterns. | Medium | No visual browser was available; responsive behavior still needs a browser check after deployment. |

## Existing behavior to preserve

- Supabase sign-in, session persistence, role permissions, inventory API calls, and logout.
- Local IndexedDB demo mode and its seeded sample inventory.
- Count creation, catalog CRUD/import, live-sheet CRUD, location/search views, backup export/restore, and user management.
- Current confirmation and error feedback for destructive or shared-data actions.

## Implementation order

1. Establish palette, semantic, surface, dark-mode, spacing, and motion tokens.
2. Improve login hierarchy and accessible labels without changing authentication.
3. Apply the shared visual system to navigation, dashboard, forms, tables, statuses, and feedback.
4. Build the app and review source-level responsive and reduced-motion rules. Live and browser verification remain pending if no browser/credentials become available.

## Public website implementation

The source now includes public routes for `/`, `/subscriptions`, `/contact`, `/help`, `/support`, `/complaints`, `/feedback`, `/login`, and `/dashboard`. The static Render rewrite already sends these paths to the SPA. Login uses the existing Supabase/local-demo flow; dashboard access remains protected by the existing session and role checks.

Subscription limits and prices live in `src/config/plans.js`. Reusable pricing utilities cover INR display, duration totals, custom quantity validation, tier resolution, and checkout summary. Checkout is explicitly a non-purchasing placeholder.

Public forms call `POST /public-requests` on the existing Edge Function. Migration `003_public_requests.sql` adds the private request table and database-backed daily rate limit. The frontend only confirms a submission after it receives a persisted reference code. No support dashboard, email notification, or response-time policy currently exists; this limitation is disclosed in the forms and README.

`npm run build` and `npm run test:pricing` pass. No live site, visual browser, deployed Edge Function, or production database was available for verification. Migration `003` has not been applied to production.
