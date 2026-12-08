# Phone-ready HTTPS deployment

The web app can be installed from Safari or Chrome once it is served from an HTTPS address. HTTPS also allows the browser camera preview that is blocked on the local Wi-Fi preview.

## What this project is prepared to deploy

- `frontend/` builds a single-page web app and includes a Home Screen manifest and app icons.
- `render.yaml` describes the FastAPI video/AI backend. Render asks for its secrets during setup; do not put them in Git.
- `frontend/vercel.json` builds the web app and routes app pages such as `/login` back to its single-page entry point.
- Supabase continues to hold accounts, projects, and private video files.

## Deployment steps

1. Put this project in a private GitHub repository. The root `.gitignore` excludes local `.env` files, dependency folders, and build output.
2. In Render, create a Blueprint from that repository and select `render.yaml`. Enter `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `ANTHROPIC_API_KEY` in Render's secret fields. Keep every service key out of the frontend.
   - **AI provider.** The backend uses Claude whenever `ANTHROPIC_API_KEY` is set. Create the key in the [Claude Console](https://platform.claude.com/settings/keys) under the organization that holds your API credits. `CLAUDE_FAST_MODEL` (default `claude-haiku-5-5`) runs live director guidance, clip quality and project recommendations; `CLAUDE_SMART_MODEL` (default `claude-sonnet-5-5`) runs storyboards, environment scans, shot regeneration, AI auto-edit and UI translations. `GEMINI_API_KEY` is optional and is used only when `ANTHROPIC_API_KEY` is empty; leave it blank once Claude is set up. `GET /` on the API reports `ai_provider` so you can confirm which one is live after a deploy.
   - To switch an existing Render service, open **reeldirector-api → Environment**, add `ANTHROPIC_API_KEY`, and save; Render redeploys automatically. Syncing the Blueprint also adds the two model variables.
   - To enable the admin console, set `ADMIN_EMAILS` on the Render service to the comma-separated sign-in email addresses allowed to administer the app. Leave it empty to disable admin access. The backend checks this allowlist on every admin request; user-editable profile metadata cannot grant admin access.
   - `CORS_ALLOWED_ORIGINS` (comma-separated) lists the browser origins allowed to call the API. It defaults to `https://reeldirector-web.vercel.app,reeldirector://`; add any custom web domain here. For local Expo web development, set `CORS_ALLOWED_ORIGIN_REGEX=^http://localhost:\d+$` in `backend/.env` (not on Render). Native iOS/Android builds are not affected by CORS.
   - AI endpoints are rate-limited per user. Defaults per 10 minutes: recommendations 30, storyboard/regenerate 20, scan 10, live director 60, clip review 60, auto-edit 10; AI video 5 per hour; and 400 AI requests per user per day across all features. Override with `AI_LIMIT_RECOMMENDATIONS_PER_10MIN`, `AI_LIMIT_STORYBOARD_PER_10MIN`, `AI_LIMIT_SCAN_PER_10MIN`, `AI_LIMIT_DIRECTOR_PER_10MIN`, `AI_LIMIT_CLIP_QUALITY_PER_10MIN`, `AI_LIMIT_AUTO_EDIT_PER_10MIN`, `AI_LIMIT_AI_VIDEO_PER_HOUR` and `AI_LIMIT_DAILY_PER_USER`. Limits are kept in the API process's memory, so they reset on restart and assume a single API instance.
3. Wait for the `reeldirector-api` service to deploy. Copy its HTTPS URL, usually `https://reeldirector-api.onrender.com`.
4. In Vercel, import the same repository and set the project root to `frontend/`. Add these build environment variables in Vercel:
   - `EXPO_PUBLIC_SUPABASE_URL` — the existing Supabase project URL.
   - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — the existing Supabase publishable key.
   - `REELDIRECTOR_API_URL` — the Render HTTPS URL from step 3.
5. Deploy the Vercel project and copy its HTTPS address.
6. In Supabase **Authentication → URL Configuration**, set the Site URL to the Vercel address and allow redirects to `https://<your-vercel-domain>/**`.
7. Open the HTTPS app on the phone. On iPhone, use Safari's **Share → Add to Home Screen**. On Android, use Chrome's **Install app** option. Allow camera and microphone when prompted.

