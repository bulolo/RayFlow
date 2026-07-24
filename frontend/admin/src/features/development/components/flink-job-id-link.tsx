'use client';

import { ExternalLink } from 'lucide-react';
import { getFlinkUiUrl, type FlinkJobLinkInfo } from '@/features/development/lib/flink-ui';

type FlinkJobIdLinkProps = {
  address?: string;
  className?: string;
  flinkJobId?: string | null;
  job?: FlinkJobLinkInfo | null;
  jobId?: number | null;
  status?: string | null;
};

export function FlinkJobIdLink({
  address = '',
  className = 'font-semibold text-primary hover:underline',
  flinkJobId,
  job,
  jobId,
  status,
}: FlinkJobIdLinkProps) {
  const runtimeJobId = flinkJobId ?? job?.flinkJobId;
  if (!runtimeJobId) {
    return <span>-</span>;
  }
  const linkJob: FlinkJobLinkInfo = {
    ...job,
    id: job?.id ?? jobId ?? undefined,
    flinkJobId: runtimeJobId,
    status: status ?? job?.status,
  };

  return (
    <a
      href={getFlinkUiUrl(address, linkJob)}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      title={`打开 Flink UI · ${runtimeJobId}`}
    >
      <span>{runtimeJobId}</span>
      <ExternalLink className="ml-1 inline h-3 w-3 align-[-2px]" />
    </a>
  );
}
