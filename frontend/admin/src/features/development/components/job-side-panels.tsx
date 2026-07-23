'use client';

import { Camera, FileSearch, HelpCircle, Loader2, Maximize2, Play, Plus, RefreshCw, Rocket, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  type FlinkJobResponse,
  type FlinkJobRequest,
  type FlinkRuntimeResponse,
  type FlinkJobVersionResponse,
  useGetFlinkCheckpoints,
  useGetSystemDefaults,
  useDeleteFlinkJobVersion,
  useListFlinkJobVersions,
  useListFlinkJobExecutions,
  useListFlinkJarResources,
  useListFlinkSavepoints,
  useRetryFlinkJobVersionImageBuild,
  useStartFlinkJobVersion,
} from '@/shared/api';
import { Button, ConfirmModal, Field, Modal, SelectField, Tooltip } from '@/components/ui';
import { getFlinkUiUrl } from '@/features/development/lib/flink-ui';
import { type FlinkConfigEntry, parseFlinkConfigEntries, stringifyFlinkConfigEntries } from '@/features/development/lib/job-command-preview';
import { getErrorMessage } from '@/lib/error-message';
import { formatBackendUtcDateTime } from '@/lib/date';
import {
  formatExecutionDuration,
  isActiveExecutionStatus,
  parseExecutionRuntimeSummary,
} from '@/features/development/lib/job-executions';
import { getJobStatusMeta, InfoRow, Badge } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';
import { statusTone } from '@/shared/ui/status-tone';
import { K8sDiagnosticsModal } from '@/features/development/components/k8s-diagnostics-modal';
import { ExecutionLogModal } from '@/features/development/components/execution-log-modal';
import { buildSubmitTypeOptions, isK8sApplicationJob, isRuntimeAvailableForExecutionMode, normalizeSubmitType } from '@/features/development/lib/execution-mode';
import {
  findK8sResourceFlinkConfig,
  findK8sRuntimeStorageConfig,
  migrateK8sResourceFlinkConfig,
  removeK8sRuntimeStorageConfig,
} from '@/features/development/lib/flink-resource-config';
import { flinkJarUsageLabel } from '@/features/resource-center/lib/flink-jar-usage';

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
      label: '运行时级：Standalone 自行处理作业依赖',
      shortLabel: '运行时级',
      description: '当前运行时已自行安装 Paimon、Paimon Action、CDC、Kafka、数据库驱动、UDF、文件系统 Plugin 等作业依赖；RayFlow 不会随作业提交附加 JAR。',
      toneClassName: 'border-emerald-200 bg-emerald-50/70 text-emerald-900',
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

function formatActorName(name?: string, id?: number) {
  if (name) return name;
  return id ? `用户 #${id}` : '-';
}

