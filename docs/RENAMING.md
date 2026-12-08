# Renaming the app

The public name lives in one place: `frontend/src/brand.ts` (`APP_NAME`, `APP_TAGLINE`).
Changing it updates the login and sign-up screens, the loading screen, the Privacy
Policy and Terms, feedback messages and the web page metadata.

A few files cannot import code, so change them by hand:

| File | What to change |
|---|---|
| `frontend/app.json` | `expo.name` (home-screen and browser-tab name), iOS photo permission texts |
| `frontend/public/manifest.json` | `name`, `short_name` |
| `frontend/public/index.html` | description, `apple-mobile-web-app-title`, the boot splash text |

## Leave these alone unless you are moving to new accounts

These are internal IDs. Users never see them, and changing them can break sign-in links,
deep links or app-store identity.

- `app.json` → `slug`, `scheme` (`reeldirector://`), `bundleIdentifier` / `package`
  (`com.reeldirector.app`). Pick the final bundle ID **before** the first App Store /
  Play Store upload; after that it can never change.
- Render service names (`reeldirector-api`), the Vercel project name, the Supabase project.

## When you have the new domain

1. Vercel → project → Settings → Domains → add the domain, then set the DNS records Vercel shows.
2. Render → `reeldirector-api` → Environment → add the new site to `CORS_ALLOWED_ORIGINS`
   (keep the old one until the move is finished).
3. Supabase → Authentication → URL Configuration → set Site URL to the new domain and add it to
   the redirect URLs (password-reset and sign-up emails use these).
4. Supabase → Authentication → Email Templates: update the app name in the emails.
