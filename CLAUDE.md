# ReelDirector — project context for Claude

Put this file in the root of the `reeldirector-app` repo. Claude Code reads `CLAUDE.md` automatically at the start of every session.

## What the app is

ReelDirector is a "pocket film director" that helps non-professionals shoot professional-looking short-form reels (business, lifestyle, daily use).

User flow:
1. New project → user describes the reel.
2. AI chooses creative direction: category, style (cinematic, luxury, minimal, editorial, action, fast_pace), mood, duration.
3. Optional environment scan: AI identifies real, usable elements in the location.
4. AI writes a storyboard / shot list grounded in the description and the scan.
5. Camera screen guides each shot live (framing, movement arrows, short instructions).
6. After each clip, AI rates it (sharpness, exposure, composition, stability) and suggests keep/retake.
7. Preview + editor (trim, order, filters, speed, captions/fonts, B-roll overlays, music, beat-sync).
8. Export the finished reel.

Owner: Yash (GitHub: yashj274). Repo: https://github.com/yashj274/reeldirector-app
Live web app: https://reeldirector-web.vercel.app
Originally built with Codex; development is moving to Claude.

## Stack

- `frontend/` — Expo (SDK 54) + Expo Router, React Native 0.81, React 19. Targets web (Vercel), iOS and Android (EAS). Supabase JS client for auth, project data and media uploads.
- `backend/` — FastAPI (`server.py`, ~2,900 lines) on Render (free tier, Singapore). Handles AI calls, scan, director guidance, clip quality, storyboard, auto-edit, beat-sync, export.
  - `render_jobs.py`, `render_worker.py`, `render_filters.py`, `render_text.py` — durable FFmpeg export queue backed by Supabase (`render_jobs` table + RPCs).
  - Optional providers: Creatomate (cloud rendering), fal.ai (AI video).
- `supabase/` — `setup.sql` (projects table with RLS, private `project-media` bucket with per-user folder policies) and `render_jobs.sql` (export queue, service-role only).
- AI: currently Google Gemini via one function, `_send_gemini_response` / `chat_once` in `server.py`. All AI calls go through it.

Secrets live only in environment variables (Render / Vercel / EAS). Never commit keys or put the Supabase secret key or AI keys in the frontend bundle.

## Current state (review as of early Dec 2026)

Healthy:
- Auth check on every backend endpoint; Supabase RLS restricts users to their own projects and media.
- TypeScript compiles clean, ESLint clean, frontend tests pass (11/11), web build succeeds.
- Export runs as a background job queue with retries, heartbeats and progress.
- Web camera records 1080p/30fps at 10 Mbps, preferring H.264 MP4.
- Editor has bundled fonts (Anton, Bebas Neue, Fraunces, etc.) and a B-roll overlay track.

Known problems, in priority order:
1. AI timeouts too tight: scan 8s with one attempt, live director 8s. Users on the Gemini free tier often see "AI unavailable". Scan should get ~20s and one retry.
2. Backend `save_project` overwrites the whole project with no `updated_at` check, while the frontend uses optimistic concurrency. Backend writes (scan, storyboard, retake, regenerate) can clobber app edits or trigger sync-conflict states. Fix: conditional update on `updated_at`, or patch only changed fields.
3. No per-user rate limits on AI endpoints. Required before switching to paid Claude credits.
4. CORS is `allow_origins=["*"]`. Restrict it to the Vercel domain and the app scheme.
5. `/clips/quality` validates storage-path ownership after the AI call. Move the check to the top.
6. `plan` is read from user-editable `user_metadata`. Before adding paid plans, store it in a backend-only table.
7. Export worker runs inside the API process on Render free, so renders slow down live guidance for everyone. Run `render_worker.py` as a separate Render background worker, or default to Creatomate.
8. ~~Failing backend test: slow-motion export 3.98s instead of 4s~~ fixed in PR #98 (see gap 6).
9. Design: the app UI still uses system fonts (`theme.ts` font = 'System') even though `design_guidelines.json` specifies Fraunces + Satoshi. About 72 hard-coded colours and 20 distinct font sizes across screens. Needs a real type scale and theme usage everywhere.
10. Web bundle is one 2.3 MB JS file. Lazy-load the editor and camera screens.
11. `src/screens/EditorScreen.tsx` (~2,000 lines) and `src/screens/CameraScreen.tsx` (~1,200 lines) are too large. Split them into components.

