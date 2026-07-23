'use client';

import { useEffect } from 'react';
interface JobLike {
  applicationImage?: string;
  executionMode?: string;
  publishStatus?: string;
  status?: string;
  submitType?: string;
}

type RefreshView = 'develop' | 'ops';

export function useJobAutoRefresh(
  jobs: JobLike[],
  refetchJobs: () => Promise<unknown>,
  refetchOpsJobs: () => Promise<unknown>,
  activeView: RefreshView,
) {
  useEffect(() => {
    const hasActiveJob = jobs.some((job) => job.status === 'RUNNING' || job.status === 'SUBMITTING');
    const hasK8sImageBuilding = jobs.some((job) => (
      job.publishStatus === 'PUBLISHED'
        && !job.applicationImage
        && (job.submitType === 'K8S_APPLICATION' || job.executionMode === 'k8s-application')
    ));
    if (!hasActiveJob && !hasK8sImageBuilding) return;

    const timer = window.setInterval(() => {
      void (activeView === 'ops' ? refetchOpsJobs() : refetchJobs());
    }, hasK8sImageBuilding ? 2000 : 10000);

    return () => window.clearInterval(timer);
  }, [activeView, jobs, refetchJobs, refetchOpsJobs]);
}
