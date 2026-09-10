import { describe, expect, it } from 'vitest';
import { formatBackendUtcDuration } from './date';

describe('formatBackendUtcDuration', () => {
  it('formats long durations with readable units', () => {
    expect(formatBackendUtcDuration('2026-01-01T00:00:00Z', '2026-01-01T00:36:02Z')).toBe('36分 2秒');
    expect(formatBackendUtcDuration('2026-01-01T00:00:00Z', '2026-01-02T01:02:03Z')).toBe('1天 1时 2分 3秒');
  });

  it('keeps a minimum visible duration for identical timestamps', () => {
    expect(formatBackendUtcDuration('2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')).toBe('1秒');
  });
});
