import { describe, expect, it } from 'vitest';
import { formatJsonObject, validateJsonObject, normalizeFlinkRuntimeForm, formFromFlinkRuntime, normalizeStarRocksForm } from '@/features/resource-center/lib/resource-center-forms';

it('submits valid StarRocks enablement even when editing legacy connection status', () => {
  for (const status of ['UNTESTED', 'UNREACHABLE', 'ACTIVE', 'INACTIVE', undefined]) {
    const saved = normalizeStarRocksForm({
      connectionName: 'starrocks4.1', feAddress: '192.168.103.170', username: 'root',
      defaultDatabase: 'new_database', description: 'keep description', status,
    });
    expect(saved.status).toBe(status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE');
    expect(saved.defaultDatabase).toBe('new_database');
    expect(saved.description).toBe('keep description');
    expect(saved.password).toBeUndefined();
  }
});

it('round trips Session capacity, explicitly clears it, and omits it for Application', () => {
  const form = formFromFlinkRuntime({ clusterName: 'session', clusterType: 'kubernetes', deploymentMode: 'session', maxTaskManagers: 3 });
  expect(normalizeFlinkRuntimeForm(form).maxTaskManagers).toBe(3);
  expect(normalizeFlinkRuntimeForm({ ...form, maxTaskManagers: null }).maxTaskManagers).toBeNull();
  expect(normalizeFlinkRuntimeForm({ ...form, deploymentMode: 'application' }).maxTaskManagers).toBeUndefined();
});

it('omits disabled Gateway drafts without mutating them', () => {
  const form = formFromFlinkRuntime({ clusterName: 'session', clusterType: 'kubernetes', deploymentMode: 'session', gatewayAutoStart: false, gatewayCpuRequest: NaN, gatewayHeapMiB: 99999 });
  const saved = normalizeFlinkRuntimeForm(form);
  expect(saved).not.toHaveProperty('gatewayCpuRequest');
  expect(saved).not.toHaveProperty('gatewayHeapMiB');
  expect(form.gatewayHeapMiB).toBe(99999);
  expect(normalizeFlinkRuntimeForm({ ...form, gatewayAutoStart: true }).gatewayHeapMiB).toBe(99999);
});

it('preserves disabled Gateway auto-start and defaults legacy runtimes to enabled', () => {
  const runtime = { clusterName: 'session', clusterType: 'kubernetes', deploymentMode: 'session' };
  expect(normalizeFlinkRuntimeForm(formFromFlinkRuntime({ ...runtime, gatewayAutoStart: false })).gatewayAutoStart).toBe(false);
  expect(normalizeFlinkRuntimeForm(formFromFlinkRuntime(runtime)).gatewayAutoStart).toBe(true);
});

it('does not rewrite legacy JM/TM quantities or CPU when editing unrelated fields', () => {
  for (const deploymentMode of ['session', 'application']) {
    const form = formFromFlinkRuntime({ clusterName: 'legacy', clusterType: 'kubernetes', deploymentMode,
      defaultJobManagerMemory: '2Gi', defaultTaskManagerMemory: '1024Mi', defaultJobManagerCpu: 0.5, defaultTaskManagerCpu: 0.5 });
    const saved = normalizeFlinkRuntimeForm({ ...form, description: 'description only' });
    expect(saved.defaultJobManagerMemory).toBe('2Gi');
    expect(saved.defaultTaskManagerMemory).toBe('1024Mi');
    expect(saved.defaultJobManagerCpu).toBe(0.5);
    expect(saved.defaultTaskManagerCpu).toBe(0.5);
  }
});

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
