import { describe, expect, it } from 'vitest';
import { safeLoginRedirect } from '@/shared/auth/redirect';

describe('safeLoginRedirect', () => {
  it('allows local absolute paths', () => {
    expect(safeLoginRedirect('/development?job=12')).toBe('/development?job=12');
  });

  it.each([null, '', 'https://example.com', '//example.com', 'javascript:alert(1)', '/ok\nLocation: bad', '/login', '/login?redirect=/'])(
    'rejects unsafe redirect %s',
    (value) => expect(safeLoginRedirect(value)).toBe('/'),
  );
});
