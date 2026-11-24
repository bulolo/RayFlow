'use client';

import { ArrowRight, BookOpen, BugPlay, ExternalLink, FileCode2, GitBranch, PackagePlus, Play, Rocket, Save, Square } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { type JobRequest, useListFlinkJarResources } from '@/shared/api';
import { Button, SelectField, Tooltip } from '@/components/ui';
import { EditorMonitoringToolButton, EditorToolButton, getJobStatusMeta } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';
import { jobArgsPlaceholder } from '@/features/development/lib/job-command-preview';
import { editorShortcutTooltip } from '@/features/development/lib/editor-shortcuts';
import { useDevelopmentEditorShortcuts } from '@/features/development/hooks/use-development-editor-shortcuts';
import { isFlinkJobMainJarUsage } from '@/shared/domain/flink-jar-usage';
import { isFlinkJarCompatible } from '@/shared/domain/flink-jar-compatibility';
import { isActiveJobStatus } from '@/shared/domain/job-labels';
import { ACTION_TOOLTIP_CLASS_NAME, type PublishAttentionTone } from '@/features/development/lib/publish-status';

interface JarConfigPanelProps {
  cancelDisabled: boolean;
  clusterName?: string;
  flinkVersion?: string;
  draft: JobRequest;
  docUrl?: string;
  flinkJobId?: string;
  flinkUiUrl?: string;
  monitoringDisabled: boolean;
  monitoringTooltip: string;
  onOpenMonitoring: () => void;
  onCancel: () => void;
  onChange: (value: JobRequest) => void;
  onOpenLineage?: () => void;
  onPublish: () => void;
  onRun: () => void;
  onRunVersion?: () => void;
  onSave: () => void;
  publishDisabled: boolean;
  publishStatusDot?: PublishAttentionTone;
  publishTooltip?: string;
  runDisabled: boolean;
  runTooltip?: string;
  runVersionDisabled?: boolean;
  runVersionTooltip?: string;
  saveDisabled: boolean;
  showRunDebug?: boolean;
  status?: string;
}