function formatEpochMillis(value: unknown) {
  if (value === undefined || value === null || value === '') return '-';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function readText(source: Record<string, unknown> | undefined, key: string) {
  const value = source?.[key];
  return value === undefined || value === null || value === '' ? '-' : String(value);
}

function readNumber(source: Record<string, unknown> | undefined, key: string) {
  const value = source?.[key];
  return typeof value === 'number' ? value : Number(value ?? 0) || 0;
}

function formatMillis(value: unknown) {
  const millis = Number(value);
  if (!Number.isFinite(millis) || millis <= 0) return '-';
  if (millis < 1000) return `${millis}ms`;
  if (millis < 60_000) return `${(millis / 1000).toFixed(1)}s`;
  return `${Math.floor(millis / 60_000)}m ${Math.round((millis % 60_000) / 1000)}s`;
}

function formatBytes(value: unknown) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size >= 10 || unitIndex === 0 ? size.toFixed(0) : size.toFixed(1)} ${units[unitIndex]}`;
}

function checkpointStatusTone(status: unknown): 'success' | 'warning' | 'danger' | 'neutral' {
  const normalized = String(status ?? '').toUpperCase();
  if (normalized === 'COMPLETED') return 'success';
  if (normalized === 'FAILED') return 'danger';
  if (normalized === 'IN_PROGRESS') return 'warning';
  return 'neutral';
}

export function VersionsPanel({
  draft,
  job,
  onPublish,
  onVersionsChanged,
  publishPending,
}: {
  draft: FlinkJobRequest;
  job: FlinkJobResponse | null;
  onPublish: (remark?: string) => void | Promise<void>;
  onVersionsChanged?: () => void | Promise<void>;
  publishPending: boolean;
}) {
  const [remark, setRemark] = useState('');
  const [imageLogDialog, setImageLogDialog] = useState<{
    digest?: string;
    imageUri?: string;
    log: string;
    status?: string;
    versionId?: number;
    versionName?: string;
    versionNo?: number;
  } | null>(null);
  const [pendingDeleteVersion, setPendingDeleteVersion] = useState<FlinkJobVersionResponse | null>(null);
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
  const deleteVersion = useDeleteFlinkJobVersion();
  const startVersion = useStartFlinkJobVersion();
  const rows = versions.data ?? [];
  const liveImageLogVersion = imageLogDialog?.versionId
    ? rows.find((version) => version.id === imageLogDialog.versionId)
    : null;
  const imageLogDialogView = liveImageLogVersion
    ? {
      ...imageLogDialog,
      digest: liveImageLogVersion.imageDigest,
      imageUri: liveImageLogVersion.imageUri,
      log: liveImageLogVersion.imagePublishLog || imageLogDialog?.log || '',
      status: liveImageLogVersion.imagePublishStatus,
      versionName: liveImageLogVersion.versionName,
      versionNo: liveImageLogVersion.versionNo,
    }
    : imageLogDialog;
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
      await onVersionsChanged?.();
    } catch (error) {
      toast.error(getErrorMessage(error, '重试镜像构建失败'));
    }
  }

  function versionRunDisabledReason(version: FlinkJobVersionResponse) {
    if (version.currentRunning) return '当前作业正在运行此版本';
    if (job?.status === 'RUNNING' || job?.status === 'SUBMITTING') return '作业已有运行中的实例，请先取消后再运行其他版本';
    if (version.imagePublishStatus && version.imagePublishStatus !== 'PUBLISHED') {
      return version.imagePublishStatus === 'BUILDING'
        ? '该版本镜像仍在构建中'
        : '该版本镜像未构建完成，不能运行';
    }
    if (version.imagePublishStatus === 'PUBLISHED' && !version.imageUri) return '该版本缺少镜像地址，不能运行';
    return null;
  }

  async function handleStartVersion(version: FlinkJobVersionResponse) {
    if (!job?.id || !version.id) return;
    const disabledReason = versionRunDisabledReason(version);
    if (disabledReason) {
      toast.info(disabledReason);
      return;
    }
    try {
      await startVersion.mutateAsync({ id: job.id, versionId: version.id });
      toast.success(`已运行 ${version.versionName ?? `V${version.versionNo ?? version.id}`}`);
      await versions.refetch();
      await onVersionsChanged?.();
    } catch (error) {
      toast.error(getErrorMessage(error, '运行历史版本失败'));
    }
  }

  async function handleDeleteVersion() {
    if (!job?.id || !pendingDeleteVersion?.id) return;
    const versionLabel = pendingDeleteVersion.versionName ?? `V${pendingDeleteVersion.versionNo ?? pendingDeleteVersion.id}`;
    if (pendingDeleteVersion.imagePublishStatus === 'BUILDING') {
      toast.info('镜像构建中，不能删除版本，请等待构建结束后再删除');
      return;
    }
    try {
      await deleteVersion.mutateAsync({ id: job.id, versionId: pendingDeleteVersion.id });
      toast.success(`已删除作业版本 ${versionLabel}`);
      setPendingDeleteVersion(null);
      await versions.refetch();
      await onVersionsChanged?.();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除作业版本失败'));
    }
  }

  function openDeleteVersionConfirm(version: FlinkJobVersionResponse) {
    if (version.imagePublishStatus === 'BUILDING') {
      toast.info('镜像构建中，不能删除版本，请等待构建结束后再删除');
      return;
    }
    setPendingDeleteVersion(version);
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
            const publisherName = formatActorName(version.creatorName, version.createdBy);
            const runDisabledReason = versionRunDisabledReason(version);
            return (
            <div key={imageLogKey} className="rounded-xl border border-border bg-white px-3.5 py-3 text-xs shadow-sm transition hover:border-slate-300">
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone="info" className="shrink-0">{version.versionName ?? `V${version.versionNo ?? '-'}`}</Badge>
                  {version.currentRunning ? <Badge tone="success" className="shrink-0">当前运行</Badge> : null}
                  <span className="font-bold text-slate-800">版本 #{version.versionNo ?? '-'}</span>
                  <span className="min-w-0 truncate text-[11px] font-semibold text-muted-foreground" title={`发布人：${publisherName} · ${formatDateTime(version.createdAt)}`}>
                    发布人：{publisherName} · {formatDateTime(version.createdAt)}
                  </span>
                </div>
                <div className="mt-1.5 line-clamp-2 break-words font-medium leading-5 text-slate-600" title={version.remark || '无发布备注'}>
                  {version.remark || '无发布备注'}
                </div>
                {imageStatusMeta ? (
                  <div className={`mt-2 rounded-lg border px-2.5 py-1.5 ${imageStatusMeta.boxClassName}`}>
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] font-bold">
                      {version.imagePublishStatus === 'BUILDING' ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : null}
                      <Badge tone={imageStatusMeta.tone}>{version.imagePublishStatus}</Badge>
                      <span>{imageStatusMeta.label}</span>
                      <span className={`font-semibold ${imageStatusMeta.textClassName}`}>{imageStatusMeta.description}</span>
                    </div>
                    {version.imageUri || version.imageDigest ? (
                      <div className={`mt-1 truncate font-mono text-[11px] ${imageStatusMeta.textClassName}`} title={version.imageDigest || version.imageUri || ''}>
                        {version.imageDigest || version.imageUri}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="mt-2 flex flex-wrap justify-end gap-1 border-t border-border-subtle pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={version.currentRunning ? 'secondary' : 'ghost'}
                    className="h-7 px-2 text-[11px]"
                    onClick={() => void handleStartVersion(version)}
                    disabled={startVersion.isPending || Boolean(runDisabledReason)}
                    title={runDisabledReason ?? '运行此历史版本'}
                  >
                    {startVersion.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                    {version.currentRunning ? '运行中' : '运行'}
                  </Button>
                  {version.imagePublishLog ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px]"
                      title={version.imagePublishStatus === 'BUILDING' ? '查看实时日志' : '查看构建日志'}
                      onClick={() => setImageLogDialog({
                        digest: version.imageDigest,
                        imageUri: version.imageUri,
                        log: version.imagePublishLog || '',
                        status: version.imagePublishStatus,
                        versionId: version.id,
                        versionName: version.versionName,
                        versionNo: version.versionNo,
                      })}
                    >
                      <FileSearch className="h-3.5 w-3.5" />
                      日志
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
                      重试
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-50 hover:text-rose-700 disabled:text-slate-300"
                    onClick={() => openDeleteVersionConfirm(version)}
                    disabled={deleteVersion.isPending || versions.isFetching || version.imagePublishStatus === 'BUILDING'}
                    title={version.imagePublishStatus === 'BUILDING' ? '镜像构建中，不能删除版本' : '删除版本'}
                  >
                    {deleteVersion.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    删除
                  </Button>
                </div>
              </div>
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
      title={imageLogDialogView?.versionName || imageLogDialogView?.versionNo ? `镜像构建日志 · ${imageLogDialogView.versionName ?? `V${imageLogDialogView.versionNo}`}` : '镜像构建日志'}
      titleExtra={imageLogDialogView?.status ? <Badge tone={imageLogDialogView.status === 'FAILED' ? 'danger' : imageLogDialogView.status === 'BUILDING' ? 'warning' : 'success'}>{imageLogDialogView.status}</Badge> : null}
      showSubmit={false}
      cancelLabel="关闭"
      size="xl"
      className="h-[82vh]"
      bodyClassName="overflow-hidden p-0"
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 space-y-2 border-b border-border-subtle bg-slate-50/80 p-4 text-xs">
          <InfoRow label="镜像地址" value={imageLogDialogView?.imageUri || '-'} />
          <InfoRow label="镜像摘要" value={imageLogDialogView?.digest || '-'} />
        </div>
        <pre className="min-h-0 flex-1 overflow-auto bg-slate-950 px-4 py-3 font-mono text-[11px] leading-5 text-slate-100">
          {imageLogDialogView?.log || '暂无构建日志'}
        </pre>
      </div>
    </Modal>
    <ConfirmModal
      confirmLabel="删除"
      description={(
        <div className="space-y-2">
          <p>
            确认删除作业版本「{pendingDeleteVersion?.versionName ?? `V${pendingDeleteVersion?.versionNo ?? pendingDeleteVersion?.id ?? '-'}`}」？
          </p>
          {pendingDeleteVersion?.imageUri ? (
            <p className="font-semibold text-rose-600">该版本关联的镜像会同步从镜像仓库删除。</p>
          ) : null}
        </div>
      )}
      onClose={() => {
        if (!deleteVersion.isPending) setPendingDeleteVersion(null);
      }}
      onConfirm={() => void handleDeleteVersion()}
      open={Boolean(pendingDeleteVersion)}
      title="删除作业版本"
      tone="danger"
    />
    </>
  );
}

export function SavepointsPanel({
  clusterAddress,
  isRunning,
  job,
  onSelectRestorePoint,
  onTrigger,
}: {
  clusterAddress?: string;
  isRunning: boolean;
  job: FlinkJobResponse | null;
  onSelectRestorePoint: (path: string) => Promise<void> | void;
  onTrigger: () => void;
}) {
  const [activeSnapshotTab, setActiveSnapshotTab] = useState<'checkpoints' | 'savepoints'>('checkpoints');
  const [savingRestorePath, setSavingRestorePath] = useState<string | null>(null);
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
      enabled: hasToken && Boolean(job?.id && (job?.flinkJobId || job?.k8sDeploymentName)),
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
  const checkpointHistory = checkpoints.data?.history ?? [];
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
      <div className="flex items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <div className="text-xs font-bold text-muted-foreground">状态快照</div>
          <div className="mt-1 text-[11px] font-medium text-slate-400">查看 Checkpoint 运行记录，或管理 Savepoint 恢复点。</div>
        </div>
        <div className="flex shrink-0 rounded-lg border border-border bg-slate-50 p-0.5 text-[11px] font-bold">
          {[
            ['checkpoints', 'Checkpoint'],
            ['savepoints', 'Savepoint'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveSnapshotTab(key as 'checkpoints' | 'savepoints')}
              className={`rounded-md px-2.5 py-1 transition ${activeSnapshotTab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-700'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 space-y-1 text-xs font-medium text-muted-foreground">
        <InfoRow label="Flink Job ID" value={flinkJobIdNode} />
        {isK8sApplication ? <InfoRow label="K8s Application" value={job?.k8sDeploymentName || '-'} /> : null}
        <InfoRow label="当前状态" value={statusMeta?.label || '-'} />
        {activeSnapshotTab === 'savepoints' ? (
          <InfoRow
            label="已选恢复点"
            value={job?.savepointPath ? (
              <span className="inline-flex items-center gap-2">
                <span>{job.savepointPath}</span>
                <button
                  type="button"
                  className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                  onClick={async () => {
                    setSavingRestorePath('__clear__');
                    try {
                      await onSelectRestorePoint('');
                    } finally {
                      setSavingRestorePath(null);
                    }
                  }}
                  disabled={savingRestorePath === '__clear__'}
                >
                  清空
                </button>
              </span>
            ) : '-'}
          />
        ) : null}
      </div>
      {activeSnapshotTab === 'checkpoints' ? (
        <div className="mt-4 rounded-lg border border-border bg-zinc-50 p-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-muted-foreground">Checkpoint 记录</div>
              <div className="mt-0.5 text-[11px] font-medium text-slate-400">自动 checkpoint 的最近历史、状态、耗时和外部路径。</div>
            </div>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void checkpoints.refetch()} disabled={!(job?.flinkJobId || job?.k8sDeploymentName) || checkpoints.isFetching}>
              <RefreshCw className={`h-3.5 w-3.5 ${checkpoints.isFetching ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
              刷新
            </Button>
          </div>
          {!(job?.flinkJobId || job?.k8sDeploymentName) ? (
            <div className="rounded-md border border-dashed border-border bg-white px-3 py-3 text-center text-xs font-semibold text-muted-foreground">
              作业尚未提交到 Flink，暂无 Checkpoint 状态。
            </div>
          ) : checkpoints.isLoading ? (
            <div className="space-y-2">
              <div className="h-16 animate-pulse rounded-md bg-white" />
              <div className="h-48 animate-pulse rounded-md bg-white" />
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
              <div className="rounded-md bg-white px-3 py-2 text-xs text-muted-foreground">
                <InfoRow label="最近成功" value={`#${readText(latestCompleted, 'id')} · ${formatEpochMillis(latestCompleted?.trigger_timestamp)}`} />
                <InfoRow label="最近成功路径" value={readText(latestCompleted, 'external_path')} />
                <InfoRow label="最近失败" value={`#${readText(latestFailed, 'id')} · ${formatEpochMillis(latestFailed?.trigger_timestamp)}`} />
                <InfoRow label="最近恢复路径" value={readText(latestRestored, 'external_path')} />
              </div>
              {checkpointHistory.length ? (
                <div className="max-h-[calc(100vh-22rem)] overflow-auto rounded-lg border border-border bg-white">
                  <table className="min-w-full text-left text-[11px]">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">ID</th>
                        <th className="px-3 py-2">状态</th>
                        <th className="px-3 py-2">触发时间</th>
                        <th className="px-3 py-2">耗时</th>
                        <th className="px-3 py-2">大小</th>
                        <th className="px-3 py-2">外部路径 / 失败原因</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {checkpointHistory.map((item, index) => {
                        const status = String(item.status ?? '-');
                        const pathOrFailure = readText(item, 'external_path') !== '-'
                          ? readText(item, 'external_path')
                          : readText(item, 'failure_msg');
                        return (
                          <tr key={`${String(item.id ?? 'checkpoint')}-${index}`} className="align-top hover:bg-slate-50/70">
                            <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-slate-700">#{String(item.id ?? '-')}</td>
                            <td className="whitespace-nowrap px-3 py-2"><Badge tone={checkpointStatusTone(status)}>{status}</Badge></td>
                            <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-600">{formatEpochMillis(item.trigger_timestamp)}</td>
                            <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-600">{formatMillis(item.end_to_end_duration)}</td>
                            <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-600">{formatBytes(item.state_size)}</td>
                            <td className="max-w-[18rem] px-3 py-2 font-mono text-[10px] leading-4 text-slate-500">
                              <div className="max-h-16 overflow-auto break-all">{pathOrFailure}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border bg-white px-3 py-5 text-center text-xs font-semibold text-muted-foreground">
                  暂无 Checkpoint 历史记录。
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          <Button onClick={onTrigger} disabled={!job || !isRunning} variant="primary" className="mt-4 flex w-full items-center justify-center gap-1.5">
            <Camera className="h-3.5 w-3.5" />
            触发 Savepoint
          </Button>
          {!isRunning ? <div className="mt-3 text-center text-xs font-medium text-muted-foreground">只有运行中的作业可以触发 Savepoint。</div> : null}
          <div className="mt-5 border-t border-border-subtle pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-muted-foreground">Savepoint 记录</div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-400">点击记录中的恢复按钮，会保存为该作业下次启动使用的恢复点。</div>
              </div>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void savepoints.refetch()} disabled={!job?.id || savepoints.isFetching}>
                <RefreshCw className={`h-3.5 w-3.5 ${savepoints.isFetching ? 'animate-spin [animation-duration:1.8s]' : ''}`} />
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
                      <div className="mt-2 flex items-center justify-between gap-2">
                        {job?.savepointPath && restorePath === job.savepointPath ? (
                          <Badge tone="success">当前恢复点</Badge>
                        ) : <span />}
                        <Button
                          type="button"
                          size="sm"
                          variant={restorePath && restorePath === job?.savepointPath ? 'ghost' : 'primary'}
                          className="h-7 px-2 text-xs"
                          disabled={!restorePath || savingRestorePath === restorePath}
                          onClick={async () => {
                            if (!restorePath) return;
                            setSavingRestorePath(restorePath);
                            try {
                              await onSelectRestorePoint(restorePath);
                            } finally {
                              setSavingRestorePath(null);
                            }
                          }}
                        >
                          {savingRestorePath === restorePath ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                          {restorePath === job?.savepointPath ? '已选中' : '从此恢复'}
                        </Button>
                      </div>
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
        </>
      )}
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
            const executorName = formatActorName(row.creatorName, row.createdBy);
            return (
              <div key={row.id ?? `${row.flinkJobId}-${row.startTime}`} className="overflow-hidden rounded-lg border border-border bg-white text-xs shadow-sm">
                <div className="flex w-full items-start justify-between gap-3 bg-slate-50/80 px-4 py-3 text-left">
                  <span className="min-w-0 space-y-1">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-800">执行 #{row.id ?? '-'}</span>
                      <Badge tone={statusTone(row.status)}>{statusMeta?.label || row.status || '未知'}</Badge>
                    </span>
                    <span className="block text-muted-foreground">开始于 {formatDateTime(row.startTime)} · 执行人：{executorName}</span>
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 border-t border-border/70 px-4 py-3 text-muted-foreground sm:grid-cols-2">
                  <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2 sm:col-span-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Flink Job ID</div>
                    <div className="mt-1 break-all font-mono text-[11px] font-semibold leading-5 text-slate-700" title={row.flinkJobId || '-'}>
                      {row.flinkJobId || '-'}
                    </div>
                  </div>
                  {row.k8sDeploymentName ? (
                    <div className="min-w-0 rounded-md bg-zinc-50 px-3 py-2 sm:col-span-2">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">K8s Application</div>
                      <div className="mt-1 break-all font-mono text-[11px] font-semibold leading-5 text-slate-700" title={row.k8sDeploymentName}>
                        {row.k8sDeploymentName}
                      </div>
                    </div>
                  ) : null}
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
          暂无执行记录。调试运行草稿或运行正式版本后会在这里记录每一次执行。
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
  const isRuntimeManagedStandaloneRuntime = isSelectedStandaloneRuntime
    && selectedCluster?.jarBaseline === 'RUNTIME_MANAGED';
  const selectableDependencyJarResources = (isRuntimeManagedStandaloneRuntime
    ? []
    : [...dependencyJarResources])
    .sort((left, right) =>
      Number(selectedDependencyIds.has(String(right.id)))
      - Number(selectedDependencyIds.has(String(left.id))));
  const dependencyUsageHint = !selectedCluster
      ? '请先选择 Flink 运行时；RayFlow 会按该运行时的依赖处理方式决定附加 JAR 是随作业提交、打入镜像，还是完全由运行时自行提供。'
      : isSelectedK8sApplicationRuntime
      ? `K8s Application：运行时「${runtimeDisplayName}」会把选中的依赖按资源中心的“JAR 用途”写入当前作业镜像。S3 Plugin 由 Flink 基础镜像提供并在构建时启用，不属于附加 JAR。`
      : isRuntimeManagedStandaloneRuntime
      ? `运行时级：Standalone 运行时「${runtimeDisplayName}」自行处理作业依赖，RayFlow 不会随作业提交附加 JAR。`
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
    jobManagerMemory: draft.jobManagerMemory?.trim() || selectedCluster?.defaultJobManagerMemory || '1024Mi',
    jobManagerCpu: draft.jobManagerCpu || selectedCluster?.defaultJobManagerCpu || 1,
    taskManagerMemory: draft.taskManagerMemory?.trim() || selectedCluster?.defaultTaskManagerMemory || '1024Mi',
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
                content="这里填写 Flink Operator 组件 resource；留空则继承运行时默认值。"
              />
              <div className="mb-2 space-y-2 rounded-lg border border-sky-200 bg-sky-50/70 p-2 text-[11px] font-medium leading-5 text-sky-900">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md border border-sky-100 bg-white/70 px-2.5 py-2">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="font-bold">运行时默认</span>
                      <span className="truncate text-sky-600">{selectedCluster?.clusterName || '未选择'}</span>
                    </div>
                    <div className="text-sky-800">
                      JM {selectedCluster?.defaultJobManagerMemory || '1024Mi'} / {selectedCluster?.defaultJobManagerCpu || 1} CPU
                    </div>
                    <div className="text-sky-800">
                      TM {selectedCluster?.defaultTaskManagerMemory || '1024Mi'} / {selectedCluster?.defaultTaskManagerCpu || 1} CPU / Slots {selectedCluster?.defaultTaskSlots || 1}
                    </div>
                  </div>
                  <div className="rounded-md border border-sky-100 bg-white px-2.5 py-2">
                    <div className="mb-1 font-bold">当前作业生效</div>
                    <div className="text-sky-800">
                      JM {effectiveK8sResources.jobManagerMemory} / {effectiveK8sResources.jobManagerCpu} CPU
                    </div>
                    <div className="text-sky-800">
                      TM {effectiveK8sResources.taskManagerMemory} / {effectiveK8sResources.taskManagerCpu} CPU / Slots {effectiveK8sResources.taskSlots}
                    </div>
                  </div>
                </div>
                <div className="space-y-1 rounded-md bg-sky-100/60 px-2.5 py-2 text-sky-800">
                  <div>* 留空继承运行时默认值，填写后仅覆盖当前作业。</div>
                  <div>* 需要放大 CPU limit 时，在高级 Flink 配置中添加 limit-factor。</div>
                  <div>* 不要在 Pod Template 中覆盖主容器 resources。</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="JM 内存" value={draft.jobManagerMemory ?? ''} onChange={(event) => onChange({ ...draft, jobManagerMemory: event.target.value })} placeholder={`继承 ${selectedCluster?.defaultJobManagerMemory || '1024Mi'}`} />
                <Field label="JM CPU" type="number" step="0.1" value={draft.jobManagerCpu ? String(draft.jobManagerCpu) : ''} onChange={(event) => onChange({ ...draft, jobManagerCpu: Number(event.target.value) || undefined })} placeholder={`继承 ${selectedCluster?.defaultJobManagerCpu || 1}`} />
                <Field label="TM 内存" value={draft.taskManagerMemory ?? ''} onChange={(event) => onChange({ ...draft, taskManagerMemory: event.target.value })} placeholder={`继承 ${selectedCluster?.defaultTaskManagerMemory || '1024Mi'}`} />
                <Field label="TM CPU" type="number" step="0.1" value={draft.taskManagerCpu ? String(draft.taskManagerCpu) : ''} onChange={(event) => onChange({ ...draft, taskManagerCpu: Number(event.target.value) || undefined })} placeholder={`继承 ${selectedCluster?.defaultTaskManagerCpu || 1}`} />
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
              content="管理 Checkpoint、状态后端、RocksDB、网络、重启策略等运行行为。K8s 作业的基础资源请在运行资源中配置。"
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
                  配置会保存为作业级 flinkConfiguration。K8s CPU、总内存、并行度和 Slots 由“运行资源”统一管理。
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
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-border bg-white p-2">
              {!selectedCluster ? (
                <div className="px-2 py-2 text-xs font-medium text-muted-foreground">请先选择 Flink 运行时</div>
              ) : isRuntimeManagedStandaloneRuntime ? (
                <div className="px-2 py-2 text-xs font-medium text-muted-foreground">运行时级：Standalone 自行处理作业依赖，RayFlow 不提交附加 JAR</div>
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
                        {flinkJarUsageLabel(resource.loadTarget)}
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
