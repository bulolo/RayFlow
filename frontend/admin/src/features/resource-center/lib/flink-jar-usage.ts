export type FlinkJarUsage = 'USER_LIB' | 'FLINK_LIB' | 'PLUGIN';

export const FLINK_JAR_USAGE_OPTIONS: Array<{ label: string; value: FlinkJarUsage }> = [
  { label: '作业依赖', value: 'USER_LIB' },
  { label: '运行时依赖', value: 'FLINK_LIB' },
  { label: 'Plugin', value: 'PLUGIN' },
];

export function normalizeFlinkJarUsage(value?: string | null): FlinkJarUsage {
  if (value === 'FLINK_LIB' || value === 'PLUGIN') return value;
  return 'USER_LIB';
}

export function flinkJarUsageLabel(value?: string | null) {
  return FLINK_JAR_USAGE_OPTIONS.find((option) => option.value === normalizeFlinkJarUsage(value))?.label ?? '作业依赖';
}

export function isFlinkJobMainJarUsage(value?: string | null) {
  return normalizeFlinkJarUsage(value) === 'USER_LIB';
}
