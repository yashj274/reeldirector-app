# Unused code report (8 Dec 2026)

> **Outcome (8 Dec 2026, owner's decision "use what helps, remove the rest"):**
> - **Used instead of removed:** the two translation-status labels in D6. The language screen now shows
>   "Preparing your language…" and a retry message, and the server translates label batches in parallel.
> - **Removed:** A1–A7, B1–B8, C1–C4 (plus their helpers `download_remote_media`, `FAL_KEY`, the `ai_video`
>   rate-limit bucket and an unused `urlparse` import), D1–D5, and the other 65 labels in D6.
> - **Kept:** D7 (the code is used; only the `export` keyword is extra).
> - `expo-web-browser` (B5) is re-added by the Google/Apple sign-in work, which needs it.


Report only: **nothing has been deleted**. Each item was found with a tool (knip for the app,
vulture for the server, plus custom checks) and then confirmed by hand. Reply with the
numbers you want removed, and the removal will go in its own pull request with tests.

Risk: **Safe** = nothing refers to it. **Check** = probably unused, but confirm the intent first.

## A. Whole files nothing uses

| # | File | What it is | Risk |
|---|---|---|---|
| A1 | `frontend/src/ClipVideoPreview.tsx` | Inline video player for shot cards. The storyboard now shows thumbnails instead. | Safe |
| A2 | `frontend/src/editor/textScale.ts` | Text-size helper from an older editor version. | Safe |
| A3 | `frontend/src/utils/storage/` (3 files) | Secure-storage wrapper. The app uses AsyncStorage and Supabase's own session storage. | Safe |
| A4 | `frontend/constants/testIds/` (2 files) | Old list of test IDs; screens write their IDs inline. | Safe |
| A5 | `frontend/assets/fonts/SpaceMono-Regular.ttf` | Font from the Expo starter template; never loaded. | Safe |
| A6 | `frontend/assets/images/app-image.png` | Image never referenced. | Safe |
| A7 | `tests/__init__.py` (repo root) | Empty leftover; real tests live in `backend/tests` and `frontend/tests`. | Safe |

## B. App packages installed but never imported

These add install time (not app size, since unused imports are not bundled).

| # | Package | Risk |
|---|---|---|
| B1 | `date-fns` | Safe |
| B2 | `dayjs` | Safe |
| B3 | `expo-status-bar` | Safe |
| B4 | `expo-symbols` | Safe |
| B5 | `expo-web-browser` | Check: may be needed later for OAuth sign-in (Google/Apple). |
| B6 | `react-native-dotenv` | Safe (config comes from `app.config.js`). |
| B7 | `expo-secure-store` | Safe only together with A3. |
| B8 | `expo-doctor` (dev) | Check: a diagnostic tool you can run by hand; harmless. |

## C. Server endpoints the app never calls

| # | Endpoint | What it does | Risk |
|---|---|---|---|
| C1 | `GET /api/capabilities` | Lists which optional providers are configured. | Check: handy for debugging. |
| C2 | `GET /api/templates` | Server copy of the templates; the app has its own list. | Safe |
| C3 | `POST /api/projects/{id}/ai-video` + `GET …/ai-video/{job}` | fal.ai text-to-video clips. No button in the app uses it. | Check: keep if you plan an "AI B-roll" feature. |
| C4 | `POST /api/projects/{id}/clips/retake` | Server-side retake; the app now does retakes directly in Supabase. | Safe |

## D. Small leftovers inside files

| # | Where | What | Risk |
|---|---|---|---|
| D1 | `backend/server.py` | `ProjectOut` and `ShotPatch` classes, never used. | Safe |
| D2 | `frontend/src/editor/fonts.ts` | `DEFAULT_FONT_ID`, never used. | Safe |
| D3 | `frontend/src/editor/textStyles.ts` | `getTextStyle()`, never called. | Safe |
| D4 | `frontend/src/editor/types.ts` | `ASPECT_SIZES`, never used. | Safe |
| D5 | Style rules never applied | `ClipReview.tsx`: `badgeText`; `NewProjectScreen.tsx`: `recommendationStatus`, `recommendationText`; `ProjectScreen.tsx`: `shot`. | Safe |
| D6 | `frontend/src/i18n.ts` | 67 labels no screen shows any more (left from earlier screen versions), e.g. `editor_title`, `clip_order_help`, `sound_mix_help`, `shot_saved_counter`, `scan_views_captured`, `translation_loading`. Full list below. | Safe, but each removal must also drop it from the server's translation list. |
| D7 | 30+ helpers in `frontend/src/editor/*` are `export`ed but only used inside their own file. | Not waste (the code is used), just tidier without `export`. | Optional |

### D6 full list

continue_shooting, ai_scan, edit_export, render_final, share_reel, give_reel_name, ai_setup_ready,
ai_setup_fallback, create_project, reshoot, clip_filter, overall_look, title_text, sound_mix,
export_format, save_edit, edits_saved, render_upload_ready, editor_title, editor_heading,
editor_subheading, clip_order_trims, clip_order_help, ai_clip, recorded_clip, preview_opening_title,
preview_selected_filter, included_final, skipped_final, overall_grade, title_overlay_help,
sound_mix_help, export_help, record_clip_to_edit, type_title, font, placement_size_color,
original_clip_audio, add_soundtrack, frame_clips, fill_frame, fit_whole_clip, frame_rate,
clips_in_edit, estimated_length, export_size, title_required_error, no_projects, allow_library_save,
camera_mic_title, camera_permission_copy, checking_clip_frame, shot_saved_counter, next_shot_counter,
video_mode, edit_filters_text_trim, scan_scene, scan_views_captured, lighting, composition,
suggested_shots, generating_story, blur, your_shot, next_shot, translation_loading, translation_failed

## Not waste (flagged by tools, but needed)

- `frontend/metro.config.js`: used by the bundler.
- The many API route functions in `server.py`: called over HTTP, not from Python.
- `render-jobs` and `creatomate-renders` status endpoints: called with a dynamic path.
- `docs/screenshots/` (2.2 MB): before/after pictures from editor pull requests; documentation only.
