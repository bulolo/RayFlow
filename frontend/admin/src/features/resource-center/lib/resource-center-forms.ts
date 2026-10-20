import type {
  FlinkJarResourceRequest,
  FlinkRuntimeRequest,
  FlinkRuntimeResponse,
  FlussClusterRequest,
  FlussTopicRequest,
  KafkaClusterRequest,
  KafkaTopicRequest,
  PaimonCatalogRequest,
  PaimonCatalogDetailResponse,
  PaimonCatalogResponse,
  StarRocksConnectionRequest,
} from '@/shared/api';
import { gatewayResourceError } from './gateway-resources';

export type ConnectionTab = 'paimon' | 'fluss' | 'kafka' | 'starrocks' | 'debezium' | 'flink' | 'flink-jars' | 'flink-udfs' | 'servers';

export type DebeziumConnectorFormState = {
  connectorName: string;
  connectUrl: string;
  offsetStorageTopic?: string;
  description?: string;
  status?: string;
};

export type DebeziumCdcJobFormState = {
  jobName: string;
  connectorClass: string;
  config: string;
  description?: string;
  status?: string;
};

export type PaimonCatalogFormState = Omit<PaimonCatalogRequest, 'options'> & {
  advancedOptions: string;
  s3AccessKey: string;
  s3Endpoint: string;
  s3PathStyleAccess: string;
  s3SecretKey: string;
};

export const emptyFlinkRuntimeForm: FlinkRuntimeRequest = {
  address: '',
  clusterName: '',
  clusterType: 'standalone',
  defaultJobManagerCpu: undefined,
  defaultJobManagerMemory: '',
  deploymentMode: 'session',
  defaultTaskManagerCpu: undefined,
  defaultTaskManagerMemory: '',
  defaultTaskSlots: undefined,
  gatewayAddress: '',
  imagePullPolicy: 'IfNotPresent',
  jarBaseline: 'RUNTIME_MANAGED',
  serviceExposureType: 'CLUSTER_IP',
  status: 'UNREACHABLE',
};

export const emptyFlinkJarForm: FlinkJarResourceRequest = {
  compatibleFlinkVersion: '2.x',
  resourceName: '',
  resourceVersion: '1.0.0',
  purpose: '',
  status: 'ACTIVE',
  storageUri: '',
  loadTarget: 'USER_LIB',
  pluginDirectory: '',
};

export const emptyFlussClusterForm: FlussClusterRequest = {
  bootstrapServers: '',
  clusterName: '',
  defaultDatabase: 'default',
  description: '',
  status: 'ACTIVE',
};

export const emptyKafkaClusterForm: KafkaClusterRequest = {
  bootstrapServers: '',
  clusterName: '',
  description: '',
  password: '',
  saslMechanism: 'PLAIN',
  securityProtocol: 'PLAINTEXT',
  status: 'ACTIVE',
  username: '',
};

export const emptyPaimonForm: PaimonCatalogFormState = {
  advancedOptions: '',
  catalogName: '',
  description: '',
  metastoreType: 'filesystem',
  s3AccessKey: '',
  s3Endpoint: '',
  s3PathStyleAccess: 'true',
  s3SecretKey: '',
  status: 'ACTIVE',
  warehouse: '',
};

export const emptyStarRocksForm: StarRocksConnectionRequest = {
  connectionName: '',
  defaultDatabase: 'scm',
  feAddress: '',
  password: '',
  queryPort: 9030,
  status: 'ACTIVE',
  username: '',
};

export const emptyDebeziumConnectorForm: DebeziumConnectorFormState = {
  connectorName: '',
  connectUrl: '',
  offsetStorageTopic: '',
  description: '',
  status: 'ACTIVE',
};

export const emptyDebeziumCdcJobForm: DebeziumCdcJobFormState = {
  jobName: '',
  connectorClass: 'io.debezium.connector.mysql.MySqlConnector',
  config: '{\n  "database.hostname": "",\n  "database.port": "3306",\n  "database.user": "",\n  "database.password": "",\n  "database.server.id": "184054",\n  "topic.prefix": "mysql",\n  "schema.history.internal.kafka.bootstrap.servers": "",\n  "schema.history.internal.kafka.topic": "schema-changes.mysql"\n}',
  description: '',
  status: 'ACTIVE',
};