## Camera quality (owner's complaint: clips look worse than the iPhone 15 Pro Max camera)

- The web/PWA version can't access iOS stabilization, and browser recording quality is limited.
- Real fix: ship as a native iOS app via EAS + TestFlight (needs an Apple Developer account, $99/yr). Consider replacing `expo-camera` with `react-native-vision-camera` for 4K/60fps, HDR, stabilization modes, higher bitrate and on-device frame analysis.

## Editor goal

The owner wants the editor to feel like Instagram's Edits app. Plan:
- Keep the edit as a JSON description (`edit_json` with tracks); preview it live in the app and render it in the cloud (Creatomate already partly integrated) so the server doesn't do heavy video work.
- Phase 1: multi-track timeline (main video, B-roll overlay, text, audio), 8–10 good fonts with styles and animations, filters/colour presets, transitions, speed, volume, 1080p export to Reels/TikTok spec.
- Phase 2: auto-captions (needs speech-to-text such as Whisper or Deepgram; Claude can't transcribe audio), stickers, templates, voiceover, AI auto-edit to the beat.
- Phase 3: keyframes, green screen, advanced colour grading.

## AI provider plan: Gemini → Claude

- The owner has $1,000 in Claude API credits.
- Replace `_send_gemini_response` with a Claude Messages API implementation (keep the same function signature so call sites don't change). Images go in as base64 image blocks. Claude doesn't accept video, so clip review uses extracted frames (already done: one frame per clip, could extend to 4–8).
- Models: `claude-haiku-5-5` for live director guidance, clip quality and quick recommendations (frequent, latency-sensitive); `claude-sonnet-5-5` for storyboards, scan analysis and auto-edit.
- Add an `ANTHROPIC_API_KEY` env var on Render. Add rate limiting first so credits can't be drained.
- Update the privacy policy to reflect the AI provider used for camera images.

## Hosting / cost plan

- Vercel (frontend): keep.
- Supabase Pro ($25/mo): worth it at launch (no pausing, backups, more storage). Watch video bandwidth; consider Cloudflare R2 for media if egress grows.
- Render: the $20 plan is a workspace plan and doesn't fix cold starts. Upgrade the API service to the Starter instance (~$7/mo), plus a separate background worker for exports. Railway or Fly.io are alternatives.

## Roadmap (Dec 2026)

Problems the owner reported:
1. The app loads slowly.
2. The environment scan only uses 2 frames.
3. The preview after each shot shrinks. An interim fix was merged in PR #3 (the review is shown larger and stays inside the app); a full-screen review is still to do.
4. Clip rating is slow and inaccurate because it rates a single frame.
5. The editor must match CapCut / Instagram Edits.

New feature: an AI reference library of professional reel breakdowns, so the director can base storyboards and guidance on proven examples.

Fix order (stability fixes, items 1–5 under "Known problems", were merged in PR #1):
1. Switch the AI provider to Claude (with rate limits in place).
2. Load speed (problem 1).
3. Environment scan (problem 2).
4. Camera review + clip rating (problems 3 and 4).
5. Editor rebuild (problem 5), including the visual redesign: load real fonts, use theme colours everywhere, and add a type scale.
6. Reference library.
7. Native iOS build for camera quality (EAS + TestFlight, `react-native-vision-camera`).

## Owner priorities (Dec 2026)

- **The native app (iOS/Android) is the main product; the web app is secondary.** Build
  every feature app-first, and keep the app and the web app identical: same features,
  same look, same results. Check both before calling anything done.
- The editor should feel like CapCut / Instagram Edits: pro, clean, minimal.
- Not wanted yet: auto captions, green screen.
- The owner allows Claude to merge its own PRs once checks pass.

## State as of 8 Dec 2026 (evening)

Shipped and live (PRs #40–#50):
- Transitions: 39 (20 layer-based + 19 pro per-pixel). Overlap model like CapCut/Edits
  (next clip starts under the previous one; reel gets shorter). Spec:
  `frontend/src/editor/transitions.ts` + `glTransitions.ts` (GLSL); export mirrors in
  `backend/render_transitions.py` + `render_fx.py`. `backend/tests/test_fx_parity.py`
  renders every shader in headless Chrome and compares pixels with the export.
- Web preview engine `frontend/src/screens/editor/useWebReel.ts`: pooled <video> layers,
  one clock, preloading (no stall at cuts), WebGL canvas for pro transitions, applies
  keyframe motion and stabilization per frame.
- Keyframes/motion (`editor/motion.ts`, `backend/render_motion.py`), smooth slow motion
  (minterpolate), beat snapping (`editor/snap.ts`), sound effects (`editor/sfx.ts`,
  synthesized files in `backend/sfx/`, made by `backend/make_sfx.py`), voice clean-up
  (`VOICE_CLEANUP` in server.py).
- Stabilization: server measures shake (`render_stabilize.py`, cheap phase correlation),
  path stored on the clip; preview and export apply it. Web takes are auto-stabilized.
- Preview copies (`render_preview.py`, POST /api/clips/preview): smooth slow-mo and voice
  clean-up shown in the editor on any platform.
- Editor UI: 5 tools (Transitions, Audio, Text, Overlay, Looks); Format in the header;
  draggable playhead; tap the ruler to jump.
- Exports: final encode veryfast + bitrate cap (much smaller files).

Gaps / next steps, in order:
1. **Native app editor preview on the GPU** with `@shopify/react-native-skia` (Video +
   RuntimeEffect/SkSL): port `glTransitions.ts` shaders to SkSL, apply motion,
   stabilization and filters, pooled players like useWebReel. Today native
   (`useReelPlayback.ts`, expo-video) just hard-cuts at overlaps.
2. **Native camera**: `react-native-vision-camera` with `videoStabilizationMode`
   (cinematic-extended on iOS), 4K/60, HDR, higher bitrate. Server stabilization stays
   as the fallback for web takes.
3. Build and test on the owner's Android phone (USB from the Mac): development build
   (`npx expo run:android` or EAS), then compare every editor feature against the web app.
4. iOS: needs the owner's Apple Developer account for TestFlight.
5. Render free tier (0.1 CPU) makes exports/previews slow; Starter (~$7/mo) recommended,
   owner has not approved yet.
6. ~~Two backend tests failing on FFmpeg 6.1~~ fixed in PR #98: a real bug, reels with music ended ~0.1 s early
   ("-shortest"); the final render now pads the sound and cuts at the clips' length. All backend tests pass.
7. App rename pending (owner choosing a name); Google/Apple sign-in setup after that
   (docs/SIGN_IN_SETUP.md).
8. **Email alerts: after the owner buys the domain.** Code is ready (`backend/alerts.py`,
   Resend). To do: verify the domain in Resend, then set `RESEND_API_KEY`, `ALERT_EMAIL`
   and `ALERT_FROM` (e.g. `ReelDirector Alerts <alerts@yourdomain>`) on Render, and press
   "Send a test alert" in Admin → Alerts. Telegram alerts are the channel in use until then.
9. Payments (Razorpay planned) so Admin → Revenue fills in: record each payment with
   `analytics.record("payment", props={"amount", "currency", "plan"}, user_id=...)` and
   set `PAYMENTS_PROVIDER` on Render.

11. **Before Razorpay goes live:** docs/PAYMENTS_RULES.md (easy cancel, renewal notice). Have a lawyer review Privacy/Terms.
10. **At release (owner, 11 Dec):** add a daily "Edit for me" limit for free users (e.g. 3 a day; today only the
   shared AI limits apply: 10 per 10 min, AI_LIMIT_DAILY_PER_USER) and decide PREMIUM_EDITS_FOR_ALL vs Pro-only.
12. **At release:** turn admin two-step back on: remove `ADMIN_REQUIRE_MFA=0` on Render (set 11 Dec at the owner's request,
   so Admin opens with a normal sign-in until launch), then the owner scans the QR in Admin with an authenticator app.
13. **At release (owner, 11 Dec):** optional security extras: AI spending alert (Telegram, daily cost limit), Cloudflare
   Turnstile on sign-up (owner makes a free Cloudflare account), Supabase leaked-password check (may need Pro).
14. **Before launch (owner, 12 Dec):** crash reporting for the phone app (e.g. Sentry for Expo, free plan): native crashes
   and JS errors with stack traces, no session replay, no personal data; update Privacy. Later, when storage bills grow:
   move videos to Cloudflare R2 (no download fees), keep the database and sign-in on Supabase.

## Added 9 Dec 2026 (PRs #57–#61)

- Full-screen take review: rating is one slim line, tap for details (`camera/ClipReview.tsx`).
- 48 built-in pro reel patterns (`backend/reference_seed.py`) used by storyboards, the live
  director and clip rating (`reflib.shot_technique`); Studio "Fill every category" Pexels import.
- Admin analytics: Overview (KPIs, traffic sources, AI traffic, retention), Live, Funnel,
  Revenue, Health (errors, performance, uptime, AI usage), Alerts. App events go to
  `POST /api/events` (`frontend/src/analytics.ts`), stored in `app_events`
  (`supabase/app_events.sql`, owner must paste it once); reports in `backend/analytics.py`.
  Cost estimate needs `AI_PRICE_<MODEL>="in,out"` on Render.

## Editor parity with Instagram Edits (from 9 Dec)

`docs/EDITS_PARITY.md` lists everything seen in the owner's Edits recordings, what we have,
what is missing, and open questions. Done in PR #64–#65: 67 named filters (one source:
`tools/filter_presets.py` writes looks.ts + render_filters.py), Opacity, scrolling tool row.
Adjust tab done in PR #67 (contrast, saturation, warmth, fade). Effects batch 1 (12 In & out /
Motion effects) in PR #69; the same PR fixed keyframe export stalling FFmpeg 6 when a move zooms
back out (render_motion now uses `perspective` with per-frame expressions).
Effects batch 2 (blur, flash, B&W, spin, shake, handheld, pulses) in PR #71; effects data has one
source, `tools/effect_presets.py`.
Effects Styles tab (7 styles: GPU shader in preview, FFmpeg filters in export, parity-tested) in PR #72;
orange effect bar on timeline clips in PR #73.
Text: 33 fonts (22 load on demand, `LAZY_FONT_ASSETS`; backend copies in backend/assets/fonts/editor,
sync test) with Edits-style tabs and 12 one-tap text Styles (`TEXT_LOOKS`) in PR #74.
Text Titles (8 layouts) + export uses exact text size (`size_pct`) and colour (`color_hex`) in PR #75;
the same PR fixed exports rejecting the new fonts (supported fonts now come from render_text.FONTS).
Text size slider and Edits-style layer colours (theme `layer*`) in PR #76.
6 transitions (Wipe up, Oval, Blink, Flicker, Zoom bounce, Slide bounce) in PR #77 → 45 total.
Adjust: tint, highlights, shadows, vignette, sharpen in PR #78 (GPU `grade()` in glTransitions.ts,
`render_filters.grade_filter` in export, Chrome parity test). Export order: style → grade → colour looks.
Adjust HSL (8 colours) in PR #79: shader `hslAdjust`, export bakes the same maths into a .cube LUT
(`render_filters.hsl_lut`, lut3d).
Effect Styles 13 (adds Prism, Light leak, Noir, Duotone, Posterize, Invert) in PR #80.
Oval out + Reveal transitions in PR #81 (47 total).
Colour wheels in PR #82 (shader `wheels()`, export: `render_filters.colour_lut` bakes HSL + wheels).
Glitch + Film burn styles in PR #83 (15 styles; glow styles share `render_effects.GLOWS`).
Quick pan, Pan around, Scanner transitions in PR #84 (50 total).
Curves in PR #85 (shader `curves()`, Catmull-Rom through 5 points; export bakes into the same colour LUT).
Edits-style header in PR #86 (✕ · title · resolution chip → Format · white Next › pill → export sheet).
Owner decisions (10 Dec): keep our theme colours (no Edits yellow); no Links, Doodles or Text to speech.
3-column transitions grid + Datamosh and Morph (pro, parity-tested) in PR #87 (52 transitions).
Text opacity + Copy style / Paste style in PR #88 (`editDoc.copyStyle/pasteStyle`, `render_text.fade_alpha`).
Freeze frame in PR #89 (`VideoItem.freeze` seconds; `editDoc.addFreezeFrame`; segment `freeze` → `_normalize_video_clip(freeze=True)`; Creatomate falls back to FFmpeg).
Crop in PR #90 (`VideoItem.crop`, `motion.withCrop` → motion keys; no backend change).
Reverse in PR #91 (`VideoItem.reverse`; preview copy key `_r1`; `render_preview.reverse_range` chunked; split/trim/freeze are reverse-aware).
Extract audio in PR #92 (AudioItem role `clip` + `shotIndex`; export mixes it from the source clip via `sfx_items` with in_point/duration/fades).
Track mute/hide icons in PR #93 (`Track.muted` / `Track.hidden`, `editDoc.toggleTrack/visibleDoc`; server skips a hidden overlay track).
Effects batch 3 in PR #94 (18 data-only effects → 57).
10 more fonts in PR #95 (43 total); fixed 5 fonts that exported as Inter (`render_text.FONTS` family must be the file's name ID 1; `FontResolutionTests`).
Native Skia preview, step 1 in PR #97: `glTransitions.skslShader(type)` turns every WebGL shader into SkSL (uA/uB image
shaders + uImgA/uImgB/uSize). `tests/sksl.test.mjs` compiles all of them with CanvasKit; `test_fx_parity`
`test_native_skia_shaders_draw_what_the_export_draws` renders them with CanvasKit and matches the export (63/63).
Native Skia preview, step 2 (11 Dec, PR below): `screens/editor/useSkiaReel.native.tsx` (web stub `useSkiaReel.tsx`), behind
Profile → "Smooth preview (beta)" (`src/previewEngine.ts`, AsyncStorage; editor picks the engine once per visit). 3 Skia
`Video` decoders (opened on a worklet runtime), one JS clock (rAF) → `editor/reelPlan.ts planFrame` (pure; same choices as
useWebReel) → commands to a UI-thread frame callback (play/pause/seek/volume, nextImage, Android non-texture copy) + one
shader per frame: pro transitions/styles = `skslShader` (now with `uRotA/uRotB` + `ORIENT_SKSL` for sideways phone videos),
everything else = `editor/skiaLayers.ts LAYERS_SKSL` (layer moves, masks, wash, blur, looks). CSS looks → colour matrix
(`editor/colorMatrix.ts`). Tests: tests/skiaPreview.test.mjs (CanvasKit pixels, all 4 rotations). Not yet tried on a phone.
Known gaps: speed ≠ 1 plays at 1× (Skia Video has no rate); rotation direction assumed clockwise (flip ORIENT_SKSL if upside
down); B-roll/text stay React views on top. Next: build on the owner's Android, switch on, compare with web.
Old resume note: step 2 = the native player (`@shopify/react-native-skia` + reanimated, `useVideo` for clips A/B,
one clock like useWebReel, draw with `skslShader`), behind a switch, then build and test on the owner's phone.
Note for step 2: Skia's `useVideo` (2.2.x, Expo SDK 54: skia 2.2.12, reanimated ~4.1.1, worklets 0.5.1) has no
playback speed, so speed ≠ 1 clips need server speed copies (like the smooth slow-mo preview copies) or expo-video.
Intro transition (first clip from black: `transitionIn` on clip 1, no overlap, `introSeconds`; export `plan_joints` joint 0
`intro`, `render_overlap(clip_a=None)`, sound fades in) and split → deselect so the new cut's square shows: PR #101.
Music library (PR #104): 16 original tracks composed by `backend/make_music.py` (synthesized, owned outright,
`backend/music/*.m4a` + `catalog.json`; checked for clipping/balance by measurement — Claude cannot listen), plus admin-added
tracks (Admin → Music: uploaded to the admin's folder, moved to `project-media/music-library/`, listed in
`music-library/catalog.json`, each with licence + credit). API: GET /api/music/library, GET /api/music/file/{id},
POST/DELETE /api/admin/music. "Use" copies the track into the project as its soundtrack (`api.useLibraryTrack`), so export,
beats and the editor are unchanged. Shown in editor Audio → Music and on the Soundtrack screen (`editor/MusicLibrary.tsx`).
"Edit for me" + "Upload my clips" (PR #106): one AI call (`POST /api/projects/{pid}/edit-for-me`, backend/edit_for_me.py,
Sonnet via task auto_edit, up to 36 small frames) returns a plan (hook-first order, best part + peak + energy per clip, captions,
text_zone, drop for repeats, music mood, a title per style). The app builds 6 styles from it (frontend/src/editor/autoStyles.ts:
clean, quick, story free; cinematic, hype, luxury premium), so switching styles costs no AI. Premium export needs Pro
(`premium_edits_allowed`: plan pro/business, admin, or env PREMIUM_EDITS_FOR_ALL=1; export 402 on `auto_style`).
Upload flow: New reel → "I already have clips" → /project/[id]/upload (expo-image-picker, up to 20 clips, frames cached in
editor/clipFramesCache.ts) → editor with auto=1. Editing rules adapted from the owner's video-edit skill (best take, cut dead
time, text off faces and inside the Reels safe area: autoStyles SAFE_TOP/SAFE_BOTTOM). Word-based cuts and spoken captions from
that skill need speech-to-text (not set up; owner said no auto captions yet).
Edit for me reads the clips (PR #109, ideas from browser-use/video-use): `backend/clip_analysis.py` downloads each clip
(≤120 MB, 2 at a time, 35 s budget), makes one 6-keyframe filmstrip (960x284, ~360 tokens, replaces separate frames) and a
sound profile (level every 0.1 s: loud moments, quiet cut points). The AI prompt gets both plus story shapes; the plan returns
`cut_points` and autoStyles snaps trims to a quiet moment within 0.35 s. Export: 30 ms audio fade at both ends of every clip
(`_edge_fades`), so plain cuts never click. Still open from video-use: word-level transcript (paid STT) for word cuts/captions,
an AI critic pass on the rendered reel.
Simpler shooting directions + faster Edit for me (PR #111): live director says 2–6 everyday words, one action, no camera
words (DIRECTOR_SYSTEM rules 7–8; max 120 output tokens, scan context 1,200 chars); storyboard instructions ≤8 everyday words;
movement labels say "Turn slowly left" / "Point the phone up slowly". Edit for me: clip reading 3 at a time within 25 s
(mkdtemp + rmtree ignore_errors), music library / premium / beats fetched while the AI works, built-in tracks' beats from bpm
(no download), upload screen reuses the frames it read for thumbnails, app sends at most 3 frames per clip.
Upload flow, ready to post (12 Dec): clips > 15 s give the AI a 12-moment filmstrip (two rows, 960x568, ~730 tokens);
short clips with few keyframes are sampled evenly (`clip_analysis.filmstrip`, `frames_for`, strip `rows`); clip reading
time = 25 s + 1.5 s per clip, max 45 s (app waits 90 s). Arriving with auto=1 shows "Your reel is ready" in
EditForMeTool (`readyToPost`): reel plays, pick a style, "Export and post" → export → final screen (save/share),
"Fine-tune in the editor" keeps the edit open. Premium styles preview free; export needs Pro.
Motion (12 Dec, PRs #131-#133): `src/motion.tsx` (PressScale, FadeUp, Shimmer, useBreath, haptic; all still with Reduce
motion; transform/opacity only, Reanimated UI thread). Edit for me waiting view (own clips + live steps), reel-ready reveal,
style-switch dip (PreviewStage `flashKey`). Camera: `camera/RecordButton.tsx` (morph + SVG ring), `camera/Clapper.tsx`
(clapperboard countdown, `assets/sounds/clapper.wav` synthesized), `camera/MotionGuides.tsx` (LevelLine accelerometer,
FollowDot gyroscope for pans/tilts; phones only; Android ROLL_SIGN to confirm on device). Storyboard `MovePreview`,
final screen `Premiere` (bars part), welcome `LivingBackground` (slow drift + tilt parallax), editor "Hold to compare"
(looks/filter/effects/Edit for me tools; strips look, Adjust and style effects while pressed). Not built (could slow the
app or needs paid Apple): live transition tiles, Dynamic Island export progress.
Hinglish (PR #112): language code `hinglish` (frontend LANGUAGES, server LANGUAGE_NAMES with a "Roman letters, never
Devanagari" description, so every AI reply and the UI translation come out in Hinglish). Voice typing follows the app
language (`i18n.speechLocale`; Hinglish uses en-IN, which writes English letters and handles Hindi words). Storyboard prompt
says descriptions may be Hinglish. Voice typing works on web and phones (PR #114).
Voice typing in the phone app (PR #114): `src/voiceInput.ts` uses the browser's SpeechRecognition on the web and
expo-speech-recognition 3.1.3 (sdk-54 tag; Apple/Google recognizers via its ExpoWebSpeechRecognition wrapper) on iOS/Android,
with permission request; config plugin in app.json (mic + speech permission texts). Needs a development/store build
(not Expo Go); the mic button hides when recognition is unavailable.
Launch compliance (PR #115, owner's checklist 11 Dec): 18+ only (DPDP: under-18 data needs verifiable parent consent).
Sign-up asks date of birth (`src/ageGate.ts`), stores only `user_metadata.adult_confirmed_at`; accounts without it (Google/Apple,
older accounts) go to `/(auth)/age` from the tabs guard; under 18 → account deleted + signed out. Server: POST /projects → 403
without `adult_confirmed`. Privacy/Terms updated (18+, usage events, no screen/keystroke recording). Checked: no session replay
or third-party trackers; only the Supabase publishable key is in the app bundle. Paid plans: follow docs/PAYMENTS_RULES.md
(in-app 2-tap cancel, price/renewal shown, RBI pre-debit notice via Razorpay Subscriptions + our own reminder).
Free iPhone install (PR #117): docs/IPHONE_FREE_INSTALL.md. `npm run iphone` = IOS_PERSONAL_TEAM=1 expo run:ios --device
--configuration Release on the owner's Mac with a free Apple ID (7-day expiry). app.config.js drops `usesAppleSignIn` and uses
IOS_BUNDLE_ID (from frontend/.env.local) for personal-team builds. xtool does not fit (Swift-only; this is React Native).
Security hardening (PR #120, owner's 3-point guide): (1) payments: `backend/payments.py` (Razorpay signature over raw body,
known events/plans only, user from server-set notes, once-only + no out-of-order restore) + docs/PAYMENTS_RULES.md; (2) AI
prompt injection: `UNTRUSTED_TEXT_RULE` added to every system prompt in `chat_once`, AI has no tools and plans are
normalized; Telegram AI replies have links stripped in code; public /ui/translations is single-flight per language with a
60 s pause after failure; (3) previews: Vercel previews are behind Vercel login (checked), and `src/deployEnv.ts` makes
preview builds (VERCEL_ENV=preview) connect to nothing unless PREVIEW_SUPABASE_URL/KEY/PREVIEW_API_URL are set; CORS
allows only the production web origin. `backend/tests/test_security.py`: every non-public route needs sign-in, every
/api/admin route needs an admin, every fetch_project passes the owner.
Security round 2 (PR #121): every FFmpeg/ffprobe run goes through `backend/ffmpeg_safety.py` (run/popen add
`-protocol_whitelist file,pipe,fd` and a media-only `-format_whitelist` before each input; no hls/dash/http), test proves a
disguised playlist upload is refused and no raw subprocess.run remains. Admin = listed AND confirmed email + two-step sign-in
(Supabase TOTP, token `aal2`; `require_admin`; app screen `screens/admin/AdminTwoStep.tsx`; escape hatch ADMIN_REQUIRE_MFA=0
on Render). Web security headers in vercel.json (no framing, nosniff, HSTS, permissions). Passwords ≥8, common ones refused
(`src/passwordRules.ts`). supabase/storage_limits.sql (owner pastes): bucket accepts only video/audio/image/json.
FastAPI 0.110 → 0.167 (Starlette 1.10; 14 known Starlette vulnerabilities gone); FastAPI now nests the /api router, so tests
list routes from `server.app.routes + server.api.routes`. Weekly `.github/workflows/security-audit.yml` (pip-audit, npm audit
critical). Remaining npm "high" findings are inside Expo SDK 54 packages (expo-router/query-string, postcss, tar): fixed by the
next Expo SDK upgrade; `npm audit fix` broke the Android bundle, so do not run it.
Google sign-in live (11 Dec): Google Cloud project `reeldirector`, OAuth client "ReelDirector web sign-in (Supabase)", redirect https://nvpualqjvlymvunodrtn.supabase.co/auth/v1/callback, consent screen In production (basic scopes, no verification); Supabase Google provider on. Secrets are shown once by Google: add a new secret if lost. Apple waits for the $99 account.
Welcome screen (PR #124): `app/(auth)/welcome.tsx` after language and whenever signed out; Google/Apple pills only when on in Supabase (`src/oauth.ts enabledProviders`), email → login (back arrow), Last used tag.
Upload types (PR #123): supabase/storage_limits.sql applied (bucket takes video/audio/image/json only); every app upload sets its type with `src/mediaTypes.ts mediaContentType` (pickers that say octet-stream get the type from the file name).
Security audit (12 Dec, Cloudflare security-audit skill, core unit review; report kept outside the repo): fixed in the
PR below. Rule: any storage path read from `projects.data` is user-written (RLS lets owners write it), so the server signs,
deletes or downloads it only through `is_project_media_path` / `owned_export_path` (export worker, Creatomate status and B-roll,
beat-sync; httpx collapses `../`). Client events may not use server-only names (`analytics.SERVER_ONLY_EVENTS`); alert rules
and the alert feed count only platform `server` rows. Decoders are bounded (clip_analysis `-t`/`-frames:v`, stabilize `-t` +
height cap + anchored probe, preview copies ≤5 min). Requests >25 MB refused (`BodySizeLimit`). Legacy export trims ≤
`MAX_CLIP_SECONDS`, pieces never negative. Visitor rate limit keyed on Render's last X-Forwarded-For (`visitor_address`).
Telegram: token redacted from errors, visitor text without links. App: project ids URL-encoded, sign-in link page shows a
fixed error and asks before replacing a signed-in account, sign-out clears that user's device caches (keeps unsaved edits),
new password ends other sessions. Owner pastes `supabase/storage_limits_v2.sql` (no SVG, 500 MB per file).
Open: PKCE sign-in (`flowType: 'pkce'`; changes Google sign-in and email links, test on the phone first); worth a server-side
premium check that does not rely on the app sending `auto_style` before paid plans launch.
CameraScreen split started in PR #98 (`camera/cameraHelpers.ts`, `camera/IconChip.tsx`; 1,559 → 1,424 lines).

## Owner's Mac setup

- Work folder on the Mac: `~/Documents/reeldirector claude` (clone the repo into it).
- Android phone: Developer options + USB debugging on, connected by USB to the Mac.
- CapCut's website is blocked in India; study Instagram Edits from the owner's screen
  recordings instead.

## Working agreements

- Work on a branch and open pull requests; the owner reviews and merges.
- The owner applies Supabase SQL changes by pasting them into the SQL Editor; ship migrations as new files under `supabase/`.
- The owner tests on an iPhone and reports back with screenshots or recordings.
- Run `npx tsc --noEmit`, `npx eslint .`, `npm run test:flow` (frontend) and `python -m pytest backend/tests` before proposing changes.

## Product direction (Dec 2026)

- The native app (iOS + Android) is the main product; the web app is secondary. Both must have the same features and behave the same. Build every feature for the app first, then check it on the web.
- Testing: the owner connects an Android phone to a Mac; work on the Mac through the Claude desktop app (folder: Documents/reeldirector claude). Build with `npx expo run:android` (dev build) and test on the phone.

## Editor state (Dec 2026)

Shipped (PRs #40–#50):
- Transitions: 39 in tabs (Trending, Basic, Camera, Blur, Light, Glitch, Distort, 3D, Slide, Shape). Overlap model like CapCut/Edits (next clip starts while the previous ends; reel gets shorter). Layer transitions: `src/editor/transitions.ts` (CSS preview) ↔ `backend/render_transitions.py`. Pro per-pixel transitions: `src/editor/glTransitions.ts` (WebGL shaders, `glRenderer.ts`) ↔ `backend/render_fx.py` (NumPy/OpenCV). `tests/test_fx_parity.py` renders the shaders in headless Chrome and compares pixels.
- Export joins clips with keyframes at overlaps, composites overlap frames, crossfades audio (`render_transitions.join_clips`). Final encode veryfast + bitrate cap.
- Web preview engine `src/screens/editor/useWebReel.ts`: pooled <video> elements, one clock, preloading, transitions, motion, stabilization. Native still uses `useReelPlayback` (expo-video, hard cuts) — TO DO.
- Motion keyframes (`motion.ts` ↔ `render_motion.py`), stabilization (server measures shake path, `render_stabilize.py`; preview CSS + export crop), beat snapping (`snap.ts`), sound effects (`backend/sfx`, `make_sfx.py`, `/api/sfx/<name>.m4a`), voice clean-up, smooth slow motion; preview copies for export-only processing (`/api/clips/preview`, `render_preview.py`).
- Editor toolbar: Transitions · Audio (Music / Sound FX / Voice) · Text (+ Captions) · Overlay · Looks; Format in the header. Keep it minimal.

Next steps:
1. Native editor preview on the GPU with `@shopify/react-native-skia` (video + runtime shaders; port the GLSL transitions to SkSL) so the app matches the web: seamless cuts, transitions, motion, stabilization, filters.
2. Camera: `react-native-vision-camera` with native stabilization (cinematic), higher bitrate, 4K/60, HDR.
3. Test everything on the Android phone side by side with the web app.
4. Study Instagram Edits screen recordings from the owner and close gaps.
