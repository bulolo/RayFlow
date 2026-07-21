import { useEffect } from 'react';
interface JobLike {
  status?: string;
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
    if (!hasActiveJob) return;

    const timer = window.setInterval(() => {
      void (activeView === 'ops' ? refetchOpsJobs() : refetchJobs());
    }, 10000);

    return () => window.clearInterval(timer);
  }, [activeView, jobs, refetchJobs, refetchOpsJobs]);
}
