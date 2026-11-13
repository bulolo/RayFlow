'use client';

import { Select } from '@/components/ui/select';

import { FileSearch, GitCompare, Loader2, Play, RefreshCw, Rocket, RotateCcw, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from '@/lib/toast';
import {
  type JobRequest,
  type JobResponse,
  type JobVersionResponse,
  type FlinkSavepointRecordResponse,
  getJobVersion,
  listFlinkSavepoints,
  startJobVersion,
  useDeleteJobVersion,
  useGetJobVersionImageBuild,
  useGetSystemDefaults,
  useListJobVersions,
  useRetryJobVersionImageBuild,
} from '@/shared/api';
import { Button, ConfirmModal, Modal, SelectField, Tooltip } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';
import { ActionStatusDot, Badge, InfoRow } from '@/features/development/components/job-editor-shared';
import { ACTION_TOOLTIP_CLASS_NAME, type PublishAttentionTone } from '@/features/development/lib/publish-status';
import { formFromJob } from '@/features/development/lib/job-forms';
import { formatActorName, formatDateTime, imagePublishStatusMeta } from './shared';
import { CodeMergeDiffView } from '@/features/development/components/code-merge-diff-view';

type CompareKey = 'draft' | `version:${number}`;
type CompareTab = 'main' | 'config' | 'meta' | 'json';

function compareKeyFor(version: JobVersionResponse): CompareKey | null {
  return version.id ? `version:${version.id}` : null;
}

function versionLabel(version: JobVersionResponse) {
  const name = version.versionName ?? `V${version.versionNo ?? version.id ?? '-'}`;
  const remark = version.remark ? ` · ${version.remark}` : '';
  return `${name}${remark}`;
}

function normalizeForJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeForJson);
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = normalizeForJson((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }
  return value;
}

function stableStringify(value: unknown) {
  return JSON.stringify(normalizeForJson(value), null, 2) ?? '';
}

function pickFields(draft: JobRequest, fields: Array<keyof JobRequest>) {
  return fields.reduce<Record<string, unknown>>((acc, key) => {
    acc[key] = draft[key];
    return acc;
  }, {});
}

function formatMainComparable(draft: JobRequest) {
  if (!draft.jobType || draft.jobType === 'SQL' || draft.jobType === 'STARROCKS_SQL') {
    return draft.content ?? '';
  }
  if (draft.jobType === 'FLINK_UDF') {
    return stableStringify(pickFields(draft, ['udfFunctionName', 'mainClass', 'content']));
  }
  return stableStringify(pickFields(draft, ['jarUri', 'mainClass', 'args', 'content']));
}

function formatComparable(draft: JobRequest, tab: CompareTab) {
  if (tab === 'main') return formatMainComparable(draft);
  if (tab === 'config') {
    return stableStringify(pickFields(draft, [
      'jobType',
      'runtimeMode',
      'submitType',
      'executionMode',
      'clusterId',
      'starrocksConnectionId',
      'starrocksStatementType',
      'starrocksResultAssertions',
      'starrocksAssertionLogic',
      'parallelism',
      'flinkConfig',
      'dependencyRefs',
      'jobManagerMemory',
      'jobManagerCpu',
      'taskManagerMemory',
      'taskManagerCpu',
      'taskSlots',
      'savepointPath',
      'applicationImage',
    ]));
  }
  if (tab === 'meta') {
    return stableStringify(pickFields(draft, [
      'jobName',
      'jobGroup',
      'description',
      'jobTags',
      'docUrl',
      'alertChannelId',
      'alertRule',
      'alertRecipients',
    ]));
  }
  return stableStringify(draft);
}

