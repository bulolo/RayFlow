import {
  createStarRocksDeploymentJob as createStarRocksDeploymentJobSdk,
  deleteStarRocksDeploymentJob as deleteStarRocksDeploymentJobSdk,
  deployStarRocksDeploymentJob as deployStarRocksDeploymentJobSdk,
  dropStarRocksDeploymentJob as dropStarRocksDeploymentJobSdk,
  getListStarRocksDeploymentJobsQueryKey,
  listStarRocksDeploymentJobGroups,
  listStarRocksDeploymentJobs as listStarRocksDeploymentJobsSdk,
  type ListStarRocksDeploymentJobsParams,
  syncAllStarRocksDeploymentJobStatus as syncAllStarRocksDeploymentJobStatusSdk,
  syncStarRocksDeploymentJobStatus as syncStarRocksDeploymentJobStatusSdk,
  updateStarRocksDeploymentJob as updateStarRocksDeploymentJobSdk,
} from '@/shared/api';
import type {
  StarRocksDeploymentJobForm,
} from '@/features/resource-center/types/starrocks-deployment-jobs';
export const starRocksDeploymentJobsQueryKey = (params: ListStarRocksDeploymentJobsParams) => getListStarRocksDeploymentJobsQueryKey(params);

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

export function listStarRocksDeploymentJobs(params: ListStarRocksDeploymentJobsParams) {
  return listStarRocksDeploymentJobsSdk(params);
}

export function listStarRocksDeploymentGroups() {
  return listStarRocksDeploymentJobGroups();
}

export function createStarRocksDeploymentJob(data: StarRocksDeploymentJobForm) {
  return createStarRocksDeploymentJobSdk(normalizeDeploymentJobForm(data));
}

export function updateStarRocksDeploymentJob({ id, data }: { id: number; data: StarRocksDeploymentJobForm }) {
  return updateStarRocksDeploymentJobSdk(id, normalizeDeploymentJobForm(data));
}

export function deleteStarRocksDeploymentJob(id: number) {
  return deleteStarRocksDeploymentJobSdk(id);
}

export function deployStarRocksDeploymentJob({ jobId, connectionId }: { jobId: number; connectionId: number }) {
  return deployStarRocksDeploymentJobSdk(jobId, { connectionId });
}

export function syncStarRocksDeploymentJobStatus(jobId: number) {
  return syncStarRocksDeploymentJobStatusSdk(jobId);
}

export function syncAllStarRocksDeploymentJobStatus() {
  return syncAllStarRocksDeploymentJobStatusSdk();
}

export function dropStarRocksDeploymentJob({ jobId, connectionId }: { jobId: number; connectionId: number }) {
  return dropStarRocksDeploymentJobSdk(jobId, { connectionId });
}
