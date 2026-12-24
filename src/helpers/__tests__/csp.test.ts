import { describe, expect, it } from 'vitest';

import { buildContentSecurityPolicy, createNonce } from '@/helpers/csp';

const directive = (policy: string, name: string) =>
  policy.split('; ').find((part) => part.startsWith(`${name} `)) ?? '';

describe('createNonce', () => {
  it('is base64 and different every time', () => {
    const first = createNonce();
    expect(first).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(createNonce()).not.toBe(first);
  });
});

describe('buildContentSecurityPolicy', () => {
  it('allows only nonced scripts in production', () => {
    const scripts = directive(buildContentSecurityPolicy('abc123'), 'script-src');
    expect(scripts).toContain("'nonce-abc123'");
    expect(scripts).toContain("'strict-dynamic'");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
  });

  it('keeps the rest of the policy locked down', () => {
    const policy = buildContentSecurityPolicy('abc123');
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(directive(policy, 'connect-src')).not.toContain('ws:');
  });

  it('adds eval and websockets for Fast Refresh in dev', () => {
    const policy = buildContentSecurityPolicy('abc123', { isDev: true });
    expect(directive(policy, 'script-src')).toContain("'unsafe-eval'");
    expect(directive(policy, 'connect-src')).toContain('ws:');
  });
});
