import { describe, expect, it } from 'vitest';

import { PRODUCER_SLUG_PATTERN, producerSlug } from '@/helpers/producer-slug';

describe('producerSlug', () => {
  it('ignores formatting, so every row of a producer shares one slug', () => {
    expect(producerSlug('390.533.447-05')).toBe(producerSlug('39053344705'));
    expect(producerSlug('11.222.333/0001-81')).toBe(producerSlug('11222333000181'));
  });

  it('tells producers apart', () => {
    expect(producerSlug('390.533.447-05')).not.toBe(producerSlug('529.982.247-25'));
  });

  it('is short and URL-safe, without the document in it', () => {
    const slug = producerSlug('390.533.447-05');
    expect(slug).toMatch(PRODUCER_SLUG_PATTERN);
    expect(slug).not.toContain('39053');
  });

  it('is null without a document', () => {
    expect(producerSlug('')).toBeNull();
    expect(producerSlug(undefined)).toBeNull();
  });
});
