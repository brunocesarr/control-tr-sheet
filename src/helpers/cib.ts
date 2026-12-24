/**
 * CIB (Cadastro Imobiliário Brasileiro), the code that replaced the NIRF for
 * rural properties: 7 positions plus a check digit, written 0.000.000-0.
 *
 * Numeric codes (every former NIRF) are checked with the NIRF rule:
 * modulo 11, weights 8…2 from left to right; remainder 0 or 1 → 0, else
 * 11 − remainder.
 *
 * Alphanumeric codes, issued once the numeric range ran out, follow another
 * rule that is not implemented here: they are reported as 'unchecked',
 * never as wrong.
 *
 * Advisory only. A CIB that fails the check is flagged, never refused, so a
 * typo already in the sheet stays editable. Pure: client and server.
 */
export type CibCheck = 'valid' | 'invalid' | 'unchecked' | 'empty';

const WEIGHTS = [8, 7, 6, 5, 4, 3, 2] as const;

/** Uppercase, without dots, hyphens or spaces. */
export function compactCib(value: string | null | undefined): string {
  return (value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/** Check digit of a 7-digit numeric base, or null for anything else. */
export function cibCheckDigit(base: string): number | null {
  if (!/^\d{7}$/.test(base)) return null;
  let sum = 0;
  for (let index = 0; index < WEIGHTS.length; index += 1) {
    sum += Number(base.charAt(index)) * WEIGHTS[index]!;
  }
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

export function checkCib(value: string | null | undefined): CibCheck {
  const code = compactCib(value);
  if (!code) return 'empty';

  if (/^\d{1,8}$/.test(code)) {
    // Spreadsheets drop the leading zeros of numbers: 0.123.456-0 can come
    // back as 1234560.
    const digits = code.padStart(8, '0');
    return cibCheckDigit(digits.slice(0, 7)) === Number(digits.charAt(7)) ? 'valid' : 'invalid';
  }

  if (/^[0-9A-Z]{8}$/.test(code)) return 'unchecked';
  return 'invalid';
}
