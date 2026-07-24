'use client';

import { useEffect, useMemo } from 'react';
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
  const { hasActiveJob, hasK8sImageBuilding } = useMemo(() => {
    const hasActiveJob = jobs.some((job) => job.status === 'RUNNING' || job.status === 'SUBMITTING');
    const hasK8sImageBuilding = jobs.some((job) => (
      job.publishStatus === 'PUBLISHED'
        && !job.applicationImage
        && (job.submitType === 'K8S_APPLICATION' || job.executionMode === 'k8s-application')
    ));
    return { hasActiveJob, hasK8sImageBuilding };
  }, [jobs]);

  useEffect(() => {
    if (!hasActiveJob && !hasK8sImageBuilding) return;

    const timer = window.setInterval(() => {
      void (activeView === 'ops' ? refetchOpsJobs() : refetchJobs());
    }, hasK8sImageBuilding ? 2000 : 10000);

    return () => window.clearInterval(timer);
  }, [activeView, hasActiveJob, hasK8sImageBuilding, refetchJobs, refetchOpsJobs]);
}
