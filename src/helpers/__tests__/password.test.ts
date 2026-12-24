import { describe, expect, it } from 'vitest';

import { generatePassword } from '@/helpers/password';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validatePassword } from '@/helpers/validators';

describe('generatePassword', () => {
  it('always meets the password rules', () => {
    for (let index = 0; index < 500; index += 1) {
      expect(validatePassword(generatePassword())).toBe(true);
    }
  });

  it('defaults to the minimum length', () => {
    expect(generatePassword()).toHaveLength(PASSWORD_MIN_LENGTH);
  });

  it('honours the length, clamped to the policy limits', () => {
    expect(generatePassword(20)).toHaveLength(20);
    expect(generatePassword(4)).toHaveLength(PASSWORD_MIN_LENGTH);
    expect(generatePassword(500)).toHaveLength(PASSWORD_MAX_LENGTH);
    expect(generatePassword(Number.NaN)).toHaveLength(PASSWORD_MIN_LENGTH);
  });

  it('skips look-alike characters', () => {
    const sample = Array.from({ length: 200 }, () => generatePassword()).join('');
    expect(sample).not.toMatch(/[0O1lI]/);
  });
});
