// Password rules for sign-up and reset. Supabase also checks the minimum length on its side
// (Auth → Providers → Email → minimum password length, set it to 8).
// No React imports: tests run this file directly.
export const MIN_PASSWORD = 8;

// The most common passwords (and their obvious variants) that attackers try first.
const COMMON = new Set([
  '12345678', '123456789', '1234567890', '87654321', 'password', 'password1', 'password123', 'passw0rd',
  'qwertyui', 'qwerty123', 'qwertyuiop', '11111111', '00000000', 'iloveyou', 'abcd1234', 'abc12345',
  'welcome1', 'admin123', 'letmein1', 'sunshine', 'princess', 'football', 'baseball', 'superman',
  'india123', 'reeldirector', 'asdfghjk', 'zxcvbnm1', '1q2w3e4r', 'aa123456', 'india@123',
]);

/** null when fine, otherwise what to fix. */
export function passwordProblem(password: string, email = ''): string | null {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) return 'That password is too easy to guess. Try a longer phrase.';
  const name = email.split('@')[0].toLowerCase();
  if (name.length >= 4 && lower.includes(name)) return 'Don’t use your email name in your password.';
  return null;
}
