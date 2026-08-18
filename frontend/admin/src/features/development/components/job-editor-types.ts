import type { ColumnInfo } from '@/shared/api';

export type PreviewData = {
  previewType?: string;
  message?: string;
  truncated?: boolean;
  columns: ColumnInfo[];
  data: Array<Record<string, unknown>>;
  changeLog?: Array<Record<string, unknown>>;
  eventCount?: number;
  jobId?: string;
  status?: string;
};
