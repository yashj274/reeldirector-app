/**
 * The name to greet someone by, from their profile, or null when there is none.
 * Never an email address or the start of one (e.g. "yashw" for yashw…@gmail.com):
 * those read as a bug, so the greeting falls back to "Hey there".
 */
export function displayFirstName(user: { email?: string | null; user_metadata?: Record<string, any> | null } | null | undefined): string | null {
  const metadata = user?.user_metadata || {};
  const raw = [metadata.display_name, metadata.name, metadata.full_name]
    .find((value) => typeof value === 'string' && value.trim());
  if (!raw) return null;
  const name = String(raw).trim().replace(/\s+/g, ' ');
  if (name.includes('@')) return null;
  const local = String(user?.email || '').split('@')[0].toLowerCase();
  const lower = name.toLowerCase();
  if (local && lower === local) return null;
  // A single lowercase word that the email starts with was almost certainly cut from the email.
  if (local && !name.includes(' ') && name === lower && local.startsWith(lower)) return null;
  return name.split(' ')[0];
}