export function parseJsonObject(value?: string) {
  if (!value?.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function formatJsonObject(value?: string) {
  if (!value?.trim()) return '';
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return value;
    return JSON.stringify(parsed, null, 2);
  } catch {
    return value;
  }
}

export function validateJsonObject(value?: string) {
  if (!value?.trim()) return undefined;
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return '请输入 JSON 对象';
    }
    return undefined;
  } catch {
    return 'JSON 格式不正确';
  }
}

export function getPaimonEndpoint(options?: string) {
  const parsedOptions = parseJsonObject(options);
  const endpoint = parsedOptions['s3.endpoint'] ?? parsedOptions['fs.s3a.endpoint'];
  return typeof endpoint === 'string' && endpoint.trim() ? endpoint.trim() : undefined;
}

export function getStringOption(options: Record<string, unknown>, key: string) {
  const value = options[key];
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
}

export function setStringOption(options: Record<string, unknown>, key: string, value: string) {
  if (value.trim()) {
    options[key] = value.trim();
  } else {
    delete options[key];
  }
}

export function connectionStatusLabel(status?: string) {
  if (status === 'ACTIVE' || status === 'RUNNING') return '健康';
  if (status === 'INACTIVE' || status === 'STOPPED') return '停用';
  if (status === 'UNREACHABLE') return '不可用';
  if (status === 'UNTESTED') return '未测试';
  if (status === 'NOT_CONFIGURED') return '未配置';
  if (status === 'STARTING') return '启动中';
  if (status === 'STOPPING') return '停止中';
  return status || '未知';
}

export function flinkJarResourceStatusLabel(status?: string) {
  if (status === 'ACTIVE') return '可用';
  if (status === 'INACTIVE') return '停用';
  if (status === 'UNREACHABLE') return '不可用';
  if (status === 'UNTESTED') return '未测试';
  return status || '未知';
}

export function extractVersionFromImageTag(image: string | undefined): string | null {
  if (!image?.trim()) return null;
  const colonIndex = image.lastIndexOf(':');
  if (colonIndex === -1 || colonIndex >= image.length - 1) return null;
  const tag = image.substring(colonIndex + 1);
  const match = /^(\d+\.\d+(?:\.\d+)?)/.exec(tag);
  return match ? match[1] : null;
}

function normalizeFlinkRuntimeStatus(status?: string) {
  return status === 'RUNNING' || status === 'STOPPED' || status === 'UNREACHABLE'
    ? status
    : 'UNREACHABLE';
}

function normalizeStandaloneDependencyMode(jarBaseline?: string) {
  return jarBaseline === 'RUNTIME_MANAGED' ? 'RUNTIME_MANAGED' : 'UNKNOWN';
}