export function VersionsPanel({
  draft,
  hasUnsavedChanges,
  job,
  onPublish,
  onRestoreDraft,
  onVersionsChanged,
  publishPending,
  publishStatusDot,
  publishTooltip,
}: {
  draft: JobRequest;
  hasUnsavedChanges: boolean;
  job: JobResponse | null;
  onPublish: (remark?: string) => void | Promise<void>;
  onRestoreDraft: (draft: JobRequest) => void;
  onVersionsChanged?: () => void | Promise<void>;
  publishPending: boolean;
  publishStatusDot?: PublishAttentionTone;
  publishTooltip: string;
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
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLeftKey, setCompareLeftKey] = useState<CompareKey>('draft');
  const [compareRightKey, setCompareRightKey] = useState<CompareKey>('draft');
  const [compareTab, setCompareTab] = useState<CompareTab>('main');
  const [compareChangesOnly, setCompareChangesOnly] = useState(false);
  const [versionSnapshots, setVersionSnapshots] = useState<Record<string, JobRequest>>({});
  const [loadingVersionIds, setLoadingVersionIds] = useState<Record<string, boolean>>({});
  const [pendingRestoreKey, setPendingRestoreKey] = useState<CompareKey | null>(null);
  const [pendingDeleteVersion, setPendingDeleteVersion] = useState<JobVersionResponse | null>(null);
  const [pendingStartVersion, setPendingStartVersion] = useState<JobVersionResponse | null>(null);
  const [startSavepoints, setStartSavepoints] = useState<FlinkSavepointRecordResponse[]>([]);
  const [startSavepointPath, setStartSavepointPath] = useState('');
  const [startSavepointsLoading, setStartSavepointsLoading] = useState(false);
  const [startVersionSubmitting, setStartVersionSubmitting] = useState(false);
  const systemDefaults = useGetSystemDefaults({
    query: {
      refetchOnWindowFocus: false,
    },
  });
  const versions = useListJobVersions(job?.id ?? 0, {
    query: {
      enabled: Boolean(job?.id),
      refetchInterval: (query) => {
        const data = query.state.data;
        return Array.isArray(data) && data.some((row) => row.imagePublishStatus === 'BUILDING') ? 2000 : false;
      },
      refetchOnMount: 'always',
    },
  });
  const retryImageBuild = useRetryJobVersionImageBuild();
  const deleteVersion = useDeleteJobVersion();
  const rows = useMemo(() => versions.data ?? [], [versions.data]);
  const imageBuild = useGetJobVersionImageBuild(
    job?.id ?? 0,
    imageLogDialog?.versionId ?? 0,
    {
      query: {
        enabled: Boolean(job?.id && imageLogDialog?.versionId),
        refetchInterval: (query) => query.state.data?.imagePublishStatus === 'BUILDING' ? 2000 : false,
      },
    },
  );
  const imageLogDialogView = imageBuild.data
    ? {
      ...imageLogDialog,
      digest: imageBuild.data.imageDigest,
      imageUri: imageBuild.data.imageUri,
      log: imageBuild.data.imagePublishLog || imageLogDialog?.log || '',
      status: imageBuild.data.imagePublishStatus,
      versionName: imageBuild.data.versionName,
      versionNo: imageBuild.data.versionNo,
    }
    : imageLogDialog;
  const versionRetention = systemDefaults.data?.jobVersionRetention ?? 5;
  const publishesImage = isK8sApplicationJob(draft);
  const compareOptions = useMemo(() => {
    const versionOptions = rows
      .map((version) => {
        const key = compareKeyFor(version);
        return key ? { key, label: versionLabel(version) } : null;
      })
      .filter((item): item is { key: CompareKey; label: string } => Boolean(item));
    return [{ key: 'draft' as CompareKey, label: '当前草稿' }, ...versionOptions];
  }, [rows]);
  const compareLeft = resolveCompareSnapshot(compareLeftKey);
  const compareRight = resolveCompareSnapshot(compareRightKey);
  const compareLoading = isCompareKeyLoading(compareLeftKey) || isCompareKeyLoading(compareRightKey);
  const compareLeftText = compareLeft ? formatComparable(compareLeft, compareTab) : '';
  const compareRightText = compareRight ? formatComparable(compareRight, compareTab) : '';
  const compareLanguageKind = (
    compareTab === 'main'
      && [compareLeft?.jobType, compareRight?.jobType, draft.jobType].some((jobType) => (jobType ?? 'SQL') === 'SQL' || jobType === 'STARROCKS_SQL')
      ? 'sql'
      : 'json'
  );

  async function handlePublish() {
    await onPublish(remark);
    setRemark('');
  }

  function versionIdFromKey(key: CompareKey) {
    if (!key.startsWith('version:')) return null;
    return Number(key.slice('version:'.length)) || null;
  }

  function versionSnapshotCacheKey(versionId: number) {
    return job?.id ? `${job.id}:${versionId}` : null;
  }

  function resolveCompareSnapshot(key: CompareKey) {
    const versionId = versionIdFromKey(key);
    const cacheKey = versionId ? versionSnapshotCacheKey(versionId) : null;
    return cacheKey ? versionSnapshots[cacheKey] : draft;
  }

  function isCompareKeyLoading(key: CompareKey) {
    const versionId = versionIdFromKey(key);
    const cacheKey = versionId ? versionSnapshotCacheKey(versionId) : null;
    return cacheKey ? Boolean(loadingVersionIds[cacheKey]) : false;
  }

  async function ensureVersionSnapshot(key: CompareKey) {
    if (!job?.id) return;
    const versionId = versionIdFromKey(key);
    const cacheKey = versionId ? versionSnapshotCacheKey(versionId) : null;
    if (!versionId || !cacheKey || versionSnapshots[cacheKey] || loadingVersionIds[cacheKey]) return;
    setLoadingVersionIds((current) => ({ ...current, [cacheKey]: true }));
    try {
      const detail = await getJobVersion(job.id, versionId);
      setVersionSnapshots((current) => ({
        ...current,
        [cacheKey]: formFromJob(detail.snapshot ?? null, draft.clusterId),
      }));
    } catch (error) {
      toast.error(getErrorMessage(error, '读取版本快照失败'));
    } finally {
      setLoadingVersionIds((current) => ({ ...current, [cacheKey]: false }));
    }
  }

  function openCompareDialog(seed?: JobVersionResponse) {
    const latestKey = rows[0] ? compareKeyFor(rows[0]) : null;
    const left = (seed ? compareKeyFor(seed) : null) ?? latestKey ?? 'draft';
    setCompareLeftKey(left);
    setCompareRightKey('draft');
    setCompareTab('main');
    setCompareOpen(true);
    void ensureVersionSnapshot(left);
  }

  function handleCompareKeyChange(side: 'left' | 'right', key: CompareKey) {
    if (side === 'left') setCompareLeftKey(key);
    else setCompareRightKey(key);
    void ensureVersionSnapshot(key);
  }

  function labelForCompareKey(key: CompareKey) {
    return compareOptions.find((option) => option.key === key)?.label ?? key;
  }

  function restoreCompareSnapshot(key: CompareKey) {
    const snapshot = resolveCompareSnapshot(key);
    if (key === 'draft') return;
    if (!snapshot) {
      toast.info('版本快照仍在读取中，请稍后再恢复');
      return;
    }
    onRestoreDraft(snapshot);
    setPendingRestoreKey(null);
    setCompareOpen(false);
    toast.success(`已将 ${labelForCompareKey(key)} 恢复到编辑器草稿`);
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

  function versionRunDisabledReason(version: JobVersionResponse) {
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

  async function handleStartVersion(version: JobVersionResponse) {
    if (!job?.id || !version.id) return;
    const disabledReason = versionRunDisabledReason(version);
    if (disabledReason) {
      toast.info(disabledReason);
      return;
    }
    setPendingStartVersion(version);
    setStartSavepointPath('');
    setStartSavepoints([]);
    const supportsSavepoints = job.jobType === 'SQL' || job.jobType === 'JAR';
    setStartSavepointsLoading(supportsSavepoints);
    if (!supportsSavepoints) return;
    try {
      const rows = await listFlinkSavepoints(job.id);
      setStartSavepoints(rows.filter((row) => row.status?.toUpperCase() === 'COMPLETED' && Boolean(row.location)));
    } catch (error) {
      toast.error(getErrorMessage(error, '加载 Savepoint 列表失败'));
    } finally {
      setStartSavepointsLoading(false);
    }
  }

  async function submitStartVersion(version: JobVersionResponse, savepointPath: string) {
    if (!job?.id || !version.id) return;
    setStartVersionSubmitting(true);
    try {
      await startJobVersion(
        job.id,
        version.id,
        savepointPath?.trim() ? { savepointPath: savepointPath.trim() } : undefined,
      );
      toast.success(`已运行 ${version.versionName ?? `V${version.versionNo ?? version.id}`}`);
      setPendingStartVersion(null);
      await versions.refetch();
      await onVersionsChanged?.();
    } catch (error) {
      toast.error(getErrorMessage(error, '运行历史版本失败'));
    } finally {
      setStartVersionSubmitting(false);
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

  function openDeleteVersionConfirm(version: JobVersionResponse) {
    if (version.imagePublishStatus === 'BUILDING') {
      toast.info('镜像构建中，不能删除版本，请等待构建结束后再删除');
      return;
    }
    setPendingDeleteVersion(version);
  }

  return (
    <>
    <Modal
      open={Boolean(pendingStartVersion)}
      onOpenChange={(open) => { if (!open) setPendingStartVersion(null); }}
      title={`启动历史版本 · ${pendingStartVersion?.versionName ?? ''}`}
      submitLabel={job?.jobType === 'STARROCKS_SQL' ? '确认运行历史版本' : '启动作业'}
      onSubmit={() => pendingStartVersion ? submitStartVersion(pendingStartVersion, startSavepointPath) : undefined}
      disabled={startSavepointsLoading || startVersionSubmitting}
      size="narrow"
    >
      <div className="space-y-3">
        {job?.jobType === 'SQL' || job?.jobType === 'JAR' ? (
          <>
            <SelectField
              label="从 Savepoint 恢复"
              value={startSavepointPath}
              onValueChange={setStartSavepointPath}
              options={[
                { label: '不使用 Savepoint（空状态启动）', value: '' },
                ...startSavepoints.map((row) => ({ label: `${formatDateTime(row.createdAt)} · ${row.location}`, value: row.location ?? '' })),
              ]}
            />
            {startSavepointsLoading ? <p className="text-xs font-medium text-muted-foreground">正在加载 Savepoint……</p> : null}
            {!startSavepointsLoading && !startSavepoints.length ? <p className="text-xs font-medium text-muted-foreground">当前没有可用的已完成 Savepoint，默认从空状态启动。</p> : null}
            {!startSavepointPath ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">历史版本将从空状态启动。</p> : null}
          </>
        ) : (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium leading-5 text-muted-foreground">
            {job?.jobType === 'STARROCKS_SQL'
              ? '将使用该历史版本中的 SQL 和连接直接执行。若该版本为数据变更方式，会真实修改 StarRocks 数据。'
              : 'Shell 历史版本将运行该版本的脚本。'}
          </p>
        )}
      </div>
    </Modal>
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="flex items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <div className="text-xs font-bold text-muted-foreground">历史版本</div>
          <div className="mt-1 text-[11px] font-medium text-slate-400">发布快照、运行信息与版本日志集中在这里。</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={() => openCompareDialog()}
            disabled={!job?.id}
          >
            <GitCompare className="h-3.5 w-3.5" />
            版本对比
          </Button>
          <Tooltip content={publishTooltip} tooltipClassName={ACTION_TOOLTIP_CLASS_NAME}>
            <Button
              type="button"
              size="sm"
              className="relative h-7 px-2 text-xs"
              onClick={() => void handlePublish()}
              disabled={!job?.id || publishPending}
            >
              <ActionStatusDot tone={publishStatusDot} />
              {publishPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
              {publishPending ? (publishesImage ? '构建镜像中' : '发布中') : publishesImage ? '发布并构建镜像' : '发布'}
            </Button>
          </Tooltip>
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
          {hasUnsavedChanges
            ? publishesImage
              ? '发布时会先保存编辑器修改、记录作业定义快照，再构建 Flink 作业镜像并推送到镜像仓库。'
              : '发布时会先保存编辑器修改，再记录作业定义快照。'
            : publishesImage
              ? '发布会记录当前已保存的作业定义快照，并构建 Flink 作业镜像推送到镜像仓库。'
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
            <div className="mt-1 text-[11px] font-medium text-slate-400">查看最近发布快照与运行信息。</div>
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
                  <Tooltip asChild content={`发布人：${publisherName} · ${formatDateTime(version.createdAt)}`}><span className="min-w-0 truncate text-[11px] font-semibold text-muted-foreground">
                    发布人：{publisherName} · {formatDateTime(version.createdAt)}
                  </span></Tooltip>
                </div>
                <Tooltip asChild content={version.remark || '无发布备注'}><div className="mt-1.5 line-clamp-2 break-words font-medium leading-5 text-slate-600">
                  {version.remark || '无发布备注'}
                </div></Tooltip>
                {imageStatusMeta ? (
                  <div className={`mt-2 rounded-lg border px-2.5 py-1.5 ${imageStatusMeta.boxClassName}`}>
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] font-bold">
                      {version.imagePublishStatus === 'BUILDING' ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : null}
                      <Badge tone={imageStatusMeta.tone}>{version.imagePublishStatus}</Badge>
                      <span>{imageStatusMeta.label}</span>
                      <span className={`font-semibold ${imageStatusMeta.textClassName}`}>{imageStatusMeta.description}</span>
                    </div>
                    {version.imageUri || version.imageDigest ? (
                      <Tooltip asChild content={version.imageDigest || version.imageUri || ''}><div className={`mt-1 truncate font-mono text-[11px] ${imageStatusMeta.textClassName}`}>
                        {version.imageDigest || version.imageUri}
                      </div></Tooltip>
                    ) : null}
                  </div>
                ) : null}
                <div className="mt-2 flex flex-wrap justify-end gap-1 border-t border-border-subtle pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => openCompareDialog(version)}
                    disabled={versions.isFetching}
                    title="打开版本对比"
                  >
                    <GitCompare className="h-3.5 w-3.5" />
                    对比
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => {
                      const key = compareKeyFor(version);
                      if (!key) return;
                      setPendingRestoreKey(key);
                      void ensureVersionSnapshot(key);
                    }}
                    disabled={versions.isFetching}
                    title="恢复到编辑器草稿"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    恢复
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={version.currentRunning ? 'secondary' : 'ghost'}
                    className="h-7 px-2 text-[11px]"
                    onClick={() => void handleStartVersion(version)}
                    disabled={startVersionSubmitting || Boolean(runDisabledReason)}
                    title={runDisabledReason ?? '运行此历史版本'}
                  >
                    {startVersionSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                    {version.currentRunning ? '运行中' : '运行'}
                  </Button>
                  {version.imageBuildTaskId || version.imagePublishStatus || version.imageUri ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px]"
                      title={version.imagePublishStatus === 'BUILDING' ? '查看实时日志' : '查看构建日志'}
                      onClick={() => setImageLogDialog({
                        digest: version.imageDigest,
                        imageUri: version.imageUri,
                        log: '',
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
        <InfoRow label="更新人" value={formatActorName(job?.updaterName, job?.updatedBy)} />
      </div>
    </div>
    <Modal
      open={compareOpen}
      onOpenChange={setCompareOpen}
      title="版本对比"
      description="左右两侧可以任选当前草稿或历史版本；恢复只会覆盖编辑器草稿，不会自动保存或发布。"
      showSubmit={false}
      cancelLabel="关闭"
      size="fullscreen"
      className="h-[88vh]"
      bodyClassName="overflow-hidden p-0"
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-border-subtle bg-slate-50/80 p-4">
          <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
            <label className="grid gap-1 text-xs font-bold text-muted-foreground">
              左侧版本
              <Select
                aria-label="左侧版本"
                value={compareLeftKey}
                onValueChange={(value) => handleCompareKeyChange('left', value as CompareKey)}
                options={compareOptions.map((option) => ({ value: option.key, label: option.label }))}
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-muted-foreground">
              右侧版本
              <Select
                aria-label="右侧版本"
                value={compareRightKey}
                onValueChange={(value) => handleCompareKeyChange('right', value as CompareKey)}
                options={compareOptions.map((option) => ({ value: option.key, label: option.label }))}
              />
            </label>
            <div className="flex items-end gap-2">
              <Button
                type="button"
                size="sm"
                className="h-9 px-3 text-xs"
                disabled={compareLeftKey === 'draft' || !compareLeft}
                onClick={() => setPendingRestoreKey(compareLeftKey)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复左侧
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-9 px-3 text-xs"
                disabled={compareRightKey === 'draft' || !compareRight}
                onClick={() => setPendingRestoreKey(compareRightKey)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复右侧
              </Button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {([
              ['main', 'SQL / 主内容'],
              ['config', '运行配置'],
              ['meta', '元信息'],
              ['json', '完整 JSON'],
            ] as Array<[CompareTab, string]>).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={compareTab === key ? 'secondary' : 'ghost'}
                className="h-7 px-2 text-xs"
                onClick={() => setCompareTab(key)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        <div className="grid min-h-0 flex-1 grid-rows-[auto_1fr] overflow-hidden">
          <div className="grid grid-cols-2 border-b border-border-subtle bg-white text-xs font-bold text-slate-600">
            <div className="border-r border-border-subtle px-4 py-2">{labelForCompareKey(compareLeftKey)}</div>
            <div className="flex items-center justify-between gap-3 px-4 py-2">
              <span className="min-w-0 truncate">{labelForCompareKey(compareRightKey)}</span>
              <label className="flex shrink-0 cursor-pointer select-none items-center gap-2 text-[11px] font-semibold text-muted-foreground">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-slate-300 text-primary focus:ring-primary/20"
                  checked={compareChangesOnly}
                  onChange={(event) => setCompareChangesOnly(event.target.checked)}
                />
                只展示变更
              </label>
            </div>
          </div>
          {compareLoading ? (
            <div className="grid place-items-center text-sm font-semibold text-muted-foreground">
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              正在读取版本快照
            </div>
          ) : (
            <CodeMergeDiffView
              changesOnly={compareChangesOnly}
              languageKind={compareLanguageKind}
              left={compareLeftText}
              right={compareRightText}
            />
          )}
        </div>
      </div>
    </Modal>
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
      confirmLabel="恢复"
      description={`确认将「${pendingRestoreKey ? labelForCompareKey(pendingRestoreKey) : '-'}」恢复到当前编辑器草稿？当前未保存修改会被覆盖，但不会自动保存或发布。`}
      onClose={() => setPendingRestoreKey(null)}
      onConfirm={() => {
        if (pendingRestoreKey) restoreCompareSnapshot(pendingRestoreKey);
      }}
      open={Boolean(pendingRestoreKey)}
      title="恢复到编辑器"
    />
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
