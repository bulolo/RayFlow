'use client';

import type { FlinkJobResponse } from '@/shared/api';
import { Badge } from '@/features/development/components/job-editor-shared';
import { getJobStatusMeta, InfoRow } from '@/features/development/components/job-editor-shared';
import { getFlinkUiUrl } from '@/features/development/lib/flink-ui';
import { executionModeLabel, submitTypeLabel } from '@/features/development/lib/job-labels';
import { statusTone } from '@/shared/ui/status-tone';

export function JobInfoPanel({ job, clusterAddress }: { job: FlinkJobResponse | null; clusterAddress?: string }) {
  const statusMeta = getJobStatusMeta(job?.status);
  const flinkJobIdNode = job?.flinkJobId ? (
    job.id ? (
      <a href={getFlinkUiUrl(clusterAddress || '', job)} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">
        {job.flinkJobId}
      </a>
    ) : (
      job.flinkJobId
    )
  ) : (
    '-'
  );

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2">
        <div className="text-xs font-bold text-muted-foreground">信息详情</div>
        <Badge tone={statusTone(job?.status)}>{statusMeta?.label || '未知状态'}</Badge>
      </div>
      <div className="mt-3 space-y-1 text-xs font-medium text-muted-foreground">
        <InfoRow label="作业 ID" value={job?.id ? String(job.id) : '-'} />
        <InfoRow label="Flink Job ID" value={flinkJobIdNode} />
        {(job?.executionMode || '').toLowerCase().includes('k8s') ? (
          <InfoRow label="K8s Application" value={job?.k8sDeploymentName || '-'} />
        ) : null}
        <InfoRow label="作业名称" value={job?.jobName || '-'} />
        <InfoRow label="作业类型" value={job?.jobType || '-'} />
        <InfoRow label="提交通道" value={submitTypeLabel(job?.submitType)} />
        <InfoRow label="部署模式" value={executionModeLabel(job?.executionMode)} />
        <InfoRow label="创建时间" value={job?.createdAt || '-'} />
        <InfoRow label="更新时间" value={job?.updatedAt || '-'} />
      </div>
    </div>
  );
}