export function normalizeFlinkRuntimeForm(form: FlinkRuntimeRequest, existing?: FlinkRuntimeResponse): FlinkRuntimeRequest {
  const clusterType = form.clusterType === 'kubernetes' ? 'kubernetes' : 'standalone';
  const deploymentMode = clusterType === 'kubernetes'
    ? (form.deploymentMode === 'session' ? 'session' : 'application')
    : 'session';
  const defaultParallelism = Number(form.defaultParallelism);
  const isK8sApp = clusterType === 'kubernetes' && deploymentMode === 'application';
  const base: FlinkRuntimeRequest = {
    address: clusterType === 'kubernetes' ? undefined : form.address?.trim() || undefined,
    checkpointDir: clusterType === 'kubernetes' ? form.checkpointDir?.trim() || undefined : undefined,
    clusterName: form.clusterName.trim(),
    clusterType,
    defaultParallelism: Number.isFinite(defaultParallelism) && defaultParallelism > 0 ? defaultParallelism : undefined,
    deploymentMode,
    description: form.description?.trim() || undefined,
    flinkVersion: clusterType === 'kubernetes'
      ? (extractVersionFromImageTag(form.image) || '2.2.1')
      : existing?.flinkVersion,
    gatewayAddress: clusterType === 'kubernetes' ? undefined : form.gatewayAddress?.trim() || undefined,
    jarBaseline: isK8sApp ? 'UNKNOWN' : normalizeStandaloneDependencyMode(form.jarBaseline),
    savepointDir: clusterType === 'kubernetes' ? form.savepointDir?.trim() || undefined : undefined,
    status: normalizeFlinkRuntimeStatus(existing?.status || form.status),
  };
  if (clusterType === 'kubernetes') {
    return {
      ...base,
      defaultJobManagerCpu: Number(form.defaultJobManagerCpu) > 0 ? Number(form.defaultJobManagerCpu) : undefined,
      defaultJobManagerMemory: form.defaultJobManagerMemory?.trim() || undefined,
      defaultTaskManagerCpu: Number(form.defaultTaskManagerCpu) > 0 ? Number(form.defaultTaskManagerCpu) : undefined,
      defaultTaskManagerMemory: form.defaultTaskManagerMemory?.trim() || undefined,
      defaultTaskSlots: Number(form.defaultTaskSlots) > 0 ? Number(form.defaultTaskSlots) : undefined,
      maxTaskManagers: deploymentMode === 'session' ? form.maxTaskManagers ?? null : undefined,
      image: form.image?.trim() || undefined,
      imagePullPolicy: form.imagePullPolicy || 'IfNotPresent',
      kubeConfigRef: form.kubeConfigRef?.trim() || undefined,
      namespaceName: form.namespaceName?.trim() || undefined,
      podTemplate: form.podTemplate?.trim() || undefined,
      flinkConfig: form.flinkConfig?.trim() || "{}",
      serviceExposureType: form.serviceExposureType || 'CLUSTER_IP',
      gatewayAutoStart: form.gatewayAutoStart ?? true,
      ...(form.gatewayAutoStart === false && gatewayResourceError(form) ? {} : {
        gatewayCpuRequest: form.gatewayCpuRequest,
        gatewayCpuLimit: form.gatewayCpuLimit,
        gatewayMemoryRequestMiB: form.gatewayMemoryRequestMiB,
        gatewayMemoryLimitMiB: form.gatewayMemoryLimitMiB,
        gatewayHeapMiB: form.gatewayHeapMiB,
      }),
      serviceAccount: form.serviceAccount?.trim() || undefined,
    };
  }
  return base;
}

export function formFromFlinkRuntime(runtime?: FlinkRuntimeResponse | null): FlinkRuntimeRequest {
  if (!runtime) return emptyFlinkRuntimeForm;
  return {
    address: runtime.address ?? '',
    checkpointDir: runtime.checkpointDir ?? '',
    clusterName: runtime.clusterName ?? '',
    clusterType: runtime.clusterType ?? 'standalone',
    defaultJobManagerCpu: runtime.defaultJobManagerCpu,
    defaultJobManagerMemory: runtime.defaultJobManagerMemory ?? '',
    defaultParallelism: runtime.defaultParallelism,
    defaultTaskManagerCpu: runtime.defaultTaskManagerCpu,
    defaultTaskManagerMemory: runtime.defaultTaskManagerMemory ?? '',
    defaultTaskSlots: runtime.defaultTaskSlots,
    deploymentMode: runtime.deploymentMode ?? (runtime.clusterType === 'kubernetes' ? 'application' : 'session'),
    description: runtime.description ?? '',
    gatewayAddress: runtime.gatewayAddress ?? '',
    image: runtime.image ?? '',
    imagePullPolicy: runtime.imagePullPolicy ?? 'IfNotPresent',
    jarBaseline: normalizeStandaloneDependencyMode(runtime.jarBaseline),
    kubeConfigRef: runtime.kubeConfigRef ?? '',
    namespaceName: runtime.namespaceName ?? '',
    podTemplate: runtime.podTemplate ?? '',
    flinkConfig: runtime.flinkConfig ?? '{}',
    savepointDir: runtime.savepointDir ?? '',
    serviceExposureType: runtime.serviceExposureType ?? 'CLUSTER_IP',
    gatewayAutoStart: runtime.gatewayAutoStart ?? true,
    maxTaskManagers: runtime.maxTaskManagers,
    gatewayCpuRequest: runtime.gatewayCpuRequest,
    gatewayCpuLimit: runtime.gatewayCpuLimit,
    gatewayMemoryRequestMiB: runtime.gatewayMemoryRequestMiB,
    gatewayMemoryLimitMiB: runtime.gatewayMemoryLimitMiB,
    gatewayHeapMiB: runtime.gatewayHeapMiB,
    serviceAccount: runtime.serviceAccount ?? '',
    status: normalizeFlinkRuntimeStatus(runtime.status),
  };
}

