'use client';

import { Camera, CheckCircle2, CircleAlert, FileSearch, HelpCircle, Loader2, Maximize2, Plus, RefreshCw, Rocket, Terminal, Trash2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  type FlinkJobResponse,
  type FlinkJobRequest,
  type FlinkJobExecutionResponse,
  type FlinkRuntimeResponse,
  useGetFlinkCheckpoints,
  useGetSystemDefaults,
  useListFlinkJobVersions,
  useListFlinkJobExecutions,
  useListFlinkJarResources,
  useListFlinkSavepoints,
  useRetryFlinkJobVersionImageBuild,
} from '@/shared/api';
import { Button, Field, Modal, SelectField, Tooltip } from '@/components/ui';
import { getFlinkUiUrl } from '@/features/development/lib/flink-ui';
import { type FlinkConfigEntry, parseFlinkConfigEntries, stringifyFlinkConfigEntries } from '@/features/development/lib/job-command-preview';
import { getErrorMessage } from '@/lib/error-message';
import { formatBackendUtcDateTime } from '@/lib/date';
import {
  buildRayFlowExecutionInfo,
  executionStageLabel,
  formatExecutionDuration,
  formatExecutionTime,
  isActiveExecutionStatus,
  parseExecutionRuntimeSummary,
} from '@/features/development/lib/job-executions';
import { getJobStatusMeta, InfoRow, Badge } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';
import { statusTone } from '@/shared/ui/status-tone';
import { K8sDiagnosticsModal } from '@/features/development/components/k8s-diagnostics-modal';
import { buildSubmitTypeOptions, isK8sApplicationJob, isRuntimeAvailableForExecutionMode, normalizeSubmitType } from '@/features/development/lib/execution-mode';
import {
  findK8sResourceFlinkConfig,
  findK8sRuntimeStorageConfig,
  migrateK8sResourceFlinkConfig,
  removeK8sRuntimeStorageConfig,
} from '@/features/development/lib/flink-resource-config';

export { JarConfigPanel } from '@/features/development/components/jar-config-panel';
export { CommandPreviewPanel } from '@/features/development/components/command-preview-panel';
export { JobInfoPanel } from '@/features/development/components/job-info-panel';
export { AlertSettingsPanel } from '@/features/development/components/alert-settings-panel';

function imagePublishStatusMeta(status?: string) {
  if (status === 'BUILDING') {
    return {
      label: '镜像构建中',
      description: 'Worker 正在构建镜像并推送到镜像仓库，完成后会自动回写镜像地址和构建日志。',
      tone: 'warning' as const,
      boxClassName: 'border-amber-200 bg-amber-50/70 text-amber-800',
      textClassName: 'text-amber-700',
    };
  }
  if (status === 'FAILED') {
    return {
      label: '镜像构建失败',
      description: '镜像构建或推送失败，请查看构建日志定位原因。',
      tone: 'danger' as const,
      boxClassName: 'border-rose-200 bg-rose-50/70 text-rose-800',
      textClassName: 'text-rose-700',
    };
  }
  if (status === 'PUBLISHED') {
    return {
      label: '镜像已发布',
      description: '镜像已构建并推送到镜像仓库。',
      tone: 'success' as const,
      boxClassName: 'border-emerald-100 bg-emerald-50/60 text-emerald-800',
      textClassName: 'text-emerald-800',
    };
  }
  return null;
}

function FieldLabelWithHelp({ content, label }: { content: string; label: string }) {
  return (
    <div className="mb-1.5 flex items-center gap-1.5">
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      <Tooltip
        content={content}
        side="right"
        tooltipClassName="w-72 whitespace-normal text-left leading-5"
      >
        <HelpCircle className="h-3.5 w-3.5 cursor-help text-slate-400" />
      </Tooltip>
    </div>
  );
}

function standaloneDependencyModeMeta(jarBaseline?: string) {
  if (jarBaseline === 'RUNTIME_MANAGED') {
    return {
      label: '运行时级：Standalone 自行处理全部依赖',
      shortLabel: '运行时级',
      description: '当前运行时已自行安装 Paimon、CDC、Kafka、数据库驱动、UDF、文件系统 Plugin 等全部依赖；RayFlow 不会随作业提交附加 JAR。',
      toneClassName: 'border-emerald-200 bg-emerald-50/70 text-emerald-900',
    };
  }
  if (jarBaseline === 'RAYFLOW_MANAGED') {
    return {
      label: '基准级：已安装 RayFlow 基准依赖',
      shortLabel: '基准级',
      description: 'RayFlow 基准 Paimon、Hadoop 依赖已安装到 Standalone 运行时；CDC、Kafka、数据库驱动、UDF 等仍按作业级附加依赖选择。',
      toneClassName: 'border-sky-200 bg-sky-50/70 text-sky-900',
    };
  }
  return {
    label: '作业级：依赖随作业提交',
    shortLabel: '作业级',
    description: 'Standalone 未声明全局依赖处理方式；连接器、驱动、Catalog 和 UDF 等附加 JAR 需要在当前作业中选择并随作业提交。',
    toneClassName: 'border-amber-200 bg-amber-50/70 text-amber-900',
  };
}

function formatDateTime(value?: string) {
  return formatBackendUtcDateTime(value);
}

