import type { FlinkJobResponse } from '@/shared/api';

export function jobIdsFromTabs(jobs: FlinkJobResponse[]) {
  return jobs
    .map((job) => job.id)
    .filter((id): id is number => Boolean(id));
}

export function otherJobTabIds(jobs: FlinkJobResponse[], jobId: number) {
  return jobIdsFromTabs(jobs).filter((id) => id !== jobId);
}

export function jobTabIdsByIndex(jobs: FlinkJobResponse[], predicate: (index: number) => boolean) {
  return jobs
    .map((job, index) => (job.id && predicate(index) ? job.id : null))
    .filter((id): id is number => Boolean(id));
}

export function appendJobTabIds(current: number[], selectedJobId: number | null | undefined, nextJobId: number) {
  return Array.from(new Set([
    ...current,
    ...(selectedJobId ? [selectedJobId] : []),
    nextJobId,
  ]));
}