export function JarConfigPanel({
  cancelDisabled,
  clusterName,
  flinkVersion,
  draft,
  docUrl,
  flinkJobId,
  flinkUiUrl,
  monitoringDisabled,
  monitoringTooltip,
  onOpenMonitoring,
  onCancel,
  onChange,
  onOpenLineage,
  onPublish,
  onRun,
  onRunVersion,
  onSave,
  publishDisabled,
  publishStatusDot,
  publishTooltip = editorShortcutTooltip('发布最新版本', 'publish'),
  runDisabled,
  runTooltip = '调试运行草稿',
  runVersionDisabled = false,
  runVersionTooltip = '运行正式版本',
  saveDisabled,
  showRunDebug = true,
  status,
}: JarConfigPanelProps) {
  const router = useRouter();
  const statusMeta = getJobStatusMeta(status);
  const hasToken = useAuthStore((state) => state.authenticated);
  const jarResources = useListFlinkJarResources(undefined, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const activeJarResources = useMemo(
    () => (jarResources.data?.list ?? []).filter((resource) => resource.status === 'ACTIVE' && resource.id),
    [jarResources.data?.list],
  );
  const mainJarResources = useMemo(
    () => activeJarResources.filter((resource) => isFlinkJobMainJarUsage(resource.loadTarget)
      && (isFlinkJarCompatible(resource.compatibleFlinkVersion, flinkVersion) || resource.storageUri === draft.jarUri)),
    [activeJarResources, draft.jarUri, flinkVersion],
  );
  const jarResourceOptions = useMemo(
    () => [
      { label: '手动填写 JAR URI', value: '' },
      ...mainJarResources.map((resource) => ({
        label: `${resource.resourceName ?? '-'}:${resource.resourceVersion ?? '1.0.0'}${isFlinkJarCompatible(resource.compatibleFlinkVersion, flinkVersion) ? '' : ` · 当前作业引用不兼容（${resource.compatibleFlinkVersion}）`}`,
        value: resource.storageUri ?? '',
      })).filter((option) => option.value),
    ],
    [flinkVersion, mainJarResources],
  );
  const selectedJarResourceUri = useMemo(
    () => jarResourceOptions.some((option) => option.value && option.value === draft.jarUri) ? draft.jarUri ?? '' : '',
    [draft.jarUri, jarResourceOptions],
  );

  useDevelopmentEditorShortcuts({
    save: { run: onSave, disabled: saveDisabled },
    publish: { run: onPublish, disabled: publishDisabled },
    run: { run: onRun, disabled: runDisabled || isActiveJobStatus(status) },
    stop: { run: onCancel, disabled: cancelDisabled || !isActiveJobStatus(status) },
  });

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex min-h-[48px] shrink-0 items-center justify-between border-b border-slate-100 bg-zinc-50/50 px-4 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-primary/10 bg-primary/5">
            <FileCode2 className="h-3.5 w-3.5 text-primary" />
          </div>
          <span className="shrink-0 rounded-md border border-amber-200/50 bg-gradient-to-r from-amber-50 to-orange-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-600">
            JAR
          </span>
          <Tooltip content={draft.jobName || '未命名作业'}>
            <span className="max-w-[150px] truncate text-sm font-bold tracking-tight text-foreground">{draft.jobName || '未命名作业'}</span>
          </Tooltip>
          {clusterName ? (
            <span className="hidden shrink-0 rounded border border-border bg-zinc-50 px-2 py-0.5 text-[9px] font-bold text-muted-foreground md:inline-block">
              Flink 运行时: {clusterName}
            </span>
          ) : null}
          {statusMeta ? (
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-bold ${statusMeta.badgeClass}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${isActiveJobStatus(status) ? 'animate-pulse' : ''} ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex min-h-[38px] shrink-0 items-center gap-1.5 border-b border-border bg-slate-50/50 px-3 py-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <EditorToolButton
            onClick={onSave}
            disabled={saveDisabled}
            className="flex h-7 w-7 items-center justify-center p-0 text-slate-500 transition-all hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
            tooltip={editorShortcutTooltip('保存', 'save')}
          >
            <Save className="h-4 w-4" />
          </EditorToolButton>
          {onOpenLineage ? <EditorToolButton
            onClick={onOpenLineage}
            className="flex h-7 w-7 items-center justify-center p-0 text-violet-600 transition-all hover:bg-violet-50 hover:text-violet-700"
            tooltip="打开当前作业的血缘窗口"
          ><GitBranch className="h-4 w-4" /></EditorToolButton> : null}
        </div>
        <div className="flex items-center gap-1.5">
          <EditorToolButton
            onClick={onPublish}
            disabled={publishDisabled}
            className="flex h-7 w-7 items-center justify-center p-0 text-violet-600 transition-all hover:bg-violet-50 hover:text-violet-700 disabled:opacity-30"
            statusDot={publishStatusDot}
            tooltip={publishTooltip}
            tooltipClassName={ACTION_TOOLTIP_CLASS_NAME}
          >
            <Rocket className="h-4 w-4" />
          </EditorToolButton>
          {onRunVersion ? (
            <EditorToolButton
              onClick={onRunVersion}
              disabled={runVersionDisabled}
              className="flex h-7 w-7 items-center justify-center p-0 text-green-600 transition-all hover:bg-green-50 hover:text-green-700 disabled:opacity-30"
              tooltip={runVersionTooltip}
            >
              <Play className="h-4 w-4" />
            </EditorToolButton>
          ) : null}
          {isActiveJobStatus(status) ? (
            <EditorToolButton
              onClick={onCancel}
              disabled={cancelDisabled}
              className="flex h-7 w-7 items-center justify-center p-0 text-rose-500 transition-all hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
              tooltip={editorShortcutTooltip('停止运行', 'stop')}
            >
              <Square className="h-4 w-4 fill-current" />
            </EditorToolButton>
          ) : showRunDebug ? (
            <EditorToolButton
              onClick={onRun}
              disabled={runDisabled}
              className="flex h-7 w-7 items-center justify-center p-0 text-emerald-500 transition-all hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-30"
              tooltip={editorShortcutTooltip(runTooltip, 'run')}
            >
              <BugPlay className="h-4 w-4" />
            </EditorToolButton>
          ) : null}
          {flinkUiUrl ? (
            <EditorToolButton
              onClick={() => window.open(flinkUiUrl, '_blank', 'noopener,noreferrer')}
              className="flex h-7 w-7 items-center justify-center p-0 text-primary transition-all hover:bg-primary/10 hover:text-primary disabled:opacity-30"
              tooltip={flinkJobId ? `打开 Flink UI · ${flinkJobId}` : '打开 Flink UI'}
            >
              <ExternalLink className="h-4 w-4" />
            </EditorToolButton>
          ) : null}
        </div>
        <div className="ml-auto flex shrink-0 items-center">
          <EditorMonitoringToolButton disabled={monitoringDisabled} onClick={onOpenMonitoring} tooltip={monitoringTooltip} />
          {docUrl ? (
            <Tooltip content="查看作业文档">
              <button
                type="button"
                onClick={() => window.open(docUrl, '_blank', 'noopener,noreferrer')}
                aria-label="查看作业文档"
                className="flex h-7 w-7 items-center justify-center rounded text-primary transition hover:bg-primary/10"
              >
                <BookOpen className="h-4 w-4" />
              </button>
            </Tooltip>
          ) : (
            <Tooltip content="暂无作业文档链接，可在右侧配置关联">
              <span className="flex h-7 w-7 cursor-not-allowed items-center justify-center rounded text-slate-400">
                <BookOpen className="h-4 w-4" />
              </span>
            </Tooltip>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto bg-slate-50/40 p-6">
        <div className="mx-auto max-w-4xl space-y-5">
          <section className="rounded-2xl border border-border-subtle bg-white p-5 shadow-sm">
            <div className="mb-4">
              <div className="text-sm font-bold text-slate-900">JAR 作业定义</div>
              <div className="mt-1 text-xs leading-5 text-muted-foreground">选择主程序 JAR，配置入口类和 Program Arguments。运行时、Flink 配置和依赖 JAR 在右侧配置面板维护。</div>
            </div>
            <div className="grid gap-4">
              <SelectField
                label="JAR 资源"
                value={selectedJarResourceUri}
                onValueChange={(value) => onChange({ ...draft, jarUri: value })}
                options={jarResourceOptions}
              />
              {!jarResources.isLoading && mainJarResources.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-white text-amber-600">
                        <PackagePlus className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-amber-900">资源中心暂无可作为主包的 JAR 资源</div>
                        <div className="mt-1 text-xs leading-5 text-amber-800/80">请添加“部署类型”为“作业部署”的 JAR 资源；也可以临时手动填写 S3 JAR URI。</div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-8 shrink-0 gap-1.5 border-amber-200 bg-white text-amber-800 hover:bg-amber-100"
                      onClick={() => router.push('/resource-center?tab=flink-jars')}
                    >
                      去添加
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ) : null}
              {draft.jarUri && mainJarResources.some((resource) => resource.storageUri === draft.jarUri && !isFlinkJarCompatible(resource.compatibleFlinkVersion, flinkVersion)) ? (
                <p className="text-xs text-amber-700">当前主 JAR 标记为 Flink {mainJarResources.find((resource) => resource.storageUri === draft.jarUri)?.compatibleFlinkVersion}，与所选 Flink {flinkVersion ?? '版本'} 不兼容。</p>
              ) : null}
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-muted-foreground">JAR URI</span>
                <input
                  value={draft.jarUri ?? ''}
                  onChange={(event) => onChange({ ...draft, jarUri: event.target.value })}
                  placeholder="s3://rayflow-artifacts/flink-jars/test/app-1.0.0.jar"
                  className="h-9 w-full rounded-lg border border-border bg-white px-3 font-mono text-xs outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:opacity-50"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-muted-foreground">入口类 (Main Class)</span>
                <input
                  value={draft.mainClass ?? ''}
                  onChange={(event) => onChange({ ...draft, mainClass: event.target.value })}
                  placeholder="e.g. org.apache.paimon.flink.action.FlinkActions"
                  className="h-9 w-full rounded-lg border border-border bg-white px-3 font-mono text-xs outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:opacity-50"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-muted-foreground">启动参数</span>
                <textarea
                  value={draft.args ?? ''}
                  onChange={(event) => onChange({ ...draft, args: event.target.value })}
                  placeholder={jobArgsPlaceholder(draft.jobType)}
                  rows={12}
                  className="min-h-64 w-full resize-y rounded-lg border border-border bg-white px-3 py-2.5 font-mono text-xs leading-5 outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:opacity-50"
                />
              </label>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