function formatEpochMillis(value: unknown) {
  if (value === undefined || value === null || value === '') return '-';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function executionOverviewMeta(row: FlinkJobExecutionResponse | null) {
  if (row?.status === 'FINISHED') {
    return {
      icon: CheckCircle2,
      title: '执行成功',
      description: '作业已正常结束。',
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      iconClassName: 'text-emerald-600',
    };
  }
  if (row?.status === 'FAILED' || row?.status === 'ERROR') {
    return {
      icon: XCircle,
      title: row.flinkJobId ? 'Flink 运行失败' : '提交失败',
      description: row.flinkJobId ? '作业已提交到 Flink，但运行过程中失败。' : '作业未成功提交到 Flink，因此没有 Flink Job ID。',
      className: 'border-rose-200 bg-rose-50 text-rose-700',
      iconClassName: 'text-rose-600',
    };
  }
  if (isActiveExecutionStatus(row?.status)) {
    return {
      icon: Loader2,
      title: '执行中',
      description: '作业仍在运行或等待提交，执行记录会继续刷新。',
      className: 'border-amber-200 bg-amber-50 text-amber-700',
      iconClassName: 'animate-spin text-amber-600',
    };
  }
  return {
    icon: Terminal,
    title: executionStageLabel(row),
    description: '当前执行状态可在 RayFlow 信息中查看。',
    className: 'border-slate-200 bg-slate-50 text-slate-700',
    iconClassName: 'text-slate-500',
  };
}

type ExecutionLogTab = 'overview' | 'flink' | 'rayflow';

function readText(source: Record<string, unknown> | undefined, key: string) {
  const value = source?.[key];
  return value === undefined || value === null || value === '' ? '-' : String(value);
}

function readNumber(source: Record<string, unknown> | undefined, key: string) {
  const value = source?.[key];
  return typeof value === 'number' ? value : Number(value ?? 0) || 0;
}

export function VersionsPanel({
  draft,
  job,
  onPublish,
  publishPending,
}: {
  draft: FlinkJobRequest;
  job: FlinkJobResponse | null;
  onPublish: (remark?: string) => void | Promise<void>;
  publishPending: boolean;
}) {
  const [remark, setRemark] = useState('');
  const [imageLogDialog, setImageLogDialog] = useState<{
    digest?: string;
    imageUri?: string;
    log: string;
    status?: string;
    versionName?: string;
    versionNo?: number;
  } | null>(null);
  const systemDefaults = useGetSystemDefaults({
    query: {
      refetchOnWindowFocus: false,
    },
  });
  const versions = useListFlinkJobVersions(job?.id ?? 0, {
    query: {
      enabled: Boolean(job?.id),
      refetchInterval: (query) => {
        const data = query.state.data;
        return Array.isArray(data) && data.some((row) => row.imagePublishStatus === 'BUILDING') ? 2000 : false;
      },
      refetchOnMount: 'always',
    },
  });
  const retryImageBuild = useRetryFlinkJobVersionImageBuild();
  const rows = versions.data ?? [];
  const versionRetention = systemDefaults.data?.jobVersionRetention ?? 5;
  const publishesImage = isK8sApplicationJob(draft);

  async function handlePublish() {
    await onPublish(remark);
    setRemark('');
  }

  async function handleRetryImageBuild(versionId?: number, versionName?: string) {
    if (!job?.id || !versionId) return;
    try {
      await retryImageBuild.mutateAsync({ id: job.id, versionId });
      toast.success(`已重新提交 ${versionName ?? `版本 #${versionId}`} 镜像构建`);
      await versions.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '重试镜像构建失败'));
    }
  }

  return (
    <>
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="flex items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <div className="text-xs font-bold text-muted-foreground">历史版本</div>
          <div className="mt-1 text-[11px] font-medium text-slate-400">发布快照、镜像构建结果与版本日志集中在这里。</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => void handlePublish()}
            disabled={!job?.id || publishPending}
          >
            {publishPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
            {publishPending ? (publishesImage ? '构建镜像中' : '发布中') : publishesImage ? '发布并构建镜像' : '发布'}
          </Button>
        </div>
      </div>
      <div className="mt-4 space-y-2">
        <label className="block text-xs font-bold text-muted-foreground">发布备注</label>
        <textarea
          className="min-h-20 w-full resize-none rounded-lg border border-border bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
          placeholder="描述本次发布内容，例如：调整运行模式、更新 SQL 逻辑、变更依赖 JAR"
          value={remark}
          onChange={(event) => setRemark(event.target.value)}
          disabled={!job?.id || publishPending}
        />
        <div className="text-[11px] font-semibold text-muted-foreground">
          {publishesImage
            ? '发布会记录当前已保存的作业定义快照，并构建 SQL 作业镜像推送到镜像仓库。'
            : '发布会记录当前已保存的作业定义快照。'}
          仅保留最近 {versionRetention} 个发布版本，版本号会持续递增。
        </div>
      </div>
      {!job?.id ? (
        <div className="mt-4 rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
          请先选择并保存作业，再发布历史版本。
        </div>
      ) : (
        <>
        {publishPending ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            <div className="flex items-center gap-2 font-bold">
              <Loader2 className="h-4 w-4 animate-spin" />
              {publishesImage ? '正在构建镜像并推送到镜像仓库' : '正在发布作业版本'}
            </div>
            <div className="mt-1 leading-5 text-amber-700">
              {publishesImage
                ? '发布完成后会自动生成历史版本，并可在版本卡片中查看镜像地址、摘要和构建日志。'
                : '发布完成后会自动刷新历史版本列表。'}
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-slate-700">版本列表</div>
            <div className="mt-1 text-[11px] font-medium text-slate-400">查看最近发布快照与镜像构建结果。</div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={() => void versions.refetch()}
            disabled={versions.isFetching || publishPending}
            aria-busy={versions.isFetching}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${versions.isFetching ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
            {versions.isFetching ? '同步中' : '刷新'}
          </Button>
        </div>
        {versions.isLoading ? (
        <div className="mt-4 space-y-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-16 animate-pulse rounded-lg border border-border bg-slate-50" />
          ))}
        </div>
      ) : rows.length ? (
        <div className="mt-4 max-h-[calc(100vh-16rem)] space-y-2 overflow-y-auto pr-1">
          {rows.map((version) => {
            const imageLogKey = String(version.id ?? version.versionNo ?? version.versionName);
            const imageStatusMeta = imagePublishStatusMeta(version.imagePublishStatus);
            return (
            <div key={imageLogKey} className="rounded-xl border border-border bg-white px-4 py-3 text-xs shadow-sm transition hover:border-slate-300">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{version.versionName ?? `V${version.versionNo ?? '-'}`}</Badge>
                    <span className="font-bold text-slate-800">版本 #{version.versionNo ?? '-'}</span>
                  </div>
                  <div className="mt-2 break-words font-medium leading-5 text-slate-500">
                    {version.remark || '无发布备注'}
                  </div>
                </div>
                <div className="shrink-0 space-y-2 text-right">
                  <div className="text-[11px] font-semibold text-muted-foreground">{formatDateTime(version.createdAt)}</div>
                  {version.imagePublishLog ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => setImageLogDialog({
                        digest: version.imageDigest,
                        imageUri: version.imageUri,
                        log: version.imagePublishLog || '',
                        status: version.imagePublishStatus,
                        versionName: version.versionName,
                        versionNo: version.versionNo,
                      })}
                    >
                      查看构建日志
                    </Button>
                  ) : null}
                  {version.imagePublishStatus === 'FAILED' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      onClick={() => void handleRetryImageBuild(version.id, version.versionName ?? undefined)}
                      disabled={retryImageBuild.isPending || versions.isFetching}
                    >
                      {retryImageBuild.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      重试构建
                    </Button>
                  ) : null}
                </div>
              </div>
              {imageStatusMeta ? (
                <div className={`mt-3 rounded-lg border px-3 py-2 ${imageStatusMeta.boxClassName}`}>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                    {version.imagePublishStatus === 'BUILDING' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    <Badge tone={imageStatusMeta.tone}>{version.imagePublishStatus}</Badge>
                    <span>{imageStatusMeta.label}</span>
                  </div>
                  <div className={`mt-1 text-[11px] font-semibold leading-5 ${imageStatusMeta.textClassName}`}>
                    {imageStatusMeta.description}
                  </div>
                  {version.imageUri || version.imageDigest ? (
                    <div className={`mt-1 break-all font-mono text-[11px] leading-5 ${imageStatusMeta.textClassName}`}>
                      {version.imageDigest || version.imageUri}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
          })}
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
          暂无历史版本。点击发布后会记录当前作业定义快照。
        </div>
      )}
      </>
      )}
      <div className="mt-4 space-y-1 border-t border-border-subtle pt-3 text-xs font-medium text-muted-foreground">
        <InfoRow label="当前作业" value={draft.jobName || job?.jobName || '-'} />
        <InfoRow label="作业类型" value={draft.jobType || job?.jobType || '-'} />
        <InfoRow label="更新时间" value={formatDateTime(job?.updatedAt)} />
      </div>
    </div>
    <Modal
      open={Boolean(imageLogDialog)}
      onOpenChange={(open) => {
        if (!open) setImageLogDialog(null);
      }}
      title={imageLogDialog?.versionName || imageLogDialog?.versionNo ? `镜像构建日志 · ${imageLogDialog.versionName ?? `V${imageLogDialog.versionNo}`}` : '镜像构建日志'}
      titleExtra={imageLogDialog?.status ? <Badge tone="success">{imageLogDialog.status}</Badge> : null}
      showSubmit={false}
      cancelLabel="关闭"
      size="xl"
      className="h-[82vh]"
      bodyClassName="overflow-hidden p-0"
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 space-y-2 border-b border-border-subtle bg-slate-50/80 p-4 text-xs">
          <InfoRow label="镜像地址" value={imageLogDialog?.imageUri || '-'} />
          <InfoRow label="镜像摘要" value={imageLogDialog?.digest || '-'} />
        </div>
        <pre className="min-h-0 flex-1 overflow-auto bg-slate-950 px-4 py-3 font-mono text-[11px] leading-5 text-slate-100">
          {imageLogDialog?.log || '暂无构建日志'}
        </pre>
      </div>
    </Modal>
    </>
  );
}

export function SavepointsPanel({
  clusterAddress,
  draft,
  isRunning,
  job,
  onChange,
  onTrigger,
}: {
  clusterAddress?: string;
  draft: FlinkJobRequest;
  isRunning: boolean;
  job: FlinkJobResponse | null;
  onChange: (value: FlinkJobRequest) => void;
  onTrigger: () => void;
}) {
  const statusMeta = getJobStatusMeta(job?.status);
  const isK8sApplication = isK8sApplicationJob(job);
  const hasToken = useAuthStore((state) => state.authenticated);
  const savepoints = useListFlinkSavepoints(job?.id ?? 0, {
    query: {
      enabled: hasToken && Boolean(job?.id),
      refetchOnMount: 'always',
    },
  });
  const checkpoints = useGetFlinkCheckpoints(job?.id ?? 0, {
    query: {
      enabled: hasToken && Boolean(job?.id && job?.flinkJobId) && !isK8sApplication,
      refetchOnMount: 'always',
      retry: false,
    },
  });
  const savepointRows = savepoints.data ?? [];
  const checkpointCounts = checkpoints.data?.counts as Record<string, unknown> | undefined;
  const checkpointLatest = checkpoints.data?.latest as Record<string, unknown> | undefined;
  const latestCompleted = checkpointLatest?.completed as Record<string, unknown> | undefined;
  const latestFailed = checkpointLatest?.failed as Record<string, unknown> | undefined;
  const latestRestored = checkpointLatest?.restored as Record<string, unknown> | undefined;
  const checkpointHistory = (checkpoints.data?.history ?? []).slice(0, 5);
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
      <div className="border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">保存点 (Savepoints)</div>
      <div className="mt-3 space-y-1 text-xs font-medium text-muted-foreground">
        <InfoRow label="Flink Job ID" value={flinkJobIdNode} />
        <InfoRow label="当前状态" value={statusMeta?.label || '-'} />
        <InfoRow label="恢复路径" value={job?.savepointPath || '-'} />
      </div>
      <div className="mt-4 rounded-lg border border-border bg-zinc-50 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-muted-foreground">Checkpoint 状态</div>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void checkpoints.refetch()} disabled={!job?.flinkJobId || checkpoints.isFetching}>
            刷新
          </Button>
        </div>
        {isK8sApplication ? (
          <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-3 text-xs font-semibold text-sky-700">
            K8s Application 的 Checkpoint 由 Flink Operator 管理，请在执行记录中打开 K8s 诊断查看状态与事件。
          </div>
        ) : !job?.flinkJobId ? (
          <div className="rounded-md border border-dashed border-border bg-white px-3 py-3 text-center text-xs font-semibold text-muted-foreground">
            作业尚未提交到 Flink，暂无 Checkpoint 状态。
          </div>
        ) : checkpoints.isLoading ? (
          <div className="space-y-2">
            <div className="h-12 animate-pulse rounded-md bg-white" />
            <div className="h-20 animate-pulse rounded-md bg-white" />
          </div>
        ) : checkpoints.isError ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-xs font-semibold text-amber-700">
            无法读取 Flink Checkpoint 状态。作业可能已结束，或 Flink Runtime 不再保留该 Job ID。
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                ['成功', readNumber(checkpointCounts, 'completed')],
                ['失败', readNumber(checkpointCounts, 'failed')],
                ['进行中', readNumber(checkpointCounts, 'in_progress')],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md bg-white px-2 py-2">
                  <div className="text-base font-bold text-slate-800">{value}</div>
                  <div className="text-[10px] font-semibold text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-xs text-muted-foreground">
              <InfoRow label="最近成功 ID" value={readText(latestCompleted, 'id')} />
              <InfoRow label="最近成功路径" value={readText(latestCompleted, 'external_path')} />
              <InfoRow label="最近失败 ID" value={readText(latestFailed, 'id')} />
              <InfoRow label="最近恢复路径" value={readText(latestRestored, 'external_path')} />
            </div>
            {checkpointHistory.length ? (
              <div className="max-h-36 space-y-1 overflow-y-auto">
                {checkpointHistory.map((item, index) => (
                  <div key={`${String(item.id ?? 'checkpoint')}-${index}`} className="flex items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5 text-[11px] font-semibold text-muted-foreground">
                    <span className="min-w-0 truncate">#{String(item.id ?? '-')} · {String(item.status ?? '-')}</span>
                    <span className="shrink-0">{formatEpochMillis(item.trigger_timestamp)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>
      <div className="mt-4">
        <FieldLabelWithHelp
          label="下次提交恢复路径"
          content="用于重新提交作业时从指定 savepoint 恢复状态。它不是 checkpoint 存储目录；只有恢复、迁移或升级作业时才需要填写。"
        />
        <input
          value={draft.savepointPath ?? ''}
          onChange={(event) => onChange({ ...draft, savepointPath: event.target.value })}
          placeholder="s3://rayflow-artifacts/savepoints/job/savepoint-xxx"
          className="h-9 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:opacity-50"
        />
      </div>
      <Button onClick={onTrigger} disabled={!job || !isRunning} variant="primary" className="mt-4 flex w-full items-center justify-center gap-1.5">
        <Camera className="h-3.5 w-3.5" />
        触发 Savepoint
      </Button>
      {!isRunning ? <div className="mt-3 text-center text-xs font-medium text-muted-foreground">只有运行中的作业可以触发 Savepoint。</div> : null}
      <div className="mt-5 border-t border-border-subtle pt-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-muted-foreground">快照列表</div>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void savepoints.refetch()} disabled={!job?.id || savepoints.isFetching}>
            刷新
          </Button>
        </div>
        {savepoints.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="h-16 animate-pulse rounded-lg border border-border bg-slate-50" />
            ))}
          </div>
        ) : savepointRows.length ? (
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {savepointRows.map((row) => {
              const restorePath = row.location || row.targetDirectory || '';
              return (
                <div key={row.id ?? row.requestId ?? row.createdAt} className="rounded-lg border border-border bg-white p-3 text-xs shadow-sm">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-700">{row.status || 'TRIGGERED'}</span>
                    <span className="shrink-0 text-[11px] font-medium text-muted-foreground">{formatDateTime(row.createdAt)}</span>
                  </div>
                  <div className="space-y-1 text-muted-foreground">
                    <InfoRow label="位置" value={restorePath || '-'} />
                    <InfoRow label="Request ID" value={row.requestId || '-'} />
                    <InfoRow label="停止作业" value={row.cancelJob ? '是' : '否'} />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="mt-2 h-7 px-2 text-xs"
                    disabled={!restorePath}
                    onClick={() => onChange({ ...draft, savepointPath: restorePath })}
                  >
                    用于恢复
                  </Button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
            暂无 Savepoint 记录。运行中的作业触发后会在这里出现。
          </div>
        )}
      </div>
    </div>
  );
}

export function HistoryPanel({ job }: { job: FlinkJobResponse | null }) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const [logRowId, setLogRowId] = useState<number | null>(null);
  const [diagnosticsRowId, setDiagnosticsRowId] = useState<number | null>(null);
  const [syncingVisible, setSyncingVisible] = useState(false);
  const mountedRef = useRef(false);
  const executions = useListFlinkJobExecutions(job?.id ?? 0, {
    query: {
      enabled: hasToken && Boolean(job?.id),
      refetchInterval: (query) => {
        const data = query.state.data as Array<{ status?: string }> | undefined;
        return job?.status === 'RUNNING' || data?.some((row) => isActiveExecutionStatus(row.status)) ? 3000 : false;
      },
      refetchOnMount: 'always',
    },
  });
  const rows = executions.data ?? [];
  const logRow = rows.find((row) => row.id === logRowId) ?? null;
  const diagnosticsRow = rows.find((row) => row.id === diagnosticsRowId) ?? null;
  const isK8sApplication = isK8sApplicationJob(job);
  const showSyncing = executions.isFetching || syncingVisible;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (executions.isFetching) {
      window.setTimeout(() => {
        if (mountedRef.current) setSyncingVisible(true);
      }, 0);
      return;
    }
    if (!syncingVisible) return;
    const timer = window.setTimeout(() => setSyncingVisible(false), 650);
    return () => window.clearTimeout(timer);
  }, [executions.isFetching, syncingVisible]);

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2">
        <div className="text-xs font-bold text-muted-foreground">执行记录</div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          onClick={() => void executions.refetch()}
          disabled={!job?.id}
          aria-busy={showSyncing}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${showSyncing ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
          {showSyncing ? '同步中' : '刷新'}
        </Button>
      </div>
      {!job?.id ? (
        <div className="mt-4 rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
          请选择一个作业查看执行记录。
        </div>
      ) : executions.isLoading ? (
        <div className="mt-4 space-y-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-20 animate-pulse rounded-lg border border-border bg-slate-50" />
          ))}
        </div>
      ) : rows.length ? (
        <div className="mt-4 max-h-[calc(100vh-10rem)] space-y-3 overflow-y-auto pr-1">
          {rows.map((row) => {
            const statusMeta = getJobStatusMeta(row.status);
            const runtimeSummary = parseExecutionRuntimeSummary(row);
            return (
              <div key={row.id ?? `${row.flinkJobId}-${row.startTime}`} className="overflow-hidden rounded-lg border border-border bg-white text-xs shadow-sm">
                <div className="flex w-full items-start justify-between gap-3 bg-slate-50/80 px-4 py-3 text-left">
                  <span className="min-w-0 space-y-1">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-800">执行 #{row.id ?? '-'}</span>
                      <Badge tone={statusTone(row.status)}>{statusMeta?.label || row.status || '未知'}</Badge>
                    </span>
                    <span className="block text-muted-foreground">开始于 {formatDateTime(row.startTime)}</span>
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 border-t border-border/70 px-4 py-3 text-muted-foreground sm:grid-cols-2">
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2 sm:col-span-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Flink Job ID</div>
                    <div className="mt-1 break-all font-mono text-[11px] font-semibold leading-5 text-slate-700" title={row.flinkJobId || '-'}>
                      {row.flinkJobId || '-'}
                    </div>
                  </div>
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">结束时间</div>
                    <div className="mt-1 whitespace-nowrap font-semibold text-slate-700">{formatDateTime(row.endTime)}</div>
                  </div>
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">耗时</div>
                    <div className="mt-1 font-semibold text-slate-700">{formatExecutionDuration(row.duration)}</div>
                  </div>
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">版本 / 并行度</div>
                    <div className="mt-1 truncate font-semibold text-slate-700">{runtimeSummary.versionName || row.versionName || '草稿'} / {runtimeSummary.parallelism ?? '-'}</div>
                  </div>
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">K8s 资源</div>
                    <div className="mt-1 truncate font-semibold text-slate-700">
                      JM {runtimeSummary.jobManagerMemory || '-'} / TM {runtimeSummary.taskManagerMemory || '-'} / Slots {runtimeSummary.taskSlots ?? '-'}
                    </div>
                  </div>
                  {runtimeSummary.applicationImage ? (
                    <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2 sm:col-span-2">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">镜像</div>
                      <div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-700" title={runtimeSummary.applicationImage}>
                        {runtimeSummary.applicationImage}
                      </div>
                    </div>
                  ) : null}
                </div>
                <div className="border-t border-border/70 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-muted-foreground">执行日志</div>
                    <div className="flex items-center gap-2">
                      {isK8sApplication ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => setDiagnosticsRowId(row.id ?? null)}
                          disabled={!row.id}
                        >
                          <FileSearch className="h-3.5 w-3.5" />
                          诊断
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => setLogRowId(row.id ?? null)}
                        disabled={!row.id}
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                        查看日志
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
          暂无执行记录。运行调试后会在这里记录每一次执行。
        </div>
      )}
      <ExecutionLogModal
        key={`log-${logRowId ?? 'closed'}`}
        job={job}
        onClose={() => setLogRowId(null)}
        open={Boolean(logRow)}
        row={logRow}
      />
      <K8sDiagnosticsModal
        key={`diagnostics-${diagnosticsRowId ?? 'closed'}`}
        job={job}
        onClose={() => setDiagnosticsRowId(null)}
        open={Boolean(diagnosticsRow)}
        row={diagnosticsRow}
      />
    </div>
  );
}

function ExecutionLogModal({
  job,
  onClose,
  open,
  row,
}: {
  job: FlinkJobResponse | null;
  onClose: () => void;
  open: boolean;
  row: FlinkJobExecutionResponse | null;
}) {
  const statusMeta = getJobStatusMeta(row?.status);
  const [activeTab, setActiveTab] = useState<ExecutionLogTab>('flink');
  const flinkLog = row?.errorLog?.trim() || '';
  const rayFlowInfo = buildRayFlowExecutionInfo(row, job);
  const runtimeSummary = parseExecutionRuntimeSummary(row);
  const overviewMeta = executionOverviewMeta(row);
  const OverviewIcon = overviewMeta.icon;

  const tabs: Array<{ key: ExecutionLogTab; label: string }> = [
    { key: 'overview', label: '概览' },
    { key: 'flink', label: 'Flink 错误' },
    { key: 'rayflow', label: 'RayFlow 信息' },
  ];

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={row?.id ? `执行日志 #${row.id}` : '执行日志'}
      titleExtra={<Badge tone={statusTone(row?.status)}>{statusMeta?.label || row?.status || '未知'}</Badge>}
      showSubmit={false}
      cancelLabel="关闭"
      size="wide"
      className="h-[86vh]"
      bodyClassName="overflow-hidden p-0"
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="grid shrink-0 grid-cols-1 gap-2 border-b border-border-subtle bg-slate-50/80 p-4 text-xs sm:grid-cols-4">
          <div className="rounded-md bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">开始时间</div>
            <div className="mt-1 font-semibold text-slate-700">{formatExecutionTime(row?.startTime)}</div>
          </div>
          <div className="rounded-md bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">结束时间</div>
            <div className="mt-1 font-semibold text-slate-700">{formatExecutionTime(row?.endTime)}</div>
          </div>
          <div className="rounded-md bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">耗时</div>
            <div className="mt-1 font-semibold text-slate-700">{formatExecutionDuration(row?.duration)}</div>
          </div>
          <div className="min-w-0 rounded-md bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">Flink Job ID</div>
            <div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-700" title={row?.flinkJobId || '-'}>
              {row?.flinkJobId || '-'}
            </div>
          </div>
          <div className="min-w-0 rounded-md bg-white px-3 py-2 sm:col-span-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">运行配置</div>
            <div className="mt-1 truncate text-[11px] font-semibold text-slate-700">
              {runtimeSummary.versionName || row?.versionName || '草稿'} · 并行度 {runtimeSummary.parallelism ?? '-'} · JM {runtimeSummary.jobManagerMemory || '-'} · TM {runtimeSummary.taskManagerMemory || '-'} · Slots {runtimeSummary.taskSlots ?? '-'}
            </div>
          </div>
          <div className="min-w-0 rounded-md bg-white px-3 py-2 sm:col-span-2">
            <div className="text-[10px] font-bold uppercase text-muted-foreground">镜像</div>
            <div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-700" title={runtimeSummary.applicationImage || '-'}>
              {runtimeSummary.applicationImage || '-'}
            </div>
          </div>
        </div>
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle bg-white px-4">
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`h-7 rounded px-3 text-xs font-bold transition-colors ${activeTab === tab.key ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-900'}`}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        {activeTab === 'overview' ? (
          <div className="min-h-0 flex-1 overflow-auto bg-white p-5">
            <div className={`mb-4 flex items-start gap-3 rounded-lg border p-4 ${overviewMeta.className}`}>
              <OverviewIcon className={`mt-0.5 h-6 w-6 shrink-0 ${overviewMeta.iconClassName}`} />
              <div className="min-w-0">
                <div className="text-base font-bold">{overviewMeta.title}</div>
                <div className="mt-1 text-sm font-medium leading-6 opacity-80">{overviewMeta.description}</div>
              </div>
            </div>
            <div className="grid gap-3 text-sm md:grid-cols-2">
              <div className="rounded-lg border border-border bg-slate-50 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                  <OverviewIcon className={`h-4 w-4 ${overviewMeta.iconClassName}`} />
                  执行阶段
                </div>
                <div className="mt-2 text-base font-bold text-slate-900">{executionStageLabel(row)}</div>
                <div className="mt-2 text-sm font-medium leading-6 text-muted-foreground">
                  当前执行的生命周期阶段，用来区分提交失败、Flink 运行失败、成功完成和执行中。
                </div>
              </div>
              <div className="rounded-lg border border-border bg-slate-50 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                  {flinkLog ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <CircleAlert className="h-4 w-4 text-amber-600" />}
                  日志可用性
                </div>
                <div className="mt-2 text-base font-bold text-slate-900">{flinkLog ? '已采集 Flink 错误日志' : '暂无 Flink 错误日志'}</div>
                <div className="mt-2 text-sm font-medium leading-6 text-muted-foreground">
                  {flinkLog ? '可在「Flink 错误」tab 查看完整错误堆栈。' : '当前执行没有错误日志，或 Flink Runtime 未返回异常信息。'}
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'flink' ? (
          <div className="flex min-h-0 flex-1 flex-col bg-slate-950">
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-slate-800 px-4 text-xs font-bold text-zinc-400">
              <Terminal className="h-3.5 w-3.5 text-amber-500" />
              Flink 错误日志
            </div>
            <pre className="min-h-0 flex-1 overflow-auto p-5 font-mono text-[12px] leading-5 text-slate-100">
              {flinkLog || '暂无 Flink 错误日志。'}
            </pre>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col bg-slate-950">
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-slate-800 px-4 text-xs font-bold text-zinc-400">
              <Terminal className="h-3.5 w-3.5 text-amber-500" />
              RayFlow 执行信息
            </div>
            <pre className="min-h-0 flex-1 overflow-auto p-5 font-mono text-[12px] leading-5 text-slate-100">
              {rayFlowInfo}
            </pre>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function SettingsPanel({
  clusterList,
  draft,
  groupOptions,
  onChange,
}: {
  clusterList: FlinkRuntimeResponse[];
  draft: FlinkJobRequest;
  groupOptions: string[];
  onChange: (value: FlinkJobRequest) => void;
}) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const [flinkConfigMode, setFlinkConfigMode] = useState<'visual' | 'json'>('visual');
  const [visualFlinkConfigEntries, setVisualFlinkConfigEntries] = useState<FlinkConfigEntry[]>([]);
  const lastSyncedFlinkConfigRef = useRef<string | undefined>(undefined);
  const jarResources = useListFlinkJarResources(undefined, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const activeJarResources = useMemo(
    () => (jarResources.data?.list ?? []).filter((resource) => resource.status === 'ACTIVE' && resource.id),
    [jarResources.data?.list],
  );
  const dependencyJarResources = useMemo(
    () => activeJarResources.filter((resource) => !draft.jarUri || resource.storageUri !== draft.jarUri),
    [activeJarResources, draft.jarUri],
  );
  const selectedDependencyIds = useMemo(
    () => new Set((draft.dependencyRefs ?? '').split(',').map((value) => value.trim()).filter(Boolean)),
    [draft.dependencyRefs],
  );
  const selectedCluster = useMemo(
    () => clusterList.find((cluster) => cluster.id === draft.clusterId),
    [clusterList, draft.clusterId],
  );
  const isSelectedK8sApplicationRuntime = selectedCluster?.clusterType === 'kubernetes'
    && selectedCluster?.deploymentMode === 'application';
  const isSelectedStandaloneRuntime = Boolean(selectedCluster)
    && !isSelectedK8sApplicationRuntime;
  const standaloneDependencyMode = standaloneDependencyModeMeta(selectedCluster?.jarBaseline);
  const runtimeDisplayName = selectedCluster?.clusterName || '当前运行时';
  const isRayFlowManagedStandaloneRuntime = isSelectedStandaloneRuntime
    && selectedCluster?.jarBaseline === 'RAYFLOW_MANAGED';
  const isRuntimeManagedStandaloneRuntime = isSelectedStandaloneRuntime
    && selectedCluster?.jarBaseline === 'RUNTIME_MANAGED';
  const isManagedBaselineResource = (resource: (typeof dependencyJarResources)[number]) =>
    resource.resourceScope === 'PLATFORM'
    && resource.loadTarget === 'FLINK_LIB'
    && (resource.resourceName === 'paimon-flink' || resource.resourceName === 'flink-shaded-hadoop-2-uber');
  const managedBaselineResources = isRayFlowManagedStandaloneRuntime
    ? dependencyJarResources.filter(isManagedBaselineResource)
    : [];
  const selectableDependencyJarResources = (isRuntimeManagedStandaloneRuntime
    ? []
    : isRayFlowManagedStandaloneRuntime
      ? dependencyJarResources.filter((resource) => !isManagedBaselineResource(resource))
      : [...dependencyJarResources])
    .sort((left, right) =>
      Number(selectedDependencyIds.has(String(right.id)))
      - Number(selectedDependencyIds.has(String(left.id))));
  const dependencyUsageHint = !selectedCluster
      ? '请先选择 Flink 运行时；RayFlow 会按该运行时的依赖处理方式决定附加 JAR 是随作业提交、打入镜像，还是完全由运行时自行提供。'
      : isSelectedK8sApplicationRuntime
      ? `K8s Application：运行时「${runtimeDisplayName}」会把选中的依赖按“加载位置”打入当前作业镜像。S3 Plugin 由 Flink 基础镜像提供并在构建时启用，不属于附加 JAR。`
      : isRuntimeManagedStandaloneRuntime
      ? `运行时级：Standalone 运行时「${runtimeDisplayName}」自行处理全部依赖，RayFlow 不会随作业提交附加 JAR。`
      : isRayFlowManagedStandaloneRuntime
      ? `基准级：Standalone 运行时「${runtimeDisplayName}」已安装 RayFlow 基准依赖，RayFlow 会跳过集群已有的 Paimon、Hadoop；CDC、Kafka、数据库驱动仍按作业选择。S3 Plugin 不属于基准依赖，使用 S3 时仍需管理员按运行时说明从 Flink 的 opt 目录启用。`
      : `作业级：Standalone 运行时「${runtimeDisplayName}」未声明全局依赖处理，所选依赖会随作业提交。S3 Plugin 不能作为附加 JAR，使用 S3 时请让管理员按运行时说明从 Flink 的 opt 目录启用。`;

  function toggleDependency(resourceId: number) {
    const nextIds = new Set(selectedDependencyIds);
    const idValue = String(resourceId);
    if (nextIds.has(idValue)) {
      nextIds.delete(idValue);
    } else {
      nextIds.add(idValue);
    }
    onChange({ ...draft, dependencyRefs: Array.from(nextIds).join(',') });
  }

  const paimonCdcPreset = useMemo(() => {
    if (draft.jobType !== 'JAR'
      || draft.mainClass?.trim() !== 'org.apache.paimon.flink.action.FlinkActions') return null;
    const args = draft.args?.trim() ?? '';
    const presets = [
      { action: 'mysql_sync_database', label: 'MySQL CDC', resources: [['flink-sql-connector-mysql-cdc', '3.6.0-2.2'], ['mysql-connector-java', '8.0.27']] },
      { action: 'mysql_sync_table', label: 'MySQL CDC', resources: [['flink-sql-connector-mysql-cdc', '3.6.0-2.2'], ['mysql-connector-java', '8.0.27']] },
      { action: 'mongodb_sync_database', label: 'MongoDB CDC', resources: [['flink-sql-connector-mongodb-cdc', '3.6.0-2.2']] },
      { action: 'mongodb_sync_table', label: 'MongoDB CDC', resources: [['flink-sql-connector-mongodb-cdc', '3.6.0-2.2']] },
      { action: 'postgres_sync_table', label: 'PostgreSQL CDC', resources: [['flink-sql-connector-postgres-cdc', '3.6.0-2.2']] },
      { action: 'kafka_sync_database', label: 'Kafka CDC', resources: [['flink-sql-connector-kafka', '5.0.0-2.2']] },
      { action: 'kafka_sync_table', label: 'Kafka CDC', resources: [['flink-sql-connector-kafka', '5.0.0-2.2']] },
    ];
    const action = args.split(/\s+/, 1)[0];
    const preset = presets.find((candidate) => action === candidate.action);
    if (!preset) return null;
    const resources = [
      ['paimon-flink', '1.4.2'],
      ['paimon-flink-cdc', '1.4.2'],
      ...preset.resources,
    ];
    return {
      label: preset.label,
      resourceNames: new Set(resources.map(([name]) => name)),
      resourceKeys: new Set(resources.map(([name, version]) => `${name}:${version}`)),
    };
  }, [draft.args, draft.jobType, draft.mainClass]);

  function applyPaimonCdcDependencies() {
    if (!paimonCdcPreset) return;
    const nextIds = new Set(selectedDependencyIds);
    selectableDependencyJarResources.forEach((resource) => {
      if (resource.id && paimonCdcPreset.resourceNames.has(resource.resourceName ?? '')) {
        nextIds.delete(String(resource.id));
      }
      const resourceKey = `${resource.resourceName ?? ''}:${resource.resourceVersion ?? ''}`;
      if (resource.id && paimonCdcPreset.resourceKeys.has(resourceKey)) {
        nextIds.add(String(resource.id));
      }
    });
    onChange({ ...draft, dependencyRefs: Array.from(nextIds).join(',') });
  }

  const availableClusterList = useMemo(
    () => clusterList.filter((cluster) => isRuntimeAvailableForExecutionMode(cluster, draft.executionMode ?? 'standalone')),
    [clusterList, draft.executionMode],
  );
  const submitTypeOptions = buildSubmitTypeOptions(draft.jobType ?? 'SQL', draft.executionMode ?? 'standalone');
  const flinkConfigState = useMemo(() => parseFlinkConfigEntries(draft.flinkConfig), [draft.flinkConfig]);
  const reservedK8sResourceEntries = useMemo(
    () => draft.executionMode === 'k8s-application' ? findK8sResourceFlinkConfig(draft.flinkConfig) : [],
    [draft.executionMode, draft.flinkConfig],
  );
  const reservedK8sStorageEntries = useMemo(
    () => draft.executionMode === 'k8s-application' ? findK8sRuntimeStorageConfig(draft.flinkConfig) : [],
    [draft.executionMode, draft.flinkConfig],
  );
  const effectiveK8sResources = useMemo(() => ({
    jobManagerMemory: draft.jobManagerMemory?.trim() || selectedCluster?.defaultJobManagerMemory || '1024m',
    jobManagerCpu: draft.jobManagerCpu || selectedCluster?.defaultJobManagerCpu || 1,
    taskManagerMemory: draft.taskManagerMemory?.trim() || selectedCluster?.defaultTaskManagerMemory || '1024m',
    taskManagerCpu: draft.taskManagerCpu || selectedCluster?.defaultTaskManagerCpu || 1,
    taskSlots: draft.taskSlots || selectedCluster?.defaultTaskSlots || 1,
  }), [draft.jobManagerCpu, draft.jobManagerMemory, draft.taskManagerCpu, draft.taskManagerMemory, draft.taskSlots, selectedCluster]);

  useEffect(() => {
    if (draft.flinkConfig === lastSyncedFlinkConfigRef.current) return;
    lastSyncedFlinkConfigRef.current = draft.flinkConfig;
    setVisualFlinkConfigEntries(flinkConfigState.invalid ? [] : flinkConfigState.entries);
  }, [draft.flinkConfig, flinkConfigState.entries, flinkConfigState.invalid]);

  function updateFlinkConfigEntries(entries: FlinkConfigEntry[]) {
    const nextConfig = stringifyFlinkConfigEntries(entries);
    lastSyncedFlinkConfigRef.current = nextConfig;
    setVisualFlinkConfigEntries(entries);
    onChange({ ...draft, flinkConfig: nextConfig });
  }

  function updateFlinkConfigEntry(index: number, patch: Partial<FlinkConfigEntry>) {
    updateFlinkConfigEntries(visualFlinkConfigEntries.map((entry, currentIndex) => (
      currentIndex === index ? { ...entry, ...patch } : entry
    )));
  }

  function addFlinkConfigEntry() {
    updateFlinkConfigEntries([...visualFlinkConfigEntries, { key: '', value: '' }]);
  }

  function migrateReservedK8sResources() {
    const result = migrateK8sResourceFlinkConfig(draft);
    onChange(result.draft);
    if (result.invalidKeys.length) {
      toast.error('部分运行资源值格式不正确，请修正后重新迁移');
      return;
    }
    toast.success(`已将 ${result.migratedKeys.length} 项配置迁移到运行资源`);
  }

  function useK8sRuntimeStorage() {
    onChange(removeK8sRuntimeStorageConfig(draft));
    toast.success('已改为使用 K8s 运行时的作业独立存储目录');
  }

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">作业参数配置</div>
      <div className="space-y-3">
        <Field label="作业名称" value={draft.jobName ?? ''} onChange={(event) => onChange({ ...draft, jobName: event.target.value })} required error={!draft.jobName?.trim() ? '请输入作业名称' : undefined} />
        <SelectField
          label="所属目录"
          value={draft.jobGroup ?? ''}
          onValueChange={(value) => onChange({ ...draft, jobGroup: value })}
          options={[{ label: '未分组', value: '' }, ...groupOptions.map((group) => ({ label: group, value: group }))]}
        />
        <SelectField
          label="作业类型"
          value={draft.jobType ?? 'SQL'}
          required
          onValueChange={(value) => {
            onChange({
              ...draft,
              args: value === 'SQL' ? '' : draft.args,
              content: value === 'JAR' ? '' : draft.content,
              executionMode: draft.executionMode ?? 'standalone',
              jobType: value,
              runtimeMode: value === 'SQL' || value === 'JAR' ? (draft.runtimeMode || 'STREAMING') : undefined,
              submitType: normalizeSubmitType(value, draft.executionMode ?? 'standalone', draft.submitType),
            });
          }}
          options={[
            { label: 'SQL', value: 'SQL' },
            { label: 'JAR', value: 'JAR' },
          ]}
        />
        {draft.jobType === 'SQL' || draft.jobType === 'JAR' ? (
          <div>
            <FieldLabelWithHelp
              label="运行模式"
              content={draft.jobType === 'JAR'
                ? '标识 JAR 作业按有限数据批处理执行，还是作为无界流任务持续运行；用于运维筛选、目录标记和调度认知。'
                : '决定 SQL 作业按有限数据批处理执行，还是按无界数据流持续执行。RayFlow 提交时会自动生成 execution.runtime-mode SET，不需要在 SQL 里手写。'}
            />
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-slate-50 p-1">
              {[
                { label: '流处理', value: 'STREAMING' },
                { label: '批处理', value: 'BATCH' },
              ].map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => onChange({ ...draft, runtimeMode: item.value })}
                  className={`h-8 rounded-md text-xs font-bold transition ${
                    (draft.runtimeMode || 'STREAMING') === item.value
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-muted-foreground hover:text-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <SelectField
          label="部署模式"
          value={draft.executionMode ?? 'standalone'}
          required
          onValueChange={(value) => {
            const selectedCluster = clusterList.find((cluster) => cluster.id === draft.clusterId);
            const keepCluster = selectedCluster ? isRuntimeAvailableForExecutionMode(selectedCluster, value) : true;
            onChange({
              ...draft,
              clusterId: keepCluster ? draft.clusterId : undefined,
              executionMode: value,
              submitType: normalizeSubmitType(draft.jobType ?? 'SQL', value, draft.submitType),
            });
          }}
          options={[
            { label: 'Standalone Session', value: 'standalone' },
            { label: 'K8s Application', value: 'k8s-application' },
          ]}
        />
        <SelectField
          label="提交通道"
          value={normalizeSubmitType(draft.jobType ?? 'SQL', draft.executionMode ?? 'standalone', draft.submitType)}
          disabled={submitTypeOptions.length === 1}
          required
          onValueChange={(value) => onChange({ ...draft, submitType: value })}
          options={submitTypeOptions}
        />
        <SelectField
          label="Flink 运行时"
          value={String(draft.clusterId ?? '')}
          onValueChange={(value) => onChange({ ...draft, clusterId: Number(value) || undefined })}
          options={[
            { label: '选择 Flink 运行时', value: '' },
            ...availableClusterList.map((cluster) => ({ label: cluster.clusterName ?? '-', value: String(cluster.id ?? '') })),
          ]}
          required
          error={!draft.clusterId ? '请选择 Flink 运行时' : undefined}
        />
        {draft.executionMode === 'standalone' ? (
          <div className={`rounded-lg border px-3 py-2 text-[11px] font-medium leading-5 ${selectedCluster ? standaloneDependencyMode.toneClassName : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">Standalone 依赖处理方式</span>
              <span className="shrink-0 rounded bg-white/80 px-2 py-0.5 text-[10px] font-bold">
                {selectedCluster ? standaloneDependencyMode.shortLabel : '未选择'}
              </span>
            </div>
            <div className="mt-1">
              {selectedCluster
                ? `${runtimeDisplayName}：${standaloneDependencyMode.label}`
                : '选择 Standalone 运行时后，这里会显示该运行时的依赖处理方式。'}
            </div>
            {selectedCluster ? (
              <div className="mt-1 opacity-90">{standaloneDependencyMode.description}</div>
            ) : null}
          </div>
        ) : null}
        <Field label="并行度" type="number" value={String(draft.parallelism ?? 1)} onChange={(event) => onChange({ ...draft, parallelism: Number(event.target.value) || 1 })} min={1} required />
        {draft.executionMode === 'k8s-application' ? (
          <div className="space-y-3 rounded-xl border border-border-subtle bg-slate-50/70 p-3">
            <div>
              <FieldLabelWithHelp
                label="作业镜像"
                content="作业镜像由发布版本时的镜像构建流程生成并回写，不支持在作业配置中手动填写。"
              />
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                <div className="break-all font-mono text-xs leading-5 text-slate-700">
                  {draft.applicationImage?.trim() || '发布版本并完成镜像构建后自动生成'}
                </div>
                <div className="mt-1 text-[11px] font-medium text-slate-400">
                  由镜像仓库配置、发布版本和 Worker 构建任务共同生成。
                </div>
              </div>
            </div>
            <div>
              <FieldLabelWithHelp
                label="运行资源"
                content="统一管理本作业的 CPU、总内存和 Slots；留空时继承所选 K8s 运行时。不要在高级 Flink 配置中重复填写同类参数。"
              />
              <div className="mb-2 space-y-1.5 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] font-medium leading-5 text-sky-900">
                <div>
                  <span className="font-bold">运行时默认</span>
                  <span className="ml-1 text-sky-700">{selectedCluster?.clusterName || '未选择运行时'}</span>
                  <div className="text-sky-800">
                    JM {selectedCluster?.defaultJobManagerMemory || '1024m'} / {selectedCluster?.defaultJobManagerCpu || 1} CPU · TM {selectedCluster?.defaultTaskManagerMemory || '1024m'} / {selectedCluster?.defaultTaskManagerCpu || 1} CPU · Slots {selectedCluster?.defaultTaskSlots || 1}
                  </div>
                </div>
                <div className="border-t border-sky-200 pt-1.5">
                  <span className="font-bold">当前作业生效</span>
                  <div className="text-sky-800">
                    JM {effectiveK8sResources.jobManagerMemory} / {effectiveK8sResources.jobManagerCpu} CPU · TM {effectiveK8sResources.taskManagerMemory} / {effectiveK8sResources.taskManagerCpu} CPU · Slots {effectiveK8sResources.taskSlots}
                  </div>
                </div>
                <div className="text-sky-700">留空项继承运行时；填写后仅覆盖当前作业。</div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="JM 内存" value={draft.jobManagerMemory ?? ''} onChange={(event) => onChange({ ...draft, jobManagerMemory: event.target.value })} placeholder={`继承 ${selectedCluster?.defaultJobManagerMemory || '1024m'}`} />
                <Field label="JM CPU" type="number" value={draft.jobManagerCpu ? String(draft.jobManagerCpu) : ''} onChange={(event) => onChange({ ...draft, jobManagerCpu: Number(event.target.value) || undefined })} placeholder={`继承 ${selectedCluster?.defaultJobManagerCpu || 1}`} />
                <Field label="TM 内存" value={draft.taskManagerMemory ?? ''} onChange={(event) => onChange({ ...draft, taskManagerMemory: event.target.value })} placeholder={`继承 ${selectedCluster?.defaultTaskManagerMemory || '1024m'}`} />
                <Field label="TM CPU" type="number" value={draft.taskManagerCpu ? String(draft.taskManagerCpu) : ''} onChange={(event) => onChange({ ...draft, taskManagerCpu: Number(event.target.value) || undefined })} placeholder={`继承 ${selectedCluster?.defaultTaskManagerCpu || 1}`} />
                <div className="col-span-2">
                  <Field label="TM Slots" type="number" value={draft.taskSlots ? String(draft.taskSlots) : ''} onChange={(event) => onChange({ ...draft, taskSlots: Number(event.target.value) || undefined })} placeholder={`继承 ${selectedCluster?.defaultTaskSlots || 1}`} />
                </div>
              </div>
            </div>
          </div>
        ) : null}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <FieldLabelWithHelp
              label="高级 Flink 配置"
              content="管理 Checkpoint、状态后端、RocksDB、网络、重启策略等运行行为。K8s 作业的 CPU、总内存、并行度和 Slots 请在运行资源中配置。"
            />
            <div className="flex rounded-lg border border-border bg-slate-50 p-0.5">
              {[
                { label: '可视化', value: 'visual' },
                { label: 'JSON', value: 'json' },
              ].map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setFlinkConfigMode(item.value as 'visual' | 'json')}
                  className={`h-6 rounded-md px-2 text-[11px] font-bold transition ${flinkConfigMode === item.value ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-700'}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2 rounded-lg border border-border bg-white p-2.5">
            {reservedK8sResourceEntries.length ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <div className="font-bold">检测到重复的运行资源参数</div>
                <div className="mt-1 leading-5">
                  {reservedK8sResourceEntries.map((entry) => `${entry.label}（${entry.key}）`).join('、')}
                </div>
                <div className="mt-1 text-amber-800">这些参数由“运行资源”统一管理，迁移后会从高级配置中删除。</div>
                <Button type="button" size="sm" variant="secondary" className="mt-2 h-7 px-2 text-xs" onClick={migrateReservedK8sResources}>
                  迁移到运行资源
                </Button>
              </div>
            ) : null}
            {reservedK8sStorageEntries.length ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <div className="font-bold">检测到作业自定义 points 目录</div>
                <div className="mt-1 leading-5">
                  {reservedK8sStorageEntries.map((entry) => `${entry.label}（${entry.key}）`).join('、')}
                </div>
                <div className="mt-1 text-amber-800">K8s 作业由运行时基础目录自动生成作业独立路径。</div>
                <Button type="button" size="sm" variant="secondary" className="mt-2 h-7 px-2 text-xs" onClick={useK8sRuntimeStorage}>
                  使用运行时目录
                </Button>
              </div>
            ) : null}
            {flinkConfigMode === 'json' ? (
              <>
                <textarea
                  value={draft.flinkConfig ?? '{}'}
                  onChange={(event) => onChange({ ...draft, flinkConfig: event.target.value })}
                  placeholder={'{\n  "execution.checkpointing.interval": "30s",\n  "state.backend.type": "rocksdb",\n  "pipeline.operator-chaining": "true"\n}'}
                  rows={8}
                  className="min-h-40 w-full rounded-lg border border-border bg-white px-3 py-2.5 font-mono text-xs leading-5 outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
                />
                <div className="text-[11px] leading-5 text-muted-foreground">
                  配置会保存为作业级 `flinkConfiguration`。K8s CPU、总内存、并行度和 Slots 由“运行资源”统一管理。
                </div>
              </>
            ) : (
              <>
                {flinkConfigState.invalid ? (
                  <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                    当前 Flink 配置不是合法 JSON 对象，可切到 JSON 修正，或重置后重新添加配置项。
                    <Button type="button" size="sm" variant="ghost" className="ml-2 h-6 px-2 text-xs" onClick={() => onChange({ ...draft, flinkConfig: '{}' })}>重置</Button>
                  </div>
                ) : null}
                {!flinkConfigState.invalid ? (
                  <div className="space-y-1.5">
                    {visualFlinkConfigEntries.length ? (
                      visualFlinkConfigEntries.map((entry, index) => (
                        <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)_2rem] gap-1.5">
                          <input
                            value={entry.key}
                            onChange={(event) => updateFlinkConfigEntry(index, { key: event.target.value })}
                            placeholder="配置键，例如 execution.checkpointing.interval"
                            className="h-8 min-w-0 rounded-md border border-border bg-white px-2 text-xs font-semibold outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
                          />
                          <input
                            value={entry.value}
                            onChange={(event) => updateFlinkConfigEntry(index, { value: event.target.value })}
                            placeholder="配置值，例如 30s"
                            className="h-8 min-w-0 rounded-md border border-border bg-white px-2 text-xs outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 w-8 p-0 text-rose-600"
                            aria-label="删除配置"
                            onClick={() => updateFlinkConfigEntries(visualFlinkConfigEntries.filter((_, currentIndex) => currentIndex !== index))}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))
                    ) : (
                      <div className="rounded-md bg-slate-50 px-3 py-2 text-xs font-medium text-muted-foreground">
                        暂无作业级 Flink 配置。点击下方按钮添加配置项，或切换 JSON 粘贴整段配置。
                      </div>
                    )}
                    <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => addFlinkConfigEntry()}>
                      <Plus className="h-3.5 w-3.5" />
                      添加自定义配置
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
        {draft.jobType === 'SQL' || draft.jobType === 'JAR' ? (
          <div>
            <FieldLabelWithHelp
              label="附加 JAR 依赖"
              content={!selectedCluster
                ? '请先选择 Flink 运行时；这里会按运行时类型和 Standalone 依赖处理方式展示可选依赖。'
                : isRuntimeManagedStandaloneRuntime
                ? '当前 Standalone 运行时为运行时级依赖处理，RayFlow 不会从这里提交附加 JAR。'
                : isRayFlowManagedStandaloneRuntime
                  ? '当前 Standalone 运行时为基准级依赖处理；RayFlow 基准依赖由运行时提供，其他连接器、驱动和扩展依赖仍在这里选择。'
                  : isSelectedK8sApplicationRuntime
                    ? '当前 K8s Application 运行时会把选中的依赖打入当前作业镜像。'
                : draft.jobType === 'JAR'
                  ? '主程序 JAR 请在作业定义中选择；这里仅声明连接器、驱动和扩展依赖。S3 等 Flink 文件系统 Plugin 属于运行时能力，不在这里选择。'
                  : '这里声明 SQL 使用的连接器、驱动、Catalog 和 UDF 等依赖。S3 等 Flink 文件系统 Plugin 属于运行时能力，不在这里选择。'}
            />
            <div className="mb-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] font-medium leading-5 text-sky-900">
              {dependencyUsageHint}
            </div>
            {paimonCdcPreset && !isRuntimeManagedStandaloneRuntime && selectedCluster ? (
                <Button type="button" size="sm" variant="secondary" className="mb-2 h-7 text-xs" onClick={applyPaimonCdcDependencies}>
                  应用 Paimon {paimonCdcPreset.label} 依赖
                </Button>
              ) : null}
            {managedBaselineResources.length > 0 ? (
              <div className="mb-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <div className="text-[11px] font-bold text-emerald-900">运行时 RayFlow 基准依赖（自动加载，不随作业提交）</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {managedBaselineResources.map((resource) => (
                    <span key={resource.id} className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      {resource.resourceName} {resource.resourceVersion ?? ''} · 自动加载
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-border bg-white p-2">
              {!selectedCluster ? (
                <div className="px-2 py-2 text-xs font-medium text-muted-foreground">请先选择 Flink 运行时</div>
              ) : isRuntimeManagedStandaloneRuntime ? (
                <div className="px-2 py-2 text-xs font-medium text-muted-foreground">运行时级：Standalone 自行处理全部依赖，RayFlow 不提交附加 JAR</div>
              ) : selectableDependencyJarResources.length > 0 ? (
                selectableDependencyJarResources.map((resource) => {
                  const idValue = String(resource.id);
                  const checked = selectedDependencyIds.has(idValue);
                  return (
                    <label key={resource.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary/20"
                        checked={checked}
                        onChange={() => resource.id && toggleDependency(resource.id)}
                      />
                      <span className="min-w-0 flex-1 truncate">{resource.resourceName}</span>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                        {resource.loadTarget === 'FLINK_LIB' ? 'Flink Lib' : resource.loadTarget === 'PLUGIN' ? 'Plugin' : 'User Lib'}
                      </span>
                      <span className="shrink-0 text-slate-400">{resource.resourceVersion ?? '1.0.0'}</span>
                    </label>
                  );
                })
              ) : (
                <div className="px-2 py-2 text-xs font-medium text-muted-foreground">资源中心暂无启用的 JAR 资源</div>
              )}
            </div>
          </div>
        ) : null}
        <Field label="描述" value={draft.description ?? ''} onChange={(event) => onChange({ ...draft, description: event.target.value })} />
        <Field label="标签" placeholder="例如：demo,batch,paimon" value={draft.jobTags ?? ''} onChange={(event) => onChange({ ...draft, jobTags: event.target.value })} />
        <Field label="文档链接" placeholder="例如：https://docs.example.com/job-doc" value={draft.docUrl ?? ''} onChange={(event) => onChange({ ...draft, docUrl: event.target.value })} />
      </div>
    </div>
  );
}
