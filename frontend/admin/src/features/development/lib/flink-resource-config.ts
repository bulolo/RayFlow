import type { FlinkJobRequest } from '@/shared/api';

export const K8S_RESOURCE_FLINK_CONFIG_LABELS = {
  'pipeline.name': '作业名称',
  'execution.runtime-mode': '运行模式',
  'kubernetes.jobmanager.cpu.amount': 'JM CPU',
  'kubernetes.taskmanager.cpu.amount': 'TM CPU',
  'jobmanager.memory.process.size': 'JM 内存',
  'taskmanager.memory.process.size': 'TM 内存',
  'taskmanager.numberOfTaskSlots': 'TM Slots',
  'parallelism.default': '作业并行度',
} as const;

export const K8S_RUNTIME_STORAGE_CONFIG_LABELS = {
  'execution.checkpointing.dir': 'Checkpoint 目录',
  'execution.checkpointing.savepoint-dir': 'Savepoint 目录',
} as const;

export const STANDALONE_CONTROLLED_FLINK_CONFIG_LABELS = {
  'pipeline.name': '作业名称',
  'execution.runtime-mode': '运行模式',
  'parallelism.default': '作业并行度',
  'taskmanager.numberOfTaskSlots': 'TM Slots（集群级）',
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

export function findStandaloneControlledFlinkConfig(rawConfig?: string) {
  const config = parseConfig(rawConfig);
  if (!config) return [];
  return (Object.keys(STANDALONE_CONTROLLED_FLINK_CONFIG_LABELS) as Array<keyof typeof STANDALONE_CONTROLLED_FLINK_CONFIG_LABELS>)
    .filter((key) => Object.prototype.hasOwnProperty.call(config, key))
    .map((key) => ({ key, label: STANDALONE_CONTROLLED_FLINK_CONFIG_LABELS[key], value: config[key] }));
}

export function migrateStandaloneControlledFlinkConfig(draft: FlinkJobRequest): {
  draft: FlinkJobRequest;
  invalidKeys: string[];
  migratedKeys: string[];
} {
  const config = parseConfig(draft.flinkConfig);
  if (!config) return { draft, invalidKeys: [], migratedKeys: [] };
  const parallelism = positiveInteger(config['parallelism.default']);
  const hasPipelineName = Object.prototype.hasOwnProperty.call(config, 'pipeline.name');
  const hasRuntimeMode = Object.prototype.hasOwnProperty.call(config, 'execution.runtime-mode');
  const hasParallelism = Object.prototype.hasOwnProperty.call(config, 'parallelism.default');
  const hasTaskSlots = Object.prototype.hasOwnProperty.call(config, 'taskmanager.numberOfTaskSlots');
  const invalidKeys = hasParallelism && parallelism === undefined ? ['parallelism.default'] : [];
  const migratedKeys: string[] = [];
  if (hasPipelineName) {
    delete config['pipeline.name'];
    migratedKeys.push('pipeline.name');
  }
  if (hasRuntimeMode) {
    delete config['execution.runtime-mode'];
    migratedKeys.push('execution.runtime-mode');
  }
  if (!invalidKeys.length && hasParallelism) {
    delete config['parallelism.default'];
    migratedKeys.push('parallelism.default');
  }
  if (hasTaskSlots) {
    delete config['taskmanager.numberOfTaskSlots'];
    migratedKeys.push('taskmanager.numberOfTaskSlots');
  }
  return { draft: {
    ...draft,
    ...(parallelism === undefined ? {} : { parallelism }),
    flinkConfig: JSON.stringify(config, null, 2),
  }, invalidKeys, migratedKeys };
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

function normalizeKubernetesMemory(value: unknown): string | undefined {
  const raw = nonBlankText(value);
  if (!raw) return undefined;
  const match = /^(\d+(?:\.\d+)?)\s*([a-zA-Z]*)$/.exec(raw);
  if (!match) return undefined;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  if (['', 'm', 'mb', 'mi', 'mib'].includes(unit)) {
    return Number.isInteger(amount) ? `${amount}Mi` : undefined;
  }
  if (['g', 'gb', 'gi', 'gib'].includes(unit)) {
    if (Number.isInteger(amount)) return `${amount}Gi`;
    const mib = amount * 1024;
    return Number.isInteger(mib) ? `${mib}Mi` : undefined;
  }
  if (['k', 'kb', 'ki', 'kib'].includes(unit)) {
    return Number.isInteger(amount) ? `${amount}Ki` : undefined;
  }
  if (['t', 'tb', 'ti', 'tib'].includes(unit)) {
    return Number.isInteger(amount) ? `${amount}Ti` : undefined;
  }
  return undefined;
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

  migrate('pipeline.name', () => true);
  migrate('execution.runtime-mode', () => true);

  migrate('jobmanager.memory.process.size', (value) => {
    const parsed = normalizeKubernetesMemory(value);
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
    const parsed = normalizeKubernetesMemory(value);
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
