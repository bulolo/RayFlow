'use client';

import { useQuery } from '@tanstack/react-query';
import { listFlinkJobSummaries, type FlinkJobSummaryResponse } from '@/shared/api';
import { collectAllPages } from '@/shared/api/pagination';
import { getStoredTenantSlug } from '@/shared/tenant/storage';

const INDEX_PAGE_SIZE = 200;

export function useDevelopmentJobIndex(enabled: boolean) {
  const tenantSlug = getStoredTenantSlug();
  return useQuery({
    queryKey: ['development-job-index', tenantSlug],
    enabled,
    queryFn: (): Promise<FlinkJobSummaryResponse[]> => collectAllPages(
      (page, size) => listFlinkJobSummaries({ page, size }),
      (job) => job.id,
      INDEX_PAGE_SIZE,
    ),
  });
}
