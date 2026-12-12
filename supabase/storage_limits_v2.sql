-- Security audit (12 Dec 2026): tighter rules for the project-media bucket.
-- 1. Pictures: only the photo formats the app uploads. `image/*` also allowed SVG, a picture
--    format that can carry scripts.
-- 2. Size: one file can be at most 500 MB (the app's longest clips are far smaller). Supabase's
--    project-wide upload limit (Settings → Storage) still applies on top and may be lower.
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once.
update storage.buckets
set allowed_mime_types = array[
      'video/*', 'audio/*',
      'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
      'application/json'
    ],
    file_size_limit = 500 * 1024 * 1024
where id = 'project-media';

-- Check: should show the types above and 524288000.
select id, allowed_mime_types, file_size_limit from storage.buckets where id = 'project-media';
