import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/helpers/validators';

/**
 * Initial passwords the admin hands over. Always meets validatePassword
 * (PASSWORD_MIN_LENGTH–PASSWORD_MAX_LENGTH chars, lower, upper, digit,
 * symbol), and skips look-alike characters (0/O, 1/l/I) since it is often
 * read aloud or retyped.
 *
 * The symbol set stays small on purpose: these are typed by hand once, and
 * every character here is easy to find on a phone keyboard.
 */
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SPECIAL = '@#$!%*?&';
const ALL = LOWER + UPPER + DIGITS + SPECIAL;

function randomIndex(max: number): number {
  // Rejection sampling: no modulo bias.
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    const value = buffer[0] ?? 0;
    if (value < limit) return value % max;
  }
}

const pick = (set: string) => set.charAt(randomIndex(set.length));

export function generatePassword(length = PASSWORD_MIN_LENGTH): string {
  const requested = Math.trunc(length) || PASSWORD_MIN_LENGTH;
  const size = Math.min(Math.max(requested, PASSWORD_MIN_LENGTH), PASSWORD_MAX_LENGTH);
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SPECIAL)];
  while (chars.length < size) chars.push(pick(ALL));
  // Fisher–Yates, so the required characters are not always first.
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = randomIndex(index + 1);
    [chars[index], chars[swap]] = [chars[swap] ?? '', chars[index] ?? ''];
  }
  return chars.join('');
}
