'use client';

import { useQuery } from '@tanstack/react-query';
import { listFlinkJobSummaries, type FlinkJobSummaryResponse } from '@/shared/api';
import { getStoredTenantSlug } from '@/shared/tenant/storage';

const INDEX_PAGE_SIZE = 200;

export function useDevelopmentJobIndex(enabled: boolean) {
  const tenantSlug = getStoredTenantSlug();
  return useQuery({
    queryKey: ['development-job-index', tenantSlug],
    enabled,
    queryFn: async (): Promise<FlinkJobSummaryResponse[]> => {
      const first = await listFlinkJobSummaries({ page: 1, size: INDEX_PAGE_SIZE });
      const jobsById = new Map((first.list ?? []).map((job) => [job.id, job]));
      let pages = Math.max(1, first.pagination?.pages ?? 1);
      for (let page = 2; page <= pages; page += 1) {
        const response = await listFlinkJobSummaries({ page, size: INDEX_PAGE_SIZE });
        for (const job of response.list ?? []) jobsById.set(job.id, job);
        pages = Math.max(pages, response.pagination?.pages ?? pages);
      }
      return Array.from(jobsById.values());
    },
  });
}
