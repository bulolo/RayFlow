'use client';

import type { JobResponse } from '@/shared/api';
import { Badge } from '@/features/development/components/job-editor-shared';
import { getJobStatusMeta, InfoRow } from '@/features/development/components/job-editor-shared';
import { FlinkJobIdLink } from '@/components/data-display/flink-job-id-link';
import { executionModeLabel, submitTypeLabel } from '@/shared/domain/job-labels';
import { statusTone } from '@/shared/ui/status-tone';
import { formatActorName } from './job-side-panels/shared';

export function JobInfoPanel({ job, clusterAddress }: { job: JobResponse | null; clusterAddress?: string }) {
  const statusMeta = getJobStatusMeta(job?.status);
  const flinkJobIdNode = <FlinkJobIdLink address={clusterAddress} job={job} />;

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2">
        <div className="text-xs font-bold text-muted-foreground">信息详情</div>
        <Badge tone={statusTone(job?.status)}>{statusMeta?.label || '未知状态'}</Badge>
      </div>
      <div className="mt-3 space-y-1 text-xs font-medium text-muted-foreground">
        <InfoRow label="作业 ID" value={job?.id ? String(job.id) : '-'} />
        {job?.jobType !== 'SHELL' && job?.jobType !== 'STARROCKS_SQL' ? <InfoRow label="Flink Job ID" value={flinkJobIdNode} /> : null}
        {(job?.executionMode || '').toLowerCase().includes('k8s') ? (
          <InfoRow label="K8s Application" value={job?.k8sDeploymentName || '-'} />
        ) : null}
        <InfoRow label="作业名称" value={job?.jobName || '-'} />
        <InfoRow label="作业类型" value={job?.jobType === 'SQL' ? 'Flink SQL' : job?.jobType === 'JAR' ? 'Flink JAR' : job?.jobType === 'STARROCKS_SQL' ? 'StarRocks SQL' : job?.jobType || '-'} />
        <InfoRow label="创建人" value={formatActorName(job?.creatorName, job?.createdBy)} />
        {job?.jobType === 'STARROCKS_SQL' ? (
          <>
            <InfoRow label="执行引擎" value="StarRocks JDBC" />
            <InfoRow label="SQL 类型" value={job.starrocksStatementType === 'COMMAND' ? '数据变更 SQL' : '查询 SQL'} />
          </>
        ) : (
          <>
            <InfoRow label="提交通道" value={submitTypeLabel(job?.submitType)} />
            <InfoRow label={job?.jobType === 'SHELL' ? '执行模式' : '部署模式'} value={executionModeLabel(job?.executionMode)} />
          </>
        )}
        <InfoRow label="创建时间" value={job?.createdAt || '-'} />
        <InfoRow label="更新时间" value={job?.updatedAt || '-'} />
      </div>
    </div>
  );
}