The current local `.local` preview and these deployment settings are separate. Deploying requires connecting the source to GitHub and signing in to the hosting dashboards. Free hosting plans may sleep or be resource-limited; large video renders can need a paid backend plan.

## Built-in video editing

The built-in FFmpeg renderer is the default. It handles clip order, trims, splits, speed, filters, real fonts, six title animations, timed and positioned captions, B-roll image overlays, original audio, music, voiceover, aspect ratio, resolution, and frame rate. It needs no video-provider account or per-render fee. Claude is used for storyboards and scene direction; exports do not call the AI provider.

Run `supabase/render_jobs.sql` in the existing Supabase project's SQL Editor before deploying this version. It creates a private queue and three functions available only to the backend service role. It does not change existing project or media access policies.

The updated app sends `async_export: true` to `POST /api/projects/{id}/export`, which validates the edit and returns a job ID immediately. The app polls `GET /api/projects/{id}/render-jobs/{job_id}` for status and downloads the completed MP4 from private Supabase storage. Reopening Export with the same edit resumes the existing job, or reuses its finished video. Export completion merges only the result into the project, preserving edits made during rendering. Older installed clients without this flag receive the finished result in their original request; rendering still runs in the worker, but these clients need an update to get background status and reconnection support.

By default the API supervises a separate worker process, which renders one reel at a time. The durable queue stays in Supabase across API/worker restarts. Jobs have a heartbeat and retry at most three times; crashed workers' jobs become claimable after 90 seconds. This uses the existing service and adds no Redis or provider subscription. Large media downloads and uploads stream through disk instead of loading the whole reel into memory.

For local use, start the backend normally; it starts its worker automatically. To run the worker on a separate machine later, set `RENDER_WORKER_AUTOSTART=0` on the API and run `python render_worker.py` on that machine with the same `SUPABASE_URL` and `SUPABASE_SECRET_KEY`. No API key belongs in the frontend. The same secret files remain excluded from Git.

The first version bounds reels to 10 minutes, 100 clips, 20 B-roll images, 512 MB per source clip, 30 MB per audio file, and 2 GB of source clips per job. A user can have two active exports, and the global waiting queue is capped at 100. Finished job records expire after a week; the current video remains in project storage. Output size must also fit your Supabase bucket's upload limit.

The worker uses one FFmpeg encoding thread to limit contention. Running it as a process isolates render failures, but it still shares the machine's CPU and memory. A sleeping free host can delay jobs until it wakes; always-on hosting and heavier workloads can have infrastructure costs. Phone filter previews currently use simplified color overlays; web preview and FFmpeg use matching CSS filter values. Use exported output to judge exact colors on native devices.

Creatomate remains an optional renderer if `CREATOMATE_API_KEY` is configured. It is not needed for the default export path.

## Separate export worker (before launch)

Exports normally run inside the API service. On a small instance a long export can
slow live AI guidance for everyone, so before launch run exports on their own worker:

1. Render dashboard → **New → Background Worker** → connect `yashj274/reeldirector-app`.
2. Name `reeldirector-export-worker`, region **Singapore**, **Root Directory** `backend`.
3. Build command `pip install -r requirements.txt`, start command `python render_worker.py`.
4. Instance type **Starter**.
5. Environment: copy `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (and `CREATOMATE_API_KEY` if you use it)
   from `reeldirector-api`; add `PYTHON_VERSION` = `3.11.11`.
6. When the worker log shows "Export worker … started; polling for render jobs", open `reeldirector-api` → Environment and set
   `RENDER_WORKER_AUTOSTART` = `0`, then save (the API restarts without its built-in worker).

Rollback: set `RENDER_WORKER_AUTOSTART` back to `1` on the API and suspend the worker.
Jobs are claimed with a lease, so running both for a while is safe.

## User plans (free / pro / business)

A user's plan is read only from Supabase `app_metadata`, which users cannot change
themselves (unlike `user_metadata`). To change someone's plan, run this in Supabase →
SQL Editor (replace the email and plan):

```sql
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"plan": "pro"}'::jsonb
 where email = 'person@example.com';
```

Allowed values: `free`, `pro`, `business`. Anything else is treated as `free`.
When paid plans launch, the payment webhook should set this same field server-side.
