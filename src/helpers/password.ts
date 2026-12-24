/**
 * Initial passwords the admin hands over. Always meets validatePassword
 * (8–16 chars, lower, upper, digit, one of @.#$!%*?&), and skips look-alike
 * characters (0/O, 1/l/I) since it is often read aloud or retyped.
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

export function generatePassword(length = 12): string {
  const size = Math.min(Math.max(length, 8), 16);
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SPECIAL)];
  while (chars.length < size) chars.push(pick(ALL));
  // Fisher–Yates, so the required characters are not always first.
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = randomIndex(index + 1);
    [chars[index], chars[swap]] = [chars[swap] ?? '', chars[index] ?? ''];
  }
  return chars.join('');
}
