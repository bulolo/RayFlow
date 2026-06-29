import type { FlinkJob } from '@/lib/sdk';

export const fallbackJobs: FlinkJob[] = [
  { id: 1, jobName: 'ods-user-events', jobType: 'SQL', status: 'RUNNING', parallelism: 4 },
  { id: 2, jobName: 'dwd-order-wide', jobType: 'JAR', status: 'CREATED', parallelism: 2 },
];

export function statusTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (!status) return 'neutral';
  if (['RUNNING', 'UP', 'ACTIVE'].includes(status)) return 'success';
  if (['CREATED', 'PENDING', 'STOPPED'].includes(status)) return 'warning';
  if (['FAILED', 'UNREACHABLE', 'ERROR'].includes(status)) return 'danger';
  return 'info';
}
