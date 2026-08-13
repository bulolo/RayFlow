import { describe, expect, it } from 'vitest';
import { resolveCheckpointRestorePath, resolveCheckpointSize, resolveSavepointRestorePath } from './savepoints-panel';
import { formatBytes } from './shared';

describe('resolveSavepointRestorePath', () => {
  it('only accepts the concrete location of a completed savepoint', () => {
    expect(resolveSavepointRestorePath({ status: 'COMPLETED', location: 's3://bucket/savepoint-1' }))
      .toBe('s3://bucket/savepoint-1');
    expect(resolveSavepointRestorePath({ status: 'TRIGGERED', location: 's3://bucket/savepoint-old' }))
      .toBe('');
    expect(resolveSavepointRestorePath({ status: 'COMPLETED' })).toBe('');
  });
});

describe('resolveCheckpointRestorePath', () => {
  it('only accepts the external path of a completed checkpoint', () => {
    expect(resolveCheckpointRestorePath({ status: 'COMPLETED', external_path: 's3://bucket/chk-1' }))
      .toBe('s3://bucket/chk-1');
    expect(resolveCheckpointRestorePath({ status: 'FAILED', external_path: 's3://bucket/chk-old' }))
      .toBe('');
    expect(resolveCheckpointRestorePath({ status: 'COMPLETED' })).toBe('');
  });
});

describe('resolveCheckpointSize', () => {
  it('supports current and legacy Flink checkpoint size fields', () => {
    expect(resolveCheckpointSize({ checkpointed_size: 1024, state_size: 2048 })).toBe(2048);
    expect(resolveCheckpointSize({ checkpointed_size: 0, state_size: 2048 })).toBe(2048);
    expect(resolveCheckpointSize({ state_size: 1024 })).toBe(1024);
    expect(resolveCheckpointSize({ checkpointed_size: 0, state_size: 0 })).toBe(0);
    expect(resolveCheckpointSize({ checkpointed_size: '', state_size: null })).toBeUndefined();
  });

  it('shows a reported zero size instead of treating it as missing', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(undefined)).toBe('-');
    expect(formatBytes(-1)).toBe('-');
  });
});
