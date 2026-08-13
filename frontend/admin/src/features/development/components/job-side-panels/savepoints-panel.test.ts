import { describe, expect, it } from 'vitest';
import { resolveSavepointRestorePath } from './savepoints-panel';

describe('resolveSavepointRestorePath', () => {
  it('only accepts the concrete location of a completed savepoint', () => {
    expect(resolveSavepointRestorePath({ status: 'COMPLETED', location: 's3://bucket/savepoint-1' }))
      .toBe('s3://bucket/savepoint-1');
    expect(resolveSavepointRestorePath({ status: 'TRIGGERED', location: 's3://bucket/savepoint-old' }))
      .toBe('');
    expect(resolveSavepointRestorePath({ status: 'COMPLETED' })).toBe('');
  });
});