export function normalizeFlinkJarForm(form: FlinkJarResourceRequest): FlinkJarResourceRequest {
  return {
    checksum: form.checksum?.trim() || undefined,
    compatibleFlinkVersion: form.compatibleFlinkVersion?.trim() || '2.x',
    resourceName: form.resourceName.trim(),
    resourceVersion: form.resourceVersion?.trim() || '1.0.0',
    purpose: form.purpose?.trim() || '',
    status: form.status || 'ACTIVE',
    storageUri: form.storageUri.trim(),
    loadTarget: form.loadTarget || 'USER_LIB',
    pluginDirectory: form.loadTarget === 'PLUGIN' ? form.pluginDirectory?.trim() || undefined : undefined,
  };
}

export function inferJarResourceName(filename?: string) {
  return (filename ?? '')
    .replace(/\.jar$/i, '')
    .replace(/[-_.]v?\d+(?:\.\d+){1,3}(?:[-_.]?(?:SNAPSHOT|RELEASE|FINAL|RC\d*|BETA\d*|ALPHA\d*))?$/i, '');
}

export function inferJarResourceVersion(filename?: string) {
  const match = (filename ?? '').replace(/\.jar$/i, '').match(/[-_.](v?\d+(?:\.\d+){1,3}(?:[-_.]?(?:SNAPSHOT|RELEASE|FINAL|RC\d*|BETA\d*|ALPHA\d*))?)$/i);
  if (!match?.[1]) return '1.0.0';
  return match[1].replace(/^v/i, '');
}

export function normalizeFlussClusterForm(form: FlussClusterRequest): FlussClusterRequest {
  return {
    bootstrapServers: form.bootstrapServers.trim(),
    clusterName: form.clusterName.trim(),
    defaultDatabase: form.defaultDatabase?.trim() || 'default',
    description: form.description?.trim() || undefined,
    status: form.status || 'ACTIVE',
  };
}

export function emptyFlussTopicForm(clusterId: number): FlussTopicRequest {
  return {
    bucketCount: 1,
    clusterId,
    description: '',
    namespaceName: 'default',
    replicationFactor: 1,
    status: 'CREATED',
    topicName: '',
  };
}

export function normalizeFlussTopicForm(form: FlussTopicRequest): FlussTopicRequest {
  return {
    bucketCount: Number(form.bucketCount) || 1,
    clusterId: Number(form.clusterId),
    description: form.description?.trim() || undefined,
    namespaceName: form.namespaceName?.trim() || 'default',
    replicationFactor: Number(form.replicationFactor) || 1,
    status: form.status || 'CREATED',
    topicName: form.topicName.trim(),
  };
}

export function emptyKafkaTopicForm(clusterId: number): KafkaTopicRequest & { configsJson: string } {
  return {
    clusterId,
    configsJson: '',
    partitions: 1,
    replicationFactor: 1,
    topicName: '',
  };
}

