import { describe, expect, it } from 'vitest';
import { isChunkLoadError } from '@/lib/chunk-load-error';

describe('isChunkLoadError', () => {
  it('recognizes webpack chunk failures', () => {
    expect(isChunkLoadError(new Error('Loading chunk 172 failed.'))).toBe(true);
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 172 failed.' })).toBe(true);
  });

  it('recognizes failed dynamic imports', () => {
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(true);
  });

  it('ignores unrelated application errors', () => {
    expect(isChunkLoadError(new Error('Request failed with status 500'))).toBe(false);
  });
});
