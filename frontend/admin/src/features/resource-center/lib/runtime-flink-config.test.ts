import { describe, expect, it } from 'vitest';
import { runtimeFlinkConfigError, runtimeConfigEntries, serializeRuntimeConfigEntries } from './runtime-flink-config';
import { exportRuntime, importRuntime } from './runtime-transfer';
import { formFromFlinkRuntime, normalizeFlinkRuntimeForm } from './resource-center-forms';

describe('runtime Flink configuration', () => {
  it('validates a flat JSON object', () => {
    expect(runtimeFlinkConfigError('{"jobmanager.memory.heap.size":"4096m","web.cancel.enable":true}')).toBeUndefined();
    for (const input of ['[]', 'null', '{', '{"x":1e999}', '{"x":null}', '{"x":{}}', '{" ":1}']) {
      expect(runtimeFlinkConfigError(input)).toBeTruthy();
    }
  });
  it('switches modes without changing scalar types or dropping duplicate/unfinished rows', () => {
    const json = '{"size":"512m","enabled":false,"count":4,"__proto__":"safe"}';
    expect(JSON.parse(serializeRuntimeConfigEntries(runtimeConfigEntries(json)).json!)).toEqual(JSON.parse(json));
    expect(serializeRuntimeConfigEntries([{ key: '', value: '' }]).error).toBeTruthy();
    expect(serializeRuntimeConfigEntries([{ key: 'x', value: '1' }, { key: 'x', value: '2' }]).error).toBeTruthy();
    expect(runtimeFlinkConfigError('{"x":1,"x":2}')).toContain('重复');
    expect(runtimeConfigEntries('{"x":1,"x":2}')).toEqual([]);
    expect(serializeRuntimeConfigEntries([]).json).toBe('{}');
  });
  it('preserves defaults through edit/export/import and sends an explicit clear', () => {
    const runtime = { clusterName: 'test', clusterType: 'kubernetes', deploymentMode: 'application', flinkConfig: '{"jobmanager.memory.off-heap.size":"512m"}' };
    expect(normalizeFlinkRuntimeForm(formFromFlinkRuntime(runtime)).flinkConfig).toBe(runtime.flinkConfig);
    expect(importRuntime(exportRuntime(runtime), []).flinkConfig).toBe(runtime.flinkConfig);
    expect(normalizeFlinkRuntimeForm({ ...formFromFlinkRuntime(runtime), flinkConfig: '' }).flinkConfig).toBe('{}');
    expect(normalizeFlinkRuntimeForm({ ...formFromFlinkRuntime(runtime), clusterType: 'standalone' }).flinkConfig).toBeUndefined();
  });
});
