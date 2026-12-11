-- Security (11 Dec 2026): the project-media bucket accepts only media files and the music
-- catalog (JSON). Anything else (web pages, scripts, programs) is refused by Supabase itself.
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once.
update storage.buckets
set allowed_mime_types = array['video/*', 'audio/*', 'image/*', 'application/json']
where id = 'project-media';

-- Check: should show the four types above.
select id, allowed_mime_types, file_size_limit from storage.buckets where id = 'project-media';
