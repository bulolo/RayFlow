import { jobTypeLabel } from '@/features/development/lib/job-labels';

export type OpsStatusFilter = 'all' | 'running' | 'abnormal' | 'created' | 'canceled' | 'finished';
export type OpsK8sStatusFilter = 'all' | 'running' | 'deploying' | 'abnormal' | 'finished' | 'canceled' | 'suspended' | 'not_running' | 'non_k8s';
export type OpsTypeFilter = 'all' | 'SQL' | 'JAR' | 'PYTHON';
export type OpsModeFilter = 'all' | 'STREAMING' | 'BATCH';

export const opsStatusFilters: OpsStatusFilter[] = ['all', 'running', 'abnormal', 'created', 'canceled', 'finished'];
export const opsK8sStatusFilters: OpsK8sStatusFilter[] = ['all', 'running', 'deploying', 'abnormal', 'finished', 'canceled', 'suspended', 'not_running', 'non_k8s'];
export const opsTypeFilters: OpsTypeFilter[] = ['all', 'SQL', 'JAR', 'PYTHON'];
export const opsModeFilters: OpsModeFilter[] = ['all', 'STREAMING', 'BATCH'];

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
    abnormal: '异常',
    created: '已创建',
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
