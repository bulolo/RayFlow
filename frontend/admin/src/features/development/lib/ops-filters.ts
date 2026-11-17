import { jobTypeLabel } from '@/shared/domain/job-labels';

export const opsStatusFilters = ['all', 'running', 'submitting', 'abnormal', 'created', 'suspended', 'canceled', 'finished'] as const;
export const opsK8sStatusFilters = ['all', 'running', 'submitting', 'deploying', 'abnormal', 'finished', 'canceled', 'suspended', 'not_running', 'non_k8s'] as const;
export const opsTypeFilters = ['all', 'SQL', 'JAR', 'STARROCKS_SQL', 'SHELL', 'FLINK_UDF'] as const;
export const opsModeFilters = ['all', 'STREAMING', 'BATCH'] as const;

export type OpsStatusFilter = (typeof opsStatusFilters)[number];
export type OpsK8sStatusFilter = (typeof opsK8sStatusFilters)[number];
export type OpsTypeFilter = (typeof opsTypeFilters)[number];
export type OpsModeFilter = (typeof opsModeFilters)[number];

export function opsModeFilterLabel(filter: OpsModeFilter) {
  if (filter === 'all') return '全部';
  if (filter === 'STREAMING') return '流';
  if (filter === 'BATCH') return '批';
  return filter;
}

export function opsStatusFilterLabel(filter: OpsStatusFilter) {
  const labels: Record<OpsStatusFilter, string> = {
    all: '全部',
    running: '运行中',
    submitting: '提交中',
    abnormal: '异常',
    created: '已创建',
    suspended: '已暂停',
    canceled: '已取消',
    finished: '已完成',
  };
  return labels[filter];
}

export function opsStatusParam(filter: OpsStatusFilter) {
  if (filter === 'all') return undefined;
  if (filter === 'abnormal') return 'FAILED,ERROR';
  if (filter === 'canceled') return 'CANCELED,CANCELLED';
  if (filter === 'finished') return 'FINISHED';
  return filter.toUpperCase();
}

export function opsK8sStatusFilterLabel(filter: OpsK8sStatusFilter) {
  const labels: Record<OpsK8sStatusFilter, string> = {
    all: '全部',
    running: '运行中',
    submitting: '提交中',
    deploying: '部署中',
    abnormal: '异常',
    finished: '已完成',
    canceled: '已取消',
    suspended: '已暂停',
    not_running: '未运行',
    non_k8s: '非 K8s',
  };
  return labels[filter];
}

export function opsTypeFilterLabel(filter: OpsTypeFilter) {
  if (filter === 'all') return '全部';
  return jobTypeLabel(filter);
}