export function normalizeKafkaClusterForm(form: KafkaClusterRequest): KafkaClusterRequest {
  const securityProtocol = form.securityProtocol || 'PLAINTEXT';
  const usesSasl = securityProtocol.startsWith('SASL_');
  return {
    bootstrapServers: form.bootstrapServers.trim(),
    clusterName: form.clusterName.trim(),
    description: form.description?.trim() || undefined,
    password: usesSasl ? form.password?.trim() || undefined : undefined,
    saslMechanism: usesSasl ? form.saslMechanism?.trim() || 'PLAIN' : undefined,
    securityProtocol,
    status: form.status || 'ACTIVE',
    username: usesSasl ? form.username?.trim() || undefined : undefined,
  };
}

export function normalizeKafkaTopicForm(form: KafkaTopicRequest & { configsJson?: string }): KafkaTopicRequest {
  const configs = parseJsonObject(form.configsJson);
  return {
    clusterId: Number(form.clusterId),
    configs: Object.fromEntries(Object.entries(configs).map(([key, value]) => [key, String(value)])),
    partitions: Number(form.partitions) || 1,
    replicationFactor: Number(form.replicationFactor) || 1,
    topicName: form.topicName.trim(),
  };
}

export function toPaimonForm(catalog: PaimonCatalogResponse | PaimonCatalogDetailResponse): PaimonCatalogFormState {
  const options = parseJsonObject(catalog.options);
  const s3Endpoint = getStringOption(options, 's3.endpoint') || getStringOption(options, 'fs.s3a.endpoint');
  return {
    advancedOptions: formatJsonObject(catalog.options),
    catalogName: catalog.catalogName ?? '',
    description: catalog.description ?? '',
    metastoreType: catalog.metastoreType ?? 'filesystem',
    s3AccessKey: getStringOption(options, 's3.access-key') || getStringOption(options, 'fs.s3a.access.key'),
    s3Endpoint,
    s3PathStyleAccess: getStringOption(options, 's3.path.style.access') || 'true',
    s3SecretKey: getStringOption(options, 's3.secret-key') || getStringOption(options, 'fs.s3a.secret.key'),
    status: catalog.status ?? 'ACTIVE',
    warehouse: catalog.warehouse ?? '',
  };
}

export function normalizePaimonForm(form: PaimonCatalogFormState): PaimonCatalogRequest {
  const options = parseJsonObject(form.advancedOptions);
  setStringOption(options, 's3.endpoint', form.s3Endpoint);
  setStringOption(options, 's3.access-key', form.s3AccessKey);
  setStringOption(options, 's3.secret-key', form.s3SecretKey);
  setStringOption(options, 's3.path.style.access', form.s3PathStyleAccess);
  return {
    catalogName: form.catalogName.trim(),
    description: form.description?.trim() || undefined,
    metastoreType: form.metastoreType || 'filesystem',
    options: Object.keys(options).length > 0 ? JSON.stringify(options, null, 2) : undefined,
    status: form.status || 'ACTIVE',
    warehouse: form.warehouse.trim(),
  };
}

export function normalizeStarRocksForm(form: StarRocksConnectionRequest): StarRocksConnectionRequest {
  return {
    connectionName: form.connectionName.trim(),
    defaultDatabase: form.defaultDatabase?.trim() || 'scm',
    description: form.description?.trim() || undefined,
    feAddress: form.feAddress.trim(),
    password: form.password?.trim() || undefined,
    queryPort: Number(form.queryPort) || 9030,
    // Legacy setup data used connection-health values in the enablement field.
    status: form.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    username: form.username.trim(),
  };
}

export function normalizeDebeziumConnectorForm(form: DebeziumConnectorFormState): DebeziumConnectorFormState {
  return {
    connectorName: form.connectorName.trim(),
    connectUrl: form.connectUrl.trim(),
    offsetStorageTopic: form.offsetStorageTopic?.trim() || undefined,
    description: form.description?.trim() || undefined,
    status: form.status || 'ACTIVE',
  };
}

export function normalizeDebeziumCdcJobForm(form: DebeziumCdcJobFormState): DebeziumCdcJobFormState {
  return {
    jobName: form.jobName.trim(),
    connectorClass: form.connectorClass.trim(),
    config: formatJsonObject(form.config).trim(),
    description: form.description?.trim() || undefined,
    status: form.status || 'ACTIVE',
  };
}
