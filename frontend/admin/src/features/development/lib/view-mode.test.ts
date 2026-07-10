import { describe, expect, it } from 'vitest';
import { normalizeViewMode } from '@/features/development/lib/view-mode';

describe('development view mode', () => {
  it('accepts scalar and repeated query values', () => {
    expect(normalizeViewMode('develop')).toBe('develop');
    expect(normalizeViewMode(['ops', 'develop'])).toBe('ops');
  });

  it('rejects unsupported values', () => {
    expect(normalizeViewMode('invalid')).toBeNull();
    expect(normalizeViewMode(undefined)).toBeNull();
  });
});
