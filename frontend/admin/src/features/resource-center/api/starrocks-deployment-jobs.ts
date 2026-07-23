import { customFetch } from '@/shared/api/client';
import type {
  StarRocksDeploymentJob,
  StarRocksDeploymentJobForm,
} from '@/features/resource-center/types/starrocks-deployment-jobs';

export const starRocksDeploymentJobsQueryKey = ['starrocks-deployment-jobs'];

export const emptyDeploymentJobForm: StarRocksDeploymentJobForm = {
  jobName: '',
  groupName: '',
  sortOrder: 100,
  objectType: 'MATERIALIZED_VIEW',
  databaseName: 'scm',
  sqlContent: `CREATE MATERIALIZED VIEW mv_example
REFRESH ASYNC
AS
SELECT 1 AS id`,
  status: 'ACTIVE',
  description: '',
};

export function normalizeDeploymentJobForm(form: StarRocksDeploymentJobForm) {
  return {
    ...form,
    groupName: form.groupName.trim() || undefined,
    jobName: form.jobName.trim(),
    databaseName: form.databaseName.trim() || 'scm',
    sqlContent: form.sqlContent.trim(),
    description: form.description.trim() || undefined,
  };
}

export function listStarRocksDeploymentJobs() {
  return customFetch<{ list: StarRocksDeploymentJob[] }>('/api/starrocks/deployment-jobs');
}

export function createStarRocksDeploymentJob(data: StarRocksDeploymentJobForm) {
  return customFetch('/api/starrocks/deployment-jobs', { method: 'POST', body: JSON.stringify(normalizeDeploymentJobForm(data)) });
}

export function updateStarRocksDeploymentJob({ id, data }: { id: number; data: StarRocksDeploymentJobForm }) {
  return customFetch(`/api/starrocks/deployment-jobs/${id}`, { method: 'PUT', body: JSON.stringify(normalizeDeploymentJobForm(data)) });
}

export function deleteStarRocksDeploymentJob(id: number) {
  return customFetch(`/api/starrocks/deployment-jobs/${id}`, { method: 'DELETE' });
}

export function deployStarRocksDeploymentJob({ jobId, connectionId }: { jobId: number; connectionId: number }) {
  return customFetch<boolean>(`/api/starrocks/deployment-jobs/${jobId}:deploy?connectionId=${connectionId}`, { method: 'POST' });
}

export function syncStarRocksDeploymentJobStatus(jobId: number) {
  return customFetch<StarRocksDeploymentJob>(`/api/starrocks/deployment-jobs/${jobId}:sync-deployment-status`, { method: 'POST' });
}

export function syncAllStarRocksDeploymentJobStatus() {
  return customFetch<{ list: StarRocksDeploymentJob[] }>('/api/starrocks/deployment-jobs/actions/sync-deployment-status', { method: 'POST' });
}

export function dropStarRocksDeploymentJob({ jobId, connectionId }: { jobId: number; connectionId: number }) {
  return customFetch<boolean>(`/api/starrocks/deployment-jobs/${jobId}:drop?connectionId=${connectionId}`, { method: 'POST' });
}
