// Age check (India's DPDP Act 2023: a child is anyone under 18, and a child's data needs a
// parent's verifiable consent). ReelDirector is for adults, so sign-up asks for the date of
// birth and stops under-18s. Only the confirmation time is stored, never the birth date.
// No React imports: tests run this file directly.
export const ADULT_AGE = 18;

/** "DD/MM/YYYY" (also "-" or "." between) → a real calendar date, or null. */
export function parseBirthDate(text: string): Date | null {
  const match = text.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

/** Whole years old on `today`. */
export function ageOn(birth: Date, today: Date = new Date()): number {
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const before = today.getUTCMonth() < birth.getUTCMonth()
    || (today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() < birth.getUTCDate());
  if (before) age -= 1;
  return age;
}

export type AgeAnswer = 'invalid' | 'future' | 'child' | 'adult';

export function checkBirthDate(text: string, today: Date = new Date()): AgeAnswer {
  const birth = parseBirthDate(text);
  if (!birth || birth.getUTCFullYear() < 1900) return 'invalid';
  if (birth.getTime() > today.getTime()) return 'future';
  return ageOn(birth, today) >= ADULT_AGE ? 'adult' : 'child';
}

/** Types the slashes for you: "0512" → "05/12". */
export function formatBirthInput(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
}

export function isAdultConfirmed(metadata: Record<string, unknown> | null | undefined): boolean {
  return typeof metadata?.adult_confirmed_at === 'string' && !!metadata.adult_confirmed_at;
}
