import { describe, expect, it } from 'vitest';
import { formatJsonObject, validateJsonObject, normalizeFlinkRuntimeForm, formFromFlinkRuntime } from '@/features/resource-center/lib/resource-center-forms';

describe('runtime modes', () => {
  it('preserves Session when opening and saving a Kubernetes runtime', () => {
    const form = formFromFlinkRuntime({ clusterName: 'shared', clusterType: 'kubernetes', deploymentMode: 'session', image: 'flink:2.2.1', checkpointDir: 's3://state/checkpoints' });
    const saved = normalizeFlinkRuntimeForm(form);
    expect(saved.deploymentMode).toBe('session');
    expect(saved.checkpointDir).toBe('s3://state/checkpoints');
    expect(saved.address).toBeUndefined();
    expect(saved.gatewayAddress).toBeUndefined();
  });
  it('keeps Application and Standalone separate', () => {
    expect(normalizeFlinkRuntimeForm(formFromFlinkRuntime({ clusterName: 'app', clusterType: 'kubernetes', deploymentMode: 'application' })).deploymentMode).toBe('application');
    const saved = normalizeFlinkRuntimeForm(formFromFlinkRuntime({ clusterName: 'existing', clusterType: 'standalone', address: 'http://jm:8081', gatewayAddress: 'http://gw:8083' }));
    expect(saved.address).toBe('http://jm:8081');
    expect(saved.gatewayAddress).toBe('http://gw:8083');
  });
});

describe('Paimon advanced options JSON', () => {
  it('formats a JSON object with two-space indentation', () => {
    expect(formatJsonObject('{"s3.endpoint":"http://rustfs:9000","s3.path.style.access":"true"}')).toBe(`{
  "s3.endpoint": "http://rustfs:9000",
  "s3.path.style.access": "true"
}`);
  });

  it('keeps invalid input so the user can correct it', () => {
    expect(formatJsonObject('{"s3.endpoint":')).toBe('{"s3.endpoint":');
    expect(validateJsonObject('{"s3.endpoint":')).toBe('JSON 格式不正确');
  });

  it('only accepts JSON objects', () => {
    expect(validateJsonObject('["value"]')).toBe('请输入 JSON 对象');
    expect(validateJsonObject('')).toBeUndefined();
  });
});
