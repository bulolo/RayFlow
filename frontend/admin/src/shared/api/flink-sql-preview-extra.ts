import { customFetch } from '@/shared/api/client';

interface FlinkSqlPreviewResult {
  columns?: Array<{ name?: string; type?: string }>;
  data?: Array<Record<string, unknown>>;
  changeLog?: Array<Record<string, unknown>>;
  message?: string;
  previewType?: string;
  truncated?: boolean;
  eventCount?: number;
  jobId?: string;
  status?: string;
}

export function getFlinkSqlPreview(clusterId: number, jobId: string) {
  return customFetch<FlinkSqlPreviewResult>(
    `/api/flink/sql:preview/${encodeURIComponent(jobId)}?clusterId=${clusterId}`,
    { method: 'GET' },
  );
}

export function stopFlinkSqlPreview(clusterId: number, jobId: string) {
  return customFetch<FlinkSqlPreviewResult>(
    `/api/flink/sql:preview/${encodeURIComponent(jobId)}?clusterId=${clusterId}`,
    { method: 'DELETE' },
  );
}
