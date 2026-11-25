'use client';

import { useQuery } from '@tanstack/react-query';
import { listJobSummaries, type JobSummaryResponse } from '@/shared/api';
import { collectAllPages } from '@/shared/api/pagination';
import { useTenantStore } from '@/stores/tenant-store';

const INDEX_PAGE_SIZE = 200;

export function useDevelopmentJobIndex(enabled: boolean, keyword?: string) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const normalizedKeyword = keyword?.trim() || undefined;
  return useQuery({
    queryKey: ['development-job-index', tenantSlug, normalizedKeyword],
    enabled,
    queryFn: ({ signal }): Promise<JobSummaryResponse[]> => collectAllPages(
      (page, size) => listJobSummaries({ page, size, keyword: normalizedKeyword }, { signal }),
      (job) => job.id,
      INDEX_PAGE_SIZE,
    ),
  });
}
