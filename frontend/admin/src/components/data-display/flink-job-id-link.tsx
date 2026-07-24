'use client';

import { Tooltip } from '@/components/ui';
import { ExternalLink } from 'lucide-react';
import { getFlinkUiUrl, type FlinkJobLinkInfo } from '@/shared/domain/flink-ui';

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
    <Tooltip asChild content={`打开 Flink UI · ${runtimeJobId}`}><a
      href={getFlinkUiUrl(address, linkJob)}
      target="_blank"
      rel="noopener noreferrer"
      className={className}

    >
      <span>{runtimeJobId}</span>
      <ExternalLink className="ml-1 inline h-3 w-3 align-[-2px]" />
    </a></Tooltip>
  );
}
