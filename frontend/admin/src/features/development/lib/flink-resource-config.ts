import type { FlinkJobRequest } from '@/shared/api/generated';

export const K8S_RESOURCE_FLINK_CONFIG_LABELS = {
  'kubernetes.jobmanager.cpu.amount': 'JM CPU',
  'kubernetes.taskmanager.cpu.amount': 'TM CPU',
  'jobmanager.memory.process.size': 'JM 内存',
  'taskmanager.memory.process.size': 'TM 内存',
  'taskmanager.numberOfTaskSlots': 'TM Slots',
  'parallelism.default': '作业并行度',
} as const;

export const K8S_RUNTIME_STORAGE_CONFIG_LABELS = {
  'state.checkpoints.dir': '旧版 Checkpoint 目录',
  'state.savepoints.dir': '旧版 Savepoint 目录',
  'execution.checkpointing.dir': 'Checkpoint 目录',
  'execution.checkpointing.savepoint-dir': 'Savepoint 目录',
} as const;

export type K8sResourceFlinkConfigKey = keyof typeof K8S_RESOURCE_FLINK_CONFIG_LABELS;
export type K8sRuntimeStorageConfigKey = keyof typeof K8S_RUNTIME_STORAGE_CONFIG_LABELS;

export type K8sResourceFlinkConfigEntry = {
  key: K8sResourceFlinkConfigKey;
  label: string;
  value: unknown;
};

function parseConfig(rawConfig?: string): Record<string, unknown> | null {
  if (!rawConfig?.trim()) return {};
  try {
    const parsed = JSON.parse(rawConfig);
    return parsed && !Array.isArray(parsed) && typeof parsed === 'object'
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

export function findK8sResourceFlinkConfig(rawConfig?: string): K8sResourceFlinkConfigEntry[] {
  const config = parseConfig(rawConfig);
  if (!config) return [];
  return (Object.keys(K8S_RESOURCE_FLINK_CONFIG_LABELS) as K8sResourceFlinkConfigKey[])
    .filter((key) => Object.prototype.hasOwnProperty.call(config, key))
    .map((key) => ({ key, label: K8S_RESOURCE_FLINK_CONFIG_LABELS[key], value: config[key] }));
}

export function findK8sRuntimeStorageConfig(rawConfig?: string) {
  const config = parseConfig(rawConfig);
  if (!config) return [];
  return (Object.keys(K8S_RUNTIME_STORAGE_CONFIG_LABELS) as K8sRuntimeStorageConfigKey[])
    .filter((key) => Object.prototype.hasOwnProperty.call(config, key))
    .map((key) => ({ key, label: K8S_RUNTIME_STORAGE_CONFIG_LABELS[key], value: config[key] }));
}

export function removeK8sRuntimeStorageConfig(draft: FlinkJobRequest): FlinkJobRequest {
  const config = parseConfig(draft.flinkConfig);
  if (!config) return draft;
  for (const key of Object.keys(K8S_RUNTIME_STORAGE_CONFIG_LABELS)) {
    delete config[key];
  }
  return { ...draft, flinkConfig: JSON.stringify(config, null, 2) };
}

function positiveNumber(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function positiveInteger(value: unknown): number | undefined {
  const parsed = positiveNumber(value);
  return parsed !== undefined && Number.isInteger(parsed) ? parsed : undefined;
}

function nonBlankText(value: unknown): string | undefined {
  const parsed = String(value ?? '').trim();
  return parsed || undefined;
}

export function migrateK8sResourceFlinkConfig(draft: FlinkJobRequest): {
  draft: FlinkJobRequest;
  invalidKeys: K8sResourceFlinkConfigKey[];
  migratedKeys: K8sResourceFlinkConfigKey[];
} {
  const config = parseConfig(draft.flinkConfig);
  if (!config) return { draft, invalidKeys: [], migratedKeys: [] };
  const nextConfig = config;

  const nextDraft = { ...draft };
  const invalidKeys: K8sResourceFlinkConfigKey[] = [];
  const migratedKeys: K8sResourceFlinkConfigKey[] = [];

  function migrate(
    key: K8sResourceFlinkConfigKey,
    apply: (value: unknown) => boolean,
  ) {
    if (!Object.prototype.hasOwnProperty.call(nextConfig, key)) return;
    if (!apply(nextConfig[key])) {
      invalidKeys.push(key);
      return;
    }
    delete nextConfig[key];
    migratedKeys.push(key);
  }

  migrate('jobmanager.memory.process.size', (value) => {
    const parsed = nonBlankText(value);
    if (!parsed) return false;
    nextDraft.jobManagerMemory = parsed;
    return true;
  });
  migrate('kubernetes.jobmanager.cpu.amount', (value) => {
    const parsed = positiveNumber(value);
    if (parsed === undefined) return false;
    nextDraft.jobManagerCpu = parsed;
    return true;
  });
  migrate('taskmanager.memory.process.size', (value) => {
    const parsed = nonBlankText(value);
    if (!parsed) return false;
    nextDraft.taskManagerMemory = parsed;
    return true;
  });
  migrate('kubernetes.taskmanager.cpu.amount', (value) => {
    const parsed = positiveNumber(value);
    if (parsed === undefined) return false;
    nextDraft.taskManagerCpu = parsed;
    return true;
  });
  migrate('taskmanager.numberOfTaskSlots', (value) => {
    const parsed = positiveInteger(value);
    if (parsed === undefined) return false;
    nextDraft.taskSlots = parsed;
    return true;
  });
  migrate('parallelism.default', (value) => {
    const parsed = positiveInteger(value);
    if (parsed === undefined) return false;
    nextDraft.parallelism = parsed;
    return true;
  });

  nextDraft.flinkConfig = JSON.stringify(nextConfig, null, 2);
  return { draft: nextDraft, invalidKeys, migratedKeys };
}
