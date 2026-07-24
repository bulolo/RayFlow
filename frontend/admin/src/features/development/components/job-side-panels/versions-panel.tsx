'use client';

import { Tooltip } from '@/components/ui';
import { FileSearch, Loader2, Play, RefreshCw, Rocket, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  type FlinkJobRequest,
  type FlinkJobResponse,
  type FlinkJobVersionResponse,
  useDeleteFlinkJobVersion,
  useGetSystemDefaults,
  useListFlinkJobVersions,
  useRetryFlinkJobVersionImageBuild,
  useStartFlinkJobVersion,
} from '@/shared/api';
import { Button, ConfirmModal, Modal } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';
import { Badge, InfoRow } from '@/features/development/components/job-editor-shared';
import { formatActorName, formatDateTime, imagePublishStatusMeta } from './shared';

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
