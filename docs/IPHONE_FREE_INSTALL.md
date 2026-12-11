# Put ReelDirector on your iPhone for free (no $99 Apple Developer account)

Uses your Mac, Xcode and a **free Apple ID**. The app is built on the Mac and installed over the
USB cable. It works fully on the phone, without the Mac, but Apple makes free installs expire
after **7 days**: plug in and run `npm run iphone` again to renew (your projects are safe, they
live in the cloud).

Why not xtool: xtool builds apps written only in Swift. ReelDirector is a React Native (Expo) app,
which needs Xcode on a Mac to build. Xcode is free, so the result is the same: no paid account.

## One-time setup (about 1 hour, mostly downloads)

0. **Check your macOS first.** Xcode needs a recent macOS (the newest Xcode asks for macOS 26.6 or
   later). Apple menu → System Settings → General → **Software Update**: install any update and
   restart. If the App Store still says your macOS is too old (or your Mac can't update), download an
   older Xcode that fits your macOS from developer.apple.com/download/all (free Apple ID; the list
   shows the macOS each version needs; ReelDirector needs Xcode 16 or newer).
1. **Xcode**: install it from the Mac App Store (free, large). Open it once and accept the terms.
   In Xcode → Settings → Accounts, press **+** → Apple ID and sign in with your normal Apple ID.
2. **Tools** (in Terminal):
   ```bash
   xcode-select --install          # command line tools, if asked
   brew install node cocoapods     # needs Homebrew (brew.sh); skip what you already have
   ```
3. **Code**:
   ```bash
   cd ~/Documents/"reeldirector claude"
   git clone https://github.com/yashj274/reeldirector-app.git   # or: cd reeldirector-app && git pull
   cd reeldirector-app/frontend
   npm install
   ```
4. **App settings file**: create `frontend/.env.local` with these three lines. Copy the values
   from Vercel → reeldirector-web → Settings → Environment Variables (they are the public
   values the web app already uses, not secrets):
   ```
   EXPO_PUBLIC_SUPABASE_URL=...
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
   REELDIRECTOR_API_URL=https://reeldirector-api.onrender.com
   IOS_BUNDLE_ID=com.yash.reeldirector
   ```
5. **iPhone**:
   - Plug it into the Mac with the cable, unlock it, tap **Trust** and enter the passcode.
   - Settings → Privacy & Security → **Developer Mode** → On, then restart the phone and confirm.
     (The switch only appears after the phone has been connected to Xcode once; if you don't see
     it, open Xcode → Window → Devices and Simulators with the phone plugged in, then look again.)

## Install (every time, one command)

```bash
cd ~/Documents/"reeldirector claude"/reeldirector-app/frontend
git pull && npm install
npm run iphone
```
- Pick your iPhone when it asks for a device.
- The first build takes 10–20 minutes; later ones are faster.
- If it asks about signing, choose your **Personal Team** (your name).
- First launch only: the phone says "Untrusted Developer". Go to Settings → General →
  **VPN & Device Management** → your Apple ID → **Trust**. Then open ReelDirector.

## Limits of the free way
- Expires after 7 days (re-run `npm run iphone`). At most 3 free-installed apps on the phone.
- No push notifications, no App Store / TestFlight. "Continue with Apple" still works (web sign-in).
- For testers other than you, or to stop the 7-day renewals, the $99/year account + TestFlight
  is the way (docs in CLAUDE.md, gap 4).

## If something fails
Copy the last 30 lines of red text from Terminal and send them to Claude. Common ones:
- "No profiles for 'com.yash.reeldirector'": open Xcode once with the phone plugged in, sign in
  under Settings → Accounts, then run again. If the ID is taken, change IOS_BUNDLE_ID in
  `.env.local` (e.g. add your birth year) and run again.
- "pod: command not found": `brew install cocoapods`.
- "Developer Mode disabled": step 5.
