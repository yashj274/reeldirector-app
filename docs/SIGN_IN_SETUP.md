# Turning on Google and Apple sign-in

The app code is ready. The "Continue with Google / Apple" buttons appear **automatically** on the
login and sign-up screens as soon as each provider is switched on in Supabase. Until then they
stay hidden, so nobody sees a button that leads to an error.

Your Supabase project: `nvpualqjvlymvunodrtn`
Supabase callback URL (used below): `https://nvpualqjvlymvunodrtn.supabase.co/auth/v1/callback`

> Do these after you have chosen the final app name, if you can: Google and Apple show the
> app name on their consent screens, and Apple ties sign-in to the app's bundle ID.

---

## 1. Supabase: allowed return addresses (2 minutes, do this first)

Supabase → **Authentication → URL Configuration**

- **Site URL:** `https://reeldirector-web.vercel.app`
- **Redirect URLs** → add each of these:
  - `https://reeldirector-web.vercel.app/auth/callback`
  - `reeldirector://auth/callback` (the iPhone/Android app)
  - `exp://**` (only needed while testing in Expo Go)

---

## 2. Google (free, about 10 minutes)

1. Open **console.cloud.google.com** → create a project (for example "ReelDirector").
2. **APIs & Services → OAuth consent screen** → User type **External** → fill in the app name,
   support email and developer email → save. Add your privacy and terms links:
   `https://reeldirector-web.vercel.app/privacy` and `https://reeldirector-web.vercel.app/terms`.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Application type: **Web application**
   - Authorized redirect URIs: `https://nvpualqjvlymvunodrtn.supabase.co/auth/v1/callback`
   - Create, then copy the **Client ID** and **Client secret**.
4. Supabase → **Authentication → Sign In / Providers → Google** → switch on → paste the Client ID
   and Client secret → **Save**.
5. On the consent screen page, click **Publish app** so anyone can sign in (in testing mode
   only listed test users can).

Done: reload the login page and "Continue with Google" appears.

---

## 3. Apple (needs the Apple Developer Program, $99/year, about 20 minutes)

You need this account anyway for the iPhone app. Apple **requires** "Sign in with Apple" in an
iPhone app that offers Google sign-in.

In **developer.apple.com → Certificates, Identifiers & Profiles**:

1. **Identifiers → App IDs** → open or create `com.reeldirector.app` → tick
   **Sign In with Apple** → save.
2. **Identifiers → (+) → Services IDs** → identifier `com.reeldirector.web`
   (description "ReelDirector web sign-in") → register → open it → tick **Sign In with Apple** →
   **Configure**:
   - Primary App ID: `com.reeldirector.app`
   - Domains: `nvpualqjvlymvunodrtn.supabase.co`
   - Return URLs: `https://nvpualqjvlymvunodrtn.supabase.co/auth/v1/callback`
   - Save.
3. **Keys → (+)** → name "Sign in with Apple" → tick **Sign In with Apple** → configure with the
   App ID above → continue → **Download** the `.p8` file (only downloadable once). Note the
   **Key ID**. Your **Team ID** is at the top right of the developer site.
4. Supabase → **Authentication → Sign In / Providers → Apple** → switch on:
   - **Client IDs:** `com.reeldirector.web,com.reeldirector.app`
   - **Secret key:** generate it from the `.p8` file, Key ID, Team ID and the Services ID using
     the generator linked on that Supabase page. Paste it and **Save**.
   - Apple secrets expire after **6 months**: put a reminder in your calendar to make a new one.

Done: "Continue with Apple" appears on the web. In the iPhone app, the same button opens
Apple's native sign-in sheet.

---

## How it works (for reference)

- **Everyone must sign in.** Every screen except login, sign-up, password reset, the sign-in link
  handler, `/privacy` and `/terms` sends signed-out visitors to the login screen.
- **Web:** the button redirects to Google/Apple and back to `/auth/callback`, which finishes the
  session.
- **iPhone, Apple:** the native Apple sheet; the app sends Apple's signed token to Supabase.
- **iPhone/Android, Google:** an in-app browser opens Google and returns to
  `reeldirector://auth/callback`.
- People who sign in with Google or Apple get a normal account: projects, AI Studio admin rights
  (if their email is in `ADMIN_EMAILS`), Delete account and plans all work the same way.
