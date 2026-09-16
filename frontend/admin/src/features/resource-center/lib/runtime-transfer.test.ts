import { expect, it } from 'vitest';
import { exportRuntime, importRuntime, runtimeFileLimit } from './runtime-transfer';
import { normalizeFlinkRuntimeForm } from './resource-center-forms';

const session = { id: 6, clusterName: 'k8s-session', clusterType: 'kubernetes', deploymentMode: 'session',
  clusterScope: 'PLATFORM', status: 'RUNNING', gatewayStatus: 'RUNNING', kubeConfigRef: 'secret-kubeconfig',
  address: 'http://jm:8081', gatewayAddress: 'http://gateway:8083', namespaceName: 'flink-dev',
  image: 'registry/flink:2.2.1', defaultJobManagerCpu: 1, defaultJobManagerMemory: '2Gi',
  defaultTaskManagerCpu: 8, defaultTaskManagerMemory: '8Gi', defaultTaskSlots: 4, maxTaskManagers: 3,
  gatewayAutoStart: true, gatewayCpuRequest: 0.5, gatewayCpuLimit: 1, gatewayMemoryRequestMiB: 1024,
  gatewayMemoryLimitMiB: 1024, gatewayHeapMiB: 512, jarBaseline: 'RUNTIME_MANAGED',
  podTemplate: 'spec:\n  nodeSelector:\n    kubernetes.io/hostname: k8s-worker8\n',
};

it('round trips Session resources without IDs, credentials, scope or discovered addresses', () => {
  const text = exportRuntime(session);
  const document = JSON.parse(text);
  for (const key of ['id', 'tenantId', 'clusterScope', 'status', 'gatewayStatus', 'address', 'gatewayAddress', 'kubeConfigRef', 'podTemplate']) {
    expect(document.config).not.toHaveProperty(key);
  }
  expect(text).not.toContain('secret-kubeconfig');
  expect(importRuntime(text, [])).toMatchObject({ defaultTaskManagerCpu: 8, defaultTaskManagerMemory: '8Gi',
    defaultTaskSlots: 4, maxTaskManagers: 3, gatewayAutoStart: true, gatewayCpuRequest: 0.5,
    gatewayCpuLimit: 1, gatewayHeapMiB: 512, jarBaseline: 'RUNTIME_MANAGED' });
  expect(session.kubeConfigRef).toBe('secret-kubeconfig');
});

it('includes Pod Template only with explicit selection and generates a non-conflicting name', () => {
  const form = importRuntime(exportRuntime(session, true), ['k8s-session', 'k8s-session-副本1']);
  expect(form.clusterName).toBe('k8s-session-副本2');
  expect(form.podTemplate).toBe(session.podTemplate);
});

it('preserves custom Gateway resources through import and save when automatic startup is disabled', () => {
  const config = { ...session, gatewayAutoStart: false, gatewayCpuRequest: 1, gatewayCpuLimit: 2,
    gatewayMemoryRequestMiB: 2048, gatewayMemoryLimitMiB: 2048, gatewayHeapMiB: 1024 };
  const saved = normalizeFlinkRuntimeForm(importRuntime(exportRuntime(config), []));
  expect(saved).toMatchObject({ gatewayAutoStart: false, gatewayCpuRequest: 1, gatewayCpuLimit: 2,
    gatewayMemoryRequestMiB: 2048, gatewayMemoryLimitMiB: 2048, gatewayHeapMiB: 1024 });
});

it('retains Standalone endpoints but removes embedded credentials and URL parameters on export', () => {
  const text = exportRuntime({ clusterName: 'standalone', clusterType: 'standalone', deploymentMode: 'session',
    address: 'http://user:password@host:8081/?token=secret#secret', gatewayAddress: 'https://gateway:8083' });
  const form = importRuntime(text, []);
  expect(form.address).toBe('http://host:8081/');
  expect(form.gatewayAddress).toBe('https://gateway:8083/');
  expect(text).not.toContain('password');
  expect(text).not.toContain('token=');
});

it('ignores forged runtime ownership and status fields on import', () => {
  const config = { ...session, tenantId: 99, extra: 'unknown' };
  const form = importRuntime(JSON.stringify({ format: 'rayflow-flink-runtime', version: 1, config }), []);
  for (const key of ['id', 'tenantId', 'clusterScope', 'status', 'gatewayStatus', 'address', 'gatewayAddress', 'extra']) {
    expect(form).not.toHaveProperty(key);
  }
});

it('rejects malformed, unsupported, oversized and incorrectly typed files', () => {
  for (const text of ['no-json', '[]', '{}', JSON.stringify({ format: 'rayflow-flink-runtime', version: 2, config: session }),
    JSON.stringify({ format: 'rayflow-flink-runtime', version: 1, config: { ...session, maxTaskManagers: '3' } }),
    JSON.stringify({ format: 'rayflow-flink-runtime', version: 1, config: { ...session, gatewayAutoStart: 'false' } }),
    JSON.stringify({ format: 'rayflow-flink-runtime', version: 1, config: { ...session, clusterType: 'unknown' } }),
    ' '.repeat(runtimeFileLimit + 1)]) expect(() => importRuntime(text, [])).toThrow();
});

it('keeps Application mode without Session limit and accepts a BOM', () => {
  const text = exportRuntime({ ...session, deploymentMode: 'application' });
  const form = importRuntime('\uFEFF' + text, []);
  expect(form.deploymentMode).toBe('application');
  expect(form.maxTaskManagers).toBeUndefined();
});

it('exports credentials only when explicitly supplied and restores them on import', () => {
  const config = 'apiVersion: v1\nclusters: []\n';
  expect(exportRuntime(session)).not.toContain('secret-kubeconfig');
  expect(importRuntime(exportRuntime(session, false, config), []).kubeConfigRef).toBe(config);
  expect(() => exportRuntime(session, false, '********')).toThrow();
  expect(() => importRuntime(JSON.stringify({format: 'rayflow-flink-runtime', version: 1, config: {...session, kubeConfigRef: 'enc:v1:secret'}}), [])).toThrow();
});

it('rejects invalid credentials and files that would not be importable', () => {
  for (const credential of ['  enc:v1:ciphertext', ' ******** ', 123]) {
    expect(() => importRuntime(JSON.stringify({format: 'rayflow-flink-runtime', version: 1,
      config: {...session, kubeConfigRef: credential}}), [])).toThrow();
  }
  expect(() => exportRuntime(session, false, '中'.repeat(runtimeFileLimit / 2))).toThrow('1 MiB');
  expect(importRuntime(exportRuntime(session, false, '/root/.kube/config'), []).kubeConfigRef).toBe('/root/.kube/config');
  const standalone = { ...session, clusterType: 'standalone', deploymentMode: 'session' };
  expect(importRuntime(exportRuntime(standalone, false, 'secret'), []).kubeConfigRef).toBeUndefined();
});
