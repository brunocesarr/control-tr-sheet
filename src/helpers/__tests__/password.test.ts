import { describe, expect, it } from 'vitest';

import { generatePassword } from '@/helpers/password';
import { validatePassword } from '@/helpers/validators';

describe('generatePassword', () => {
  it('always meets the password rules', () => {
    for (let index = 0; index < 500; index += 1) {
      expect(validatePassword(generatePassword())).toBe(true);
    }
  });

  it('honours the length, clamped to 8–16', () => {
    expect(generatePassword(10)).toHaveLength(10);
    expect(generatePassword(4)).toHaveLength(8);
    expect(generatePassword(40)).toHaveLength(16);
  });

  it('skips look-alike characters', () => {
    const sample = Array.from({ length: 200 }, () => generatePassword()).join('');
    expect(sample).not.toMatch(/[0O1lI]/);
  });
});
