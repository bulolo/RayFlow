import { customFetch } from '@/shared/api/client';
import type { FlinkJobResponse } from '@/lib/sdk';

export function recoverFlinkJobRuntime(id: number) {
  return customFetch<FlinkJobResponse>(`/api/flink/jobs/${id}:recoverRuntime`, {
    method: 'POST',
  });
}
