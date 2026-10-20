export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export function jobStatusLabel(status?: string) {
  const labels: Record<string, string> = {
    CREATED: '已创建',
    PENDING: '等待中',
    SUBMITTING: '提交中',
    RUNNING: '运行中',
    FINISHED: '已完成',
    FAILED: '失败',
    ERROR: '异常',
    CANCELED: '已取消',
    CANCELLED: '已取消',
    STOPPED: '已取消',
  };
  return status ? labels[status] ?? '未知状态' : '未知状态';
}

export function jobStatusTone(status?: string): BadgeTone {
  if (status === 'RUNNING') return 'success';
  if (status === 'FINISHED') return 'info';
  if (status === 'CREATED' || status === 'PENDING' || status === 'SUBMITTING') return 'warning';
  if (status === 'FAILED' || status === 'ERROR') return 'danger';
  if (status === 'CANCELED' || status === 'CANCELLED' || status === 'STOPPED') return 'neutral';
  return 'neutral';
}

export function isActiveJobStatus(status?: string) {
  return status === 'SUBMITTING' || status === 'RUNNING';
}

export function jobTypeLabel(type?: string, variant: 'short' | 'long' = 'short') {
  const labels: Record<string, string> = variant === 'long'
    ? {
        SQL: 'Flink SQL 作业',
        JAR: 'Flink JAR 作业',
        STARROCKS_SQL: 'StarRocks SQL 作业',
        SHELL: 'Shell 作业',
        FLINK_UDF: 'Flink UDF 作业',
      }
    : {
        SQL: 'Flink SQL',
        JAR: 'Flink JAR',
        STARROCKS_SQL: 'StarRocks SQL',
        SHELL: 'Shell',
        FLINK_UDF: 'Flink UDF',
      };
  return type ? labels[type] ?? (variant === 'long' ? '其他作业' : '其他') : (variant === 'long' ? '未分类作业' : '未分类');
}

export function submitTypeLabel(type?: string, variant: 'short' | 'long' = 'short') {
  const labels: Record<string, string> = variant === 'long'
    ? {
        REST: 'REST 提交',
        SQL_GATEWAY: 'SQL Gateway',
        RUNNER: 'Runner 提交',
        K8S_APPLICATION: 'K8s Operator',
        SSH: 'SSH',
      }
    : {
        REST: 'REST',
        SQL_GATEWAY: 'SQL Gateway',
        RUNNER: 'Runner',
        K8S_APPLICATION: 'K8s Operator',
        SSH: 'SSH',
      };
  return type ? labels[type] ?? (variant === 'long' ? '其他提交' : '其他') : (variant === 'long' ? '未配置提交' : '未配置');
}

export function executionModeLabel(mode?: string) {
  const labels: Record<string, string> = {
    standalone: 'Standalone',
    'k8s-application': 'K8s Application',
    'remote-shell': '远程 Shell',
    'starrocks-sql': 'StarRocks SQL',
  };
  return mode ? labels[mode] ?? mode : '-';
}

export function runtimeModeLabel(mode?: string, variant: 'short' | 'long' = 'short') {
  if (mode === 'BATCH') return variant === 'long' ? '批处理' : '批';
  if (mode === 'STREAMING') return variant === 'long' ? '流处理' : '流';
  return variant === 'long' ? '未配置' : '-';
}
