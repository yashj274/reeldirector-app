/**
 * The storage bucket accepts only video/*, audio/*, image/* and application/json
 * (supabase/storage_limits.sql). Some phone pickers label a real song or video as
 * "application/octet-stream" or leave the type empty, so work the type out from the
 * file name when the picker's label is not a media type.
 */
export type MediaKind = 'video' | 'audio' | 'image';

const BY_EXTENSION: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', flac: 'audio/flac', caf: 'audio/x-caf', amr: 'audio/amr',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif',
};

const FALLBACK: Record<MediaKind, string> = { video: 'video/mp4', audio: 'audio/mpeg', image: 'image/jpeg' };

export function mediaContentType(kind: MediaKind, given?: string | null, name?: string | null): string {
  const clean = (given || '').split(';')[0].trim().toLowerCase();
  if (clean.startsWith(`${kind}/`)) return clean;
  const extension = (name || '').toLowerCase().match(/\.([a-z0-9]{1,5})(?:\?.*)?$/)?.[1] || '';
  const guessed = BY_EXTENSION[extension];
  if (guessed && guessed.startsWith(`${kind}/`)) return guessed;
  // An .mp4 / .m4a picked as music is audio in an MP4 box.
  if (kind === 'audio' && (extension === 'mp4' || extension === 'm4v')) return 'audio/mp4';
  return FALLBACK[kind];
}
