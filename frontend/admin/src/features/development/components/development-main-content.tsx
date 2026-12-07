'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { BookOpen, FileCode2, Folder, FolderPlus, LoaderCircle, Play, Plus, Rocket, Save, X } from 'lucide-react';
import { StreamLanguage } from '@codemirror/language';
import { java } from '@codemirror/legacy-modes/mode/clike';
import CodeMirror from '@uiw/react-codemirror';
import {
  type FlinkRuntimeResponse,
  type JobResponse,
  type JobRequest,
  useListJobVersions,
  useListBuiltinPlugins,
  executeFlinkSqlPreview,
} from '@/shared/api';
import { Button, Modal, Tooltip } from '@/components/ui';
import { DevelopmentSettingsSidebar } from '@/features/development/components/development-settings-sidebar';
import {
  JarConfigPanel,
  PreviewPanel,
  type PreviewData,
} from '@/features/development/components/job-editor-panels';
import type { SqlValidationDiagnostic } from '@/features/development/lib/sql-editor-diagnostics';
import { JobOpsView, type OpsColumnFilterOption } from '@/features/development/components/job-ops-view';
import type { RightPanelTab } from '@/features/development/components/panel-rails';
import { isK8sApplicationJob, isK8sSessionJob, isRuntimeAvailableForExecutionMode } from '@/features/development/lib/execution-mode';
import { jobTabIdsByIndex, otherJobTabIds } from '@/features/development/lib/job-tabs';
import { getFlinkUiUrl } from '@/shared/domain/flink-ui';
import { isActiveJobStatus } from '@/shared/domain/job-labels';
import type { OpsSortField, OpsSortOrder } from '@/features/development/hooks/use-development-ops-state';
import { EDITOR_SHORTCUTS } from '@/features/development/lib/editor-shortcuts';
import { publishActionTooltip, publishAttentionTone } from '@/features/development/lib/publish-status';
import { ShellEditor } from '@/features/development/components/shell-editor';
import { EditorMonitoringToolButton, EditorToolButton, getJobStatusMeta } from '@/features/development/components/job-editor-shared';
import { CODE_EDITOR_BASIC_SETUP, CODE_EDITOR_VISUAL_EXTENSIONS } from '@/features/development/components/code-editor-config';
import { editorShortcutTooltip } from '@/features/development/lib/editor-shortcuts';
import { ACTION_TOOLTIP_CLASS_NAME } from '@/features/development/lib/publish-status';
import { FlinkMonitoringDashboardDialog, JobStartupOrderModal } from '@/features/plugins';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';

const editorSkeletonRows = Array.from({ length: 13 });
const settingsSkeletonRows = Array.from({ length: 6 });
const opsSkeletonColumns = Array.from({ length: 11 });
const opsSkeletonRows = Array.from({ length: 8 });

function SqlEditorLoading() {
  return <div className="h-full min-h-80 animate-pulse bg-slate-100" aria-label="SQL 编辑器加载中" />;
}

const SqlEditor = dynamic(
  () => import('@/features/development/components/sql-editor').then((module) => module.SqlEditor),
  { loading: SqlEditorLoading },
);

function latestPublishedVersionLabel(versions: Array<{ versionName?: string; versionNo?: number }> | undefined) {
  const latest = [...(versions ?? [])]
    .filter((version) => version.versionName || version.versionNo)
    .sort((a, b) => (b.versionNo ?? 0) - (a.versionNo ?? 0))[0];
  if (!latest) return null;
  return latest.versionName ?? `V${latest.versionNo}`;
}

function latestVersionImageBuilding(versions: Array<{ versionNo?: number; imagePublishStatus?: string }> | undefined) {
  const latest = [...(versions ?? [])]
    .sort((a, b) => (b.versionNo ?? 0) - (a.versionNo ?? 0))[0];
  return latest?.imagePublishStatus === 'BUILDING';
}

interface DevelopmentMainContentProps {
  cancelDisabled: boolean;
  clusterAddressById: Map<number | undefined, string | undefined>;
  clusterList: FlinkRuntimeResponse[];
  clusterNameById: Map<number | undefined, string | undefined>;
  draft: JobRequest;
  dirtyJobIds: Set<number>;
  groupOptions: string[];
  hasJobs: boolean;
  initialLoading: boolean;
  isRunning: boolean;
  isSql: boolean;
  jobDescription?: string;
  openJobs: JobResponse[];
  onCancel: () => void;
  onCancelJob: (job: JobResponse) => void;
  onChangeDraft: (value: JobRequest) => void;
  onClearPreview: () => void;
  onCollapsePreview: () => void;
  onCreateGroup: () => void;
  onCreateJob: () => void;
  onCopyJob: (job: JobResponse) => void;
  onDeleteJob: (job: JobResponse) => void;
  onEditJob: (job: JobResponse) => void;
  onExpandPreview: () => void;
  onForceCancelJob: (job: JobResponse) => void;
  onFormatSql: () => void;
  onJobNameKeywordChange: (value: string) => void;
  onOpsBatchCancel: (jobs: JobResponse[]) => void;
  onOpsBatchDelete: (jobs: JobResponse[]) => void;
  onOpsBatchExport: (jobs: JobResponse[]) => void;
  onOpsBatchPublish: (jobs: JobResponse[]) => void;
  onOpsBatchRun: (jobs: JobResponse[]) => void;
  onOpsBatchSavepoint: (jobs: JobResponse[]) => void;
  onOpsPageChange: (page: number) => void;
  onOpsPageSizeChange: (size: number) => void;
  onOpsPublish: (job: JobResponse) => void;
  onOpsRecoverRuntime: (job: JobResponse) => void;
  onOpsSavepoint: (job: JobResponse) => void;
  onOpsSortChange: (field: OpsSortField) => void;
  onOpsStatusFilterChange: (value: string) => void;
  onK8sStatusFilterChange: (value: string) => void;
  onOpsTypeFilterChange: (value: string) => void;
  onOpsModeFilterChange: (value: string) => void;
  onOpsTargetFilterChange: (value: string) => void;
  onTagKeywordChange: (value: string) => void;
  onUpdateJobTags: (job: JobResponse, tags: string) => Promise<void>;
  onPreview: () => void;
  onPreviewResizeStart: (event: React.MouseEvent) => void;
  onStopPreview: () => void;
  onPublish: () => void;
  onRun: () => void;
  onRunJob: (job: JobResponse) => void;
  onSave: () => void;
  onCloseJobTab: (jobId: number) => void;
  onCloseJobTabs: (jobIds: number[]) => void;
  onSelectJobTab: (jobId: number) => void;
  onValidateSql: () => void;
  onVersionsChanged?: () => void | Promise<void>;
  onSelectedOpsJobIdsChange: (ids: number[]) => void;
  onSelectionModeChange: (enabled: boolean) => void;
  onSettingsResizeStart: (event: React.MouseEvent) => void;
  onToggleSettings: () => void;
  onTriggerSavepoint: () => void;
  operatingJobIds: Record<number, 'run' | 'debug' | 'publish' | 'cancel' | 'savepoint' | 'delete' | 'recover' | boolean>;
  opsJobs: JobResponse[];
  opsJobNameKeyword: string;
  opsLoading: boolean;
  opsPage: number;
  opsPageCount: number;
  opsPageSize: number;
  opsSelectionMode: boolean;
  opsSortField: OpsSortField;
  opsSortOrder: OpsSortOrder;
  opsStatusFilterOptions: OpsColumnFilterOption[];
  opsStatusFilterValue: string;
  opsK8sStatusFilterOptions: OpsColumnFilterOption[];
  opsK8sStatusFilterValue: string;
  opsTagKeyword: string;
  opsTotal: number;
  opsTypeFilterOptions: OpsColumnFilterOption[];
  opsTypeFilterValue: string;
  opsModeFilterOptions: OpsColumnFilterOption[];
  opsModeFilterValue: string;
  opsTargetFilterValue: string;
  previewData: PreviewData | null;
  activePreviewJobIds: number[];
  previewHeight: number;
  previewLoading: boolean;
  previewRunning: boolean;
  previewOutputLoading: boolean;
  previewOutputText?: string;
  previewTab: 'result' | 'output';
  publishPending: boolean;
  rightPanelTab: RightPanelTab;
  saveDisabled: boolean;
  saving: boolean;
  selectedJob: JobResponse | null;
  selectedJobId?: number;
  selectedOpsJobIds: number[];
  selectedOpsJobs: JobResponse[];
  setPreviewTab: (tab: 'result' | 'output') => void;
  setRightPanelTab: (tab: RightPanelTab) => void;
  settingsCollapsed: boolean;
  settingsWidth: number;
  sqlPlaceholders: string[];
  sqlSchema: Record<string, string[]>;
  status?: string;
  unresolvedSqlPlaceholders: string[];
  validatingSql: boolean;
  sqlValidationDiagnostic?: SqlValidationDiagnostic | null;
  viewMode: 'develop' | 'ops';
}

export function DevelopmentMainContent({
  cancelDisabled,
  clusterAddressById,
  clusterList,
  clusterNameById,
  draft,
  dirtyJobIds,
  groupOptions,
  hasJobs,
  initialLoading,
  isRunning,
  isSql,
  jobDescription,
  openJobs,
  onCancel,
  onCancelJob,
  onChangeDraft,
  onClearPreview,
  onCollapsePreview,
  onCreateGroup,
  onCreateJob,
  onCopyJob,
  onDeleteJob,
  onEditJob,
  onExpandPreview,
  onForceCancelJob,
  onFormatSql,
  onJobNameKeywordChange,
  onOpsBatchCancel,
  onOpsBatchDelete,
  onOpsBatchExport,
  onOpsBatchPublish,
  onOpsBatchRun,
  onOpsBatchSavepoint,
  onOpsPageChange,
  onOpsPageSizeChange,
  onOpsPublish,
  onOpsRecoverRuntime,
  onOpsSavepoint,
  onOpsSortChange,
  onOpsStatusFilterChange,
  onK8sStatusFilterChange,
  onOpsTypeFilterChange,
  onOpsModeFilterChange,
  onOpsTargetFilterChange,
  onTagKeywordChange,
  onUpdateJobTags,
  onPreview,
  onPreviewResizeStart,
  onStopPreview,
  onPublish,
  onRun,
  onRunJob,
  onSave,
  onCloseJobTab,
  onCloseJobTabs,
  onSelectJobTab,
  onValidateSql,
  onVersionsChanged,
  onSelectedOpsJobIdsChange,
  onSelectionModeChange,
  onSettingsResizeStart,
  onToggleSettings,
  onTriggerSavepoint,
  operatingJobIds,
  opsJobs,
  opsJobNameKeyword,
  opsLoading,
  opsPage,
  opsPageCount,
  opsPageSize,
  opsSelectionMode,
  opsSortField,
  opsSortOrder,
  opsStatusFilterOptions,
  opsStatusFilterValue,
  opsK8sStatusFilterOptions,
  opsK8sStatusFilterValue,
  opsTagKeyword,
  opsTotal,
  opsTypeFilterOptions,
  opsTypeFilterValue,
  opsModeFilterOptions,
  opsModeFilterValue,
  opsTargetFilterValue,
  previewData,
  activePreviewJobIds,
  previewHeight,
  previewLoading,
  previewRunning,
  previewOutputLoading,
  previewOutputText,
  previewTab,
  publishPending,
  rightPanelTab,
  saveDisabled,
  saving,
  selectedJob,
  selectedJobId,
  selectedOpsJobIds,
  selectedOpsJobs,
  setPreviewTab,
  setRightPanelTab,
  settingsCollapsed,
  settingsWidth,
  sqlPlaceholders,
  sqlSchema,
  status,
  unresolvedSqlPlaceholders,
  validatingSql,
  sqlValidationDiagnostic,
  viewMode,
}: DevelopmentMainContentProps) {
  const [lineageJobId, setLineageJobId] = useState<number | null>(null);
  const [monitoringOpen, setMonitoringOpen] = useState(false);
  const hasToken = useAuthStore((state) => state.authenticated);
  const selectedTenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const workspacePermissions = useWorkspacePermissions();
  const builtinPlugins = useListBuiltinPlugins({
    query: {
      enabled: hasToken,
      queryKey: ['listBuiltinPlugins', selectedTenantSlug ?? 'default'],
    },
  });
  const jobTabRefs = useRef(new Map<number, HTMLDivElement>());
  const [tabContextMenu, setTabContextMenu] = useState<{ jobId: number; x: number; y: number } | null>(null);
  const [publishElapsedSeconds, setPublishElapsedSeconds] = useState(0);
  useEffect(() => {
    if (!publishPending) return;
    const startedAt = Date.now();
    const updateElapsed = () => {
      setPublishElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    };
    const initialUpdate = window.setTimeout(updateElapsed, 0);
    const timer = window.setInterval(updateElapsed, 1000);
    return () => {
      window.clearTimeout(initialUpdate);
      window.clearInterval(timer);
    };
  }, [publishPending]);
  const selectedJobVersions = useListJobVersions(selectedJob?.id ?? 0, {
    query: {
      enabled: Boolean(selectedJob?.id),
      staleTime: 30_000,
    },
  });
  const latestVersionLabel = latestPublishedVersionLabel(selectedJobVersions.data);
  const openSelectedJobLineage = selectedJob?.id ? () => setLineageJobId(selectedJob.id!) : undefined;
  const monitoringInstalled = builtinPlugins.data?.some((plugin) => plugin.pluginKey === 'flink-monitoring' && plugin.installed) ?? false;
  const canReadMonitoringJob = hasWorkspacePermission(workspacePermissions.data, 'flink-job:read');
  const canReadMonitoringPlugin = hasWorkspacePermission(workspacePermissions.data, 'plugin:read');
  const monitoringDisabledReason = !selectedJob
    ? '请先在编辑器中打开一个作业'
    : !['SQL', 'JAR'].includes(selectedJob.jobType ?? '')
      ? '监控入口仅支持 Flink SQL / JAR 作业'
      : builtinPlugins.isError || workspacePermissions.isError
        ? '读取监控插件或权限状态失败'
        : !builtinPlugins.isSuccess || !workspacePermissions.isSuccess
          ? '正在检查监控插件和访问权限'
          : !monitoringInstalled
            ? '请先在配置中心 → 插件中安装 Flink 作业监控'
            : !canReadMonitoringJob || !canReadMonitoringPlugin
              ? '当前账号缺少查看 Flink 作业或插件的权限'
              : undefined;
  const openSelectedJobMonitoring = () => {
    if (!monitoringDisabledReason) setMonitoringOpen(true);
  };
  const selectedMonitoringRuntime = clusterList.find((cluster) => cluster.id === selectedJob?.clusterId);
  const selectedMonitoringSession = isK8sSessionJob(selectedJob)
    || (selectedMonitoringRuntime != null && isRuntimeAvailableForExecutionMode(selectedMonitoringRuntime, 'k8s-session'));
  const monitoringUnavailableReason = selectedMonitoringRuntime?.clusterType === 'standalone'
    && !selectedMonitoringSession
    && !selectedMonitoringRuntime.namespaceName && !selectedJob?.k8sDeploymentName
    ? `当前作业使用 Standalone 运行时「${selectedMonitoringRuntime.clusterName ?? '未命名'}」，没有关联 Kubernetes 命名空间。请在运行该作业的工作空间查看监控。`
    : undefined;
  const latestImageBuilding = latestVersionImageBuilding(selectedJobVersions.data);
  const k8sApplicationDraft = isK8sApplicationJob(draft);
  const hasUnsavedChanges = Boolean(selectedJobId && dirtyJobIds.has(selectedJobId));
  const publishDisabled = !selectedJob || saving || publishPending;
  const publishDisabledReason = !selectedJob
    ? '请先选择作业'
    : publishPending
      ? '正在发布版本'
      : '正在保存草稿';
  const publishTooltip = [
    publishActionTooltip(selectedJob ?? {}, !publishDisabled, publishDisabledReason, { hasUnsavedChanges }),
    `快捷键：${EDITOR_SHORTCUTS.publish.label}`,
  ].join('\n');
  const publishStatusDot = publishAttentionTone(selectedJob, hasUnsavedChanges);
  const k8sApplicationRunnable = Boolean(selectedJob?.applicationImage) && !latestImageBuilding;
  const runDebugTooltip = k8sApplicationDraft
    ? 'K8s Application 草稿不能调试运行，请发布镜像后运行正式版本'
    : '保存并调试运行草稿';
  const runDebugDisabled = !selectedJob || saving || isActiveJobStatus(selectedJob.status) || k8sApplicationDraft;
  const runVersionDisabled = !selectedJob
    || saving
    || isActiveJobStatus(selectedJob.status)
    || selectedJob.publishStatus !== 'PUBLISHED'
    || (k8sApplicationDraft && !k8sApplicationRunnable);
  const runVersionTooltip = isActiveJobStatus(selectedJob?.status)
    ? selectedJob?.status === 'SUBMITTING' ? '作业正在提交' : '作业正在运行'
    : selectedJob?.publishStatus !== 'PUBLISHED'
      ? '请先发布版本'
      : k8sApplicationDraft && latestImageBuilding
        ? '镜像构建中，请等待完成后运行'
        : k8sApplicationDraft && !k8sApplicationRunnable
        ? '请等待作业镜像构建完成'
        : `运行正式版本${latestVersionLabel ? ` · ${latestVersionLabel}` : ''}`;
  const selectedClusterAddress = selectedJob?.clusterId ? clusterAddressById.get(selectedJob.clusterId) : undefined;
  const flinkUiUrl = selectedJob?.id && selectedJob.flinkJobId
    ? getFlinkUiUrl(selectedClusterAddress || '', selectedJob)
    : undefined;
  const handleRunDebug = () => {
    onRun();
  };
  const handleRunVersion = () => {
    if (!selectedJob) return;
    setRightPanelTab('history');
    onRunJob(selectedJob);
  };
  const isShell = draft.jobType === 'SHELL';
  const isUdf = draft.jobType === 'FLINK_UDF';
  const udfStatusMeta = isUdf ? getJobStatusMeta(status) : null;
  const [udfDebugOpen, setUdfDebugOpen] = useState(false);
  const [udfDebugSql, setUdfDebugSql] = useState('');
  const [udfDebugResult, setUdfDebugResult] = useState<unknown>(null);
  const [udfDebugError, setUdfDebugError] = useState('');
  const [udfDebugRunning, setUdfDebugRunning] = useState(false);
  const isStarRocksSql = draft.jobType === 'STARROCKS_SQL';
  const isSqlEditor = isSql || isStarRocksSql;
  const selectedFlinkRuntime = clusterList.find((cluster) => cluster.id === draft.clusterId);
  const selectedFlinkRuntimeName = selectedFlinkRuntime?.clusterName || `Flink Runtime #${draft.clusterId}`;
  const sqlValidationTooltip = !draft.clusterId
    ? '请先选择 Flink 运行时'
    : k8sApplicationDraft && !selectedFlinkRuntime?.gatewayAddress
      ? '校验运行时：RayFlow 全局运行时「内置」。所选 Application 运行时没有 SQL Gateway，因此使用内置运行时检查；不会启动 Application 作业。'
      : selectedFlinkRuntime?.gatewayAddress
        ? `校验运行时：${selectedFlinkRuntimeName}。使用该运行时的 SQL Gateway 检查执行计划，不会启动 Flink 作业。`
        : `校验运行时：${selectedFlinkRuntimeName}。未配置 SQL Gateway，当前无法校验。`;
  const showBottomPanel = previewHeight >= 36 && ((isSql && !isStarRocksSql) || isShell || previewTab === 'output');
  const tabContextJob = tabContextMenu ? openJobs.find((job) => job.id === tabContextMenu.jobId) : undefined;
  const tabContextJobId = tabContextJob?.id;
  const tabContextJobIndex = tabContextJobId ? openJobs.findIndex((job) => job.id === tabContextJobId) : -1;

  useEffect(() => {
    if (!selectedJobId) return;
    jobTabRefs.current.get(selectedJobId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [selectedJobId]);

  useEffect(() => {
    if (!tabContextMenu) return;
    function closeMenu() {
      setTabContextMenu(null);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') closeMenu();
    }
    window.addEventListener('click', closeMenu);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [tabContextMenu]);

  function openTabContextMenu(event: React.MouseEvent, jobId: number) {
    event.preventDefault();
    event.stopPropagation();
    const width = 168;
    const height = 148;
    setTabContextMenu({
      jobId,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)),
    });
  }

  function closeCurrentTab(jobId: number) {
    setTabContextMenu(null);
    onCloseJobTab(jobId);
  }

  function closeOtherTabs(jobId: number) {
    setTabContextMenu(null);
    onCloseJobTabs(otherJobTabIds(openJobs, jobId));
  }

  function closeTabsByIndex(predicate: (index: number) => boolean) {
    setTabContextMenu(null);
    onCloseJobTabs(jobTabIdsByIndex(openJobs, predicate));
  }

  if (initialLoading) {
    return (
      <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-zinc-50/60">
        <div
          className="grid min-h-0 flex-1"
          style={{ gridTemplateColumns: settingsCollapsed ? 'minmax(0, 1fr) 56px' : `minmax(0, 1fr) 5px ${settingsWidth}px` }}
        >
          <section className="min-h-0 min-w-0 bg-white p-4">
            <div className="flex h-12 items-center justify-between border-b border-slate-100 pb-3">
              <div className="h-7 w-52 animate-pulse rounded-md bg-slate-200" />
              <div className="flex gap-2">
                <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
                <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
              </div>
            </div>
            <div className="mt-5 space-y-3">
              {editorSkeletonRows.map((_, index) => (
                <div
                  key={index}
                  className="h-4 animate-pulse rounded bg-slate-100"
                  style={{ width: `${index % 4 === 0 ? 86 : index % 4 === 1 ? 62 : index % 4 === 2 ? 94 : 48}%` }}
                />
              ))}
            </div>
            <div className="mt-8 h-28 animate-pulse rounded-lg border border-slate-100 bg-slate-50" />
          </section>

          {!settingsCollapsed ? <div className="h-full w-full bg-zinc-100" /> : null}

          <aside className="min-h-0 border-l border-slate-200 bg-white p-4">
            {settingsCollapsed ? (
              <div className="flex flex-col items-center gap-3">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="h-8 w-8 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : (
              <>
                <div className="h-6 w-28 animate-pulse rounded bg-slate-200" />
                <div className="mt-5 space-y-3">
                  {settingsSkeletonRows.map((_, index) => (
                    <div key={index} className="h-11 animate-pulse rounded-lg bg-slate-50" />
                  ))}
                </div>
              </>
            )}
          </aside>
        </div>
      </main>
    );
  }

  if (viewMode === 'ops' && opsLoading && !opsJobs.length && !opsJobNameKeyword && !opsTagKeyword) {
    return (
      <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-zinc-50/60">
        <section className="relative flex min-h-0 flex-1 flex-col bg-zinc-50/60">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
            <div>
              <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
              <div className="mt-2 h-3 w-56 animate-pulse rounded bg-slate-100" />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden p-4">
            <div className="mb-4 flex h-10 items-center justify-between">
              <div className="h-9 w-72 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
            </div>
            <div className="overflow-hidden rounded-lg border border-border-subtle bg-white">
              <div className="grid h-10 grid-cols-[2fr_.8fr_.8fr_1.2fr_1.2fr_.7fr_.9fr_1fr_.9fr_1.4fr_1fr] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5">
                {opsSkeletonColumns.map((_, index) => (
                  <div key={index} className="h-3 animate-pulse rounded bg-slate-200" />
                ))}
              </div>
              {opsSkeletonRows.map((_, rowIndex) => (
                <div key={rowIndex} className="grid h-14 grid-cols-[2fr_.8fr_.8fr_1.2fr_1.2fr_.7fr_.9fr_1fr_.9fr_1.4fr_1fr] items-center gap-4 border-b border-border-subtle px-5 last:border-b-0">
                  {opsSkeletonColumns.map((_, columnIndex) => (
                    <div
                      key={columnIndex}
                      className="h-3 animate-pulse rounded bg-slate-100"
                      style={{ width: `${columnIndex === 0 ? 88 : columnIndex % 3 === 0 ? 52 : 72}%` }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <JobStartupOrderModal
        key={`lineage:${lineageJobId ?? 'closed'}`}
        open={lineageJobId !== null}
        initialJobId={lineageJobId}
        onOpenChange={(open) => {
          if (!open) setLineageJobId(null);
        }}
      />
      <FlinkMonitoringDashboardDialog
        key={`monitoring:${selectedJob?.id ?? 'no-selected-job'}:${selectedMonitoringSession ? selectedJob?.flinkJobId ?? '' : ''}`}
        open={monitoringOpen}
        onOpenChange={setMonitoringOpen}
        initialSelection={{
          namespace: selectedMonitoringRuntime?.namespaceName,
          deploymentName: selectedJob?.k8sDeploymentName,
          jobName: selectedJob?.jobName,
          sessionJob: selectedMonitoringSession,
          flinkJobId: selectedJob?.flinkJobId,
          unavailableReason: monitoringUnavailableReason,
        }}
      />
      {viewMode === 'ops' ? (
        <JobOpsView
          clusterNameById={clusterNameById}
          clusterAddressById={clusterAddressById}
          jobs={opsJobs}
          jobNameKeyword={opsJobNameKeyword}
          tagKeyword={opsTagKeyword}
          loading={opsLoading}
          operatingJobIds={operatingJobIds}
          onCancel={onCancelJob}
          onCopy={onCopyJob}
          onDelete={onDeleteJob}
          onEdit={onEditJob}
          onForceCancel={onForceCancelJob}
          onBatchCancel={onOpsBatchCancel}
          onBatchDelete={onOpsBatchDelete}
          onBatchExport={onOpsBatchExport}
          onBatchPublish={onOpsBatchPublish}
          onBatchRun={onOpsBatchRun}
          onBatchSavepoint={onOpsBatchSavepoint}
          onJobNameKeywordChange={onJobNameKeywordChange}
          onStatusFilterChange={onOpsStatusFilterChange}
          onK8sStatusFilterChange={onK8sStatusFilterChange}
          onTypeFilterChange={onOpsTypeFilterChange}
          onModeFilterChange={onOpsModeFilterChange}
          onTargetFilterChange={onOpsTargetFilterChange}
          onTagKeywordChange={onTagKeywordChange}
          onUpdateJobTags={onUpdateJobTags}
          onRun={onRunJob}
          onPublish={onOpsPublish}
          onRecoverRuntime={onOpsRecoverRuntime}
          onSavepoint={onOpsSavepoint}
          onSortChange={onOpsSortChange}
          onPageChange={onOpsPageChange}
          onPageSizeChange={onOpsPageSizeChange}
          page={opsPage}
          pageCount={opsPageCount}
          pageSize={opsPageSize}
          selectionMode={opsSelectionMode}
          sortField={opsSortField}
          sortOrder={opsSortOrder}
          selectedJobIds={selectedOpsJobIds}
          selectedJobId={selectedJobId}
          selectedJobs={selectedOpsJobs}
          onSelectedJobIdsChange={onSelectedOpsJobIdsChange}
          onSelectionModeChange={onSelectionModeChange}
          statusFilterOptions={opsStatusFilterOptions}
          statusFilterValue={opsStatusFilterValue}
          k8sStatusFilterOptions={opsK8sStatusFilterOptions}
          k8sStatusFilterValue={opsK8sStatusFilterValue}
          totalJobs={opsTotal}
          typeFilterOptions={opsTypeFilterOptions}
          typeFilterValue={opsTypeFilterValue}
          modeFilterOptions={opsModeFilterOptions}
          modeFilterValue={opsModeFilterValue}
          targetFilterValue={opsTargetFilterValue}
        />
      ) : !hasJobs ? (
        <section className="flex min-h-0 flex-1 items-center justify-center bg-zinc-50/60 p-8">
          <div className="flex max-w-md flex-col items-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm">
              <Folder className="h-7 w-7 text-slate-300" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">还没有作业</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">先创建一个 SQL 或 JAR 作业，再进入编辑器、预览结果和配置面板继续开发。</p>
            <div className="mt-6 flex items-center gap-2">
              <Button onClick={() => onCreateGroup()} type="button">
                <FolderPlus className="h-4 w-4" />
                新建目录
              </Button>
              <Button onClick={() => onCreateJob()} type="button" variant="primary">
                <Plus className="h-4 w-4" />
                新建作业
              </Button>
            </div>
          </div>
        </section>
      ) : (
        <div
          className="grid min-h-0 flex-1 bg-zinc-50/60"
          style={{ gridTemplateColumns: settingsCollapsed ? 'minmax(0, 1fr) 56px' : `minmax(0, 1fr) 5px ${settingsWidth}px` }}
        >
          <section
            className="grid min-h-0 min-w-0 bg-white"
            style={{ gridTemplateRows: showBottomPanel ? `minmax(0, 1fr) ${previewHeight}px` : 'minmax(0, 1fr)' }}
          >
            <div className="flex min-h-0 min-w-0 flex-col">
              <div className="scrollbar-hide flex h-10 shrink-0 items-end gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-2 pt-1">
                {openJobs.map((job) => {
                  const jobId = job.id;
                  if (!jobId) return null;
                  const active = jobId === selectedJob?.id;
                  const dirty = dirtyJobIds.has(jobId);
                  return (
                    <div
                      key={`${jobId}:${job.jobType ?? 'unknown'}:${job.jobName ?? ''}`}
                      ref={(element) => {
                        if (element) {
                          jobTabRefs.current.set(jobId, element);
                        } else {
                          jobTabRefs.current.delete(jobId);
                        }
                      }}
                      onContextMenu={(event) => openTabContextMenu(event, jobId)}
                      className={`group flex h-9 max-w-64 shrink-0 items-center rounded-t-md border text-xs font-bold transition-colors ${
                        active
                          ? 'border-slate-200 border-b-white bg-white text-slate-900'
                          : 'border-transparent bg-transparent text-slate-500 hover:bg-white/80 hover:text-slate-900'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setTabContextMenu(null);
                          onSelectJobTab(jobId);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left"
                      >
                        <span className={`shrink-0 rounded px-1 py-0.5 text-[10px] ${job.jobType === 'SHELL' ? 'bg-emerald-50 text-emerald-700' : job.jobType === 'JAR' ? 'bg-amber-50 text-amber-700' : job.jobType === 'STARROCKS_SQL' ? 'bg-sky-50 text-sky-700' : 'bg-blue-50 text-blue-700'}`}>
                          {job.jobType === 'FLINK_UDF' ? 'Flink UDF' : job.jobType === 'SHELL' ? 'Shell' : job.jobType === 'JAR' ? 'Flink JAR' : job.jobType === 'STARROCKS_SQL' ? 'StarRocks SQL' : 'Flink SQL'}
                        </span>
                        <span className="truncate">{job.jobName ?? `作业 ${jobId}`}</span>
                        {activePreviewJobIds.includes(jobId) ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500" />
                            预览中
                          </span>
                        ) : null}
                        {dirty ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                            未保存
                          </span>
                        ) : null}
                      </button>
                      {openJobs.length > 1 ? (
                        <button
                          type="button"
                          aria-label={`关闭 ${job.jobName ?? jobId}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onCloseJobTab(jobId);
                          }}
                          className="mr-2 flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 opacity-70 transition hover:bg-slate-100 hover:text-slate-700 group-hover:opacity-100"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {tabContextMenu && tabContextJobId ? (
                <div
                  className="fixed z-[70] w-44 overflow-hidden rounded-lg border border-border-subtle bg-white p-1.5 shadow-[var(--shadow-card-hover)]"
                  style={{ left: tabContextMenu.x, top: tabContextMenu.y }}
                  onClick={(event) => event.stopPropagation()}
                  onContextMenu={(event) => event.preventDefault()}
                >
                  <button
                    type="button"
                    onClick={() => closeCurrentTab(tabContextJobId)}
                    disabled={openJobs.length <= 1}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-foreground transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                  >
                    <X className="h-3.5 w-3.5" />
                    关闭当前
                  </button>
                  <button
                    type="button"
                    onClick={() => closeOtherTabs(tabContextJobId)}
                    disabled={openJobs.length <= 1}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-foreground transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                  >
                    <X className="h-3.5 w-3.5" />
                    关闭其他
                  </button>
                  <button
                    type="button"
                    onClick={() => closeTabsByIndex((index) => index < tabContextJobIndex)}
                    disabled={tabContextJobIndex <= 0}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-foreground transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                  >
                    <X className="h-3.5 w-3.5" />
                    关闭左侧
                  </button>
                  <button
                    type="button"
                    onClick={() => closeTabsByIndex((index) => index > tabContextJobIndex)}
                    disabled={tabContextJobIndex < 0 || tabContextJobIndex >= openJobs.length - 1}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-foreground transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                  >
                    <X className="h-3.5 w-3.5" />
                    关闭右侧
                  </button>
                </div>
              ) : null}
              <div className="min-h-0 min-w-0 flex-1">
              {isSqlEditor ? (
                <SqlEditor
                  onOpenLineage={openSelectedJobLineage}
                  content={draft.content ?? ''}
                  placeholders={sqlPlaceholders}
                  unresolvedPlaceholders={unresolvedSqlPlaceholders}
                  sqlSchema={sqlSchema}
                  onChange={(content: string) => onChangeDraft({ ...draft, content })}
                  onFormat={onFormatSql}
                  onQuery={isStarRocksSql ? () => undefined : onPreview}
                  onPublish={() => {
                    setRightPanelTab('versions');
                    onPublish();
                  }}
                  onRun={handleRunDebug}
                  onRunVersion={handleRunVersion}
                  onSave={onSave}
                  onValidate={onValidateSql}
                  validateTooltip={sqlValidationTooltip}
                  onCancel={onCancel}
                  queryDisabled={isStarRocksSql || !selectedJob || previewLoading || previewRunning}
                  showPreview={!isStarRocksSql}
                  publishDisabled={publishDisabled}
                  publishStatusDot={publishStatusDot}
                  publishTooltip={publishTooltip}
                  runDisabled={runDebugDisabled}
                  runTooltip={isStarRocksSql ? '运行 StarRocks SQL 草稿' : '运行草稿'}
                  runVersionDisabled={runVersionDisabled}
                  runVersionTooltip={runVersionTooltip}
                  saveDisabled={!selectedJob || saveDisabled}
                  showValidate={!isStarRocksSql}
                  starRocksStatementType={draft.starrocksStatementType}
                  starRocksSql={isStarRocksSql}
                  showRunDebug={!k8sApplicationDraft}
                  validateDisabled={isStarRocksSql || !selectedJob || validatingSql}
                  validating={isStarRocksSql ? false : validatingSql}
                  validationDiagnostic={isStarRocksSql ? undefined : sqlValidationDiagnostic}
                  cancelDisabled={cancelDisabled}
                  flinkJobId={isStarRocksSql ? undefined : selectedJob?.flinkJobId}
                  flinkUiUrl={isStarRocksSql ? undefined : flinkUiUrl}
                  jobName={draft.jobName || '未命名作业'}
                  jobDescription={jobDescription || ''}
                  monitoringDisabled={Boolean(monitoringDisabledReason)}
                  monitoringTooltip={monitoringDisabledReason ?? '打开当前 Flink 作业监控'}
                  onOpenMonitoring={openSelectedJobMonitoring}
                  status={status}
                  docUrl={draft.docUrl}
                />
              ) : isUdf ? (
                <div className="flex h-full min-h-0 flex-col bg-white">
                  <div className="flex min-h-[44px] min-w-0 shrink-0 items-center justify-between overflow-hidden border-b border-slate-100 bg-zinc-50/50 px-4 py-1.5 font-sans">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-violet-200 bg-violet-50">
                        <FileCode2 className="h-3.5 w-3.5 text-violet-700" />
                      </div>
                      <span className="shrink-0 rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-700">Flink UDF</span>
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Tooltip content={draft.jobName || '未命名作业'} className="min-w-0 max-w-[40%] shrink">
                          <span className="block min-w-0 truncate text-[13px] font-semibold leading-5 text-slate-900">{draft.jobName || '未命名作业'}</span>
                        </Tooltip>
                        {jobDescription ? <><span className="shrink-0 text-slate-300">/</span><Tooltip content={jobDescription} className="min-w-0 flex-1"><span className="min-w-0 flex-1 truncate text-[11px] leading-4 text-slate-500">{jobDescription}</span></Tooltip></> : <span className="min-w-0 flex-1 truncate text-[11px] leading-4 text-slate-400">暂无描述</span>}
                        {udfStatusMeta ? <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-bold ${udfStatusMeta.badgeClass}`}><span className={`h-1.5 w-1.5 rounded-full ${isActiveJobStatus(status) ? 'animate-pulse' : ''} ${udfStatusMeta.dotClass}`} />{udfStatusMeta.label}</span> : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex min-h-[38px] shrink-0 items-center justify-between gap-3 border-b border-border bg-slate-50/50 px-3 py-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <EditorToolButton onClick={() => void onSave()} disabled={!selectedJob || saveDisabled} className="flex h-7 w-7 items-center justify-center p-0 text-slate-500 transition-all hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30" tooltip={editorShortcutTooltip('保存', 'save')}>
                        <Save className="h-4 w-4" />
                      </EditorToolButton>
                      <div className="mx-1 h-3 w-px bg-slate-200" />
                      <EditorToolButton onClick={() => { setRightPanelTab('versions'); onPublish(); }} disabled={publishDisabled} className="flex h-7 w-7 items-center justify-center p-0 text-violet-600 transition-all hover:bg-violet-50 hover:text-violet-700 disabled:opacity-30" statusDot={publishStatusDot} tooltip={publishTooltip} tooltipClassName={ACTION_TOOLTIP_CLASS_NAME}>
                        {publishPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
                      </EditorToolButton>
                      <div className="relative inline-flex">
                        <EditorToolButton onClick={() => {
                      const functionName = draft.udfFunctionName || 'my_function';
                      const functionArgs = functionName === 'learning_text_transform'
                        ? "'TRIM', '  RayFlow  '"
                        : "'  RayFlow  '";
                      setUdfDebugSql(`CREATE TEMPORARY FUNCTION ${functionName} AS '${draft.mainClass || 'com.example.MyFunction'}';\nSELECT ${functionName}(${functionArgs}) AS result;`);
                      setUdfDebugResult(null);
                      setUdfDebugError('');
                      setUdfDebugOpen(true);
                        }} disabled={selectedJob?.publishStatus !== 'PUBLISHED' || dirtyJobIds.has(selectedJob?.id ?? -1) || !draft.dependencyRefs} className="flex h-7 w-7 items-center justify-center p-0 text-green-600 transition-all hover:bg-green-50 hover:text-green-700 disabled:opacity-30" tooltip="试运行 UDF SQL" tooltipClassName={ACTION_TOOLTIP_CLASS_NAME}>
                          <Play className="h-4 w-4" />
                        </EditorToolButton>
                      </div>
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-2">
                      <EditorMonitoringToolButton disabled={Boolean(monitoringDisabledReason)} onClick={openSelectedJobMonitoring} tooltip={monitoringDisabledReason ?? '打开当前 Flink 作业监控'} />
                      {draft.docUrl ? <Tooltip content="查看作业文档"><button type="button" onClick={() => window.open(draft.docUrl, '_blank', 'noopener,noreferrer')} aria-label="查看作业文档" className="flex h-7 w-7 items-center justify-center rounded text-primary transition hover:bg-primary/10"><BookOpen className="h-4 w-4" /></button></Tooltip> : <Tooltip content="暂无作业文档链接，可在右侧配置关联"><span className="flex h-7 w-7 cursor-not-allowed items-center justify-center rounded text-slate-400"><BookOpen className="h-4 w-4" /></span></Tooltip>}
                    </div>
                  </div>
                  {isUdf && (publishPending || saving) ? (
                    <div role="status" className="flex shrink-0 items-center gap-2 border-b border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-800">
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                      <span>{publishPending ? `Worker 正在编译 UDF 并生成发布版本 · 已等待 ${publishElapsedSeconds} 秒` : '正在保存 UDF 草稿…'}</span>
                    </div>
                  ) : null}
                  <CodeMirror
                    value={draft.content ?? ''}
                    height="100%"
                    theme="light"
                    extensions={[StreamLanguage.define(java), ...CODE_EDITOR_VISUAL_EXTENSIONS]}
                    basicSetup={CODE_EDITOR_BASIC_SETUP}
                    onChange={(content) => onChangeDraft({ ...draft, content })}
                    className="min-h-0 flex-1 overflow-auto text-sm"
                    aria-label="Java UDF 源码"
                  />
                  <div className="flex shrink-0 items-center justify-between border-t border-slate-200 px-3 py-1.5 text-[11px] text-slate-500"><span>Java · {draft.content?.split('\n').length ?? 1} 行</span><span>构建只编译源码，不执行 UDF</span></div>
                  <Modal open={udfDebugOpen} onOpenChange={setUdfDebugOpen} title="Flink UDF 试运行" description="通过所选 Flink 运行时的 SQL Gateway 加载已发布版本并执行 SQL。" showFooter={false}>
                    <div className="space-y-3">
                      <label className="block text-sm font-medium">试运行 SQL<textarea aria-label="试运行 SQL" rows={9} className="mt-1.5 w-full resize-y rounded-lg border border-border bg-white px-3 py-2 font-mono text-xs leading-5 outline-none focus:border-primary focus:ring-4 focus:ring-primary/10" value={udfDebugSql} onChange={(event) => setUdfDebugSql(event.target.value)} required /></label>
                      {udfDebugError ? <pre className="max-h-48 overflow-auto rounded-md bg-rose-50 p-3 text-xs text-rose-700">{udfDebugError}</pre> : null}
                      {udfDebugResult != null ? <pre className="max-h-64 overflow-auto rounded-md bg-slate-50 p-3 text-xs text-slate-700">{JSON.stringify(udfDebugResult, null, 2)}</pre> : null}
                      <div className="flex justify-end">
                        <Button variant="primary" disabled={udfDebugRunning || !udfDebugSql.trim()} onClick={() => {
                          if (!draft.clusterId || !selectedJob?.id) return;
                          setUdfDebugRunning(true);
                          setUdfDebugError('');
                          void executeFlinkSqlPreview({ clusterId: draft.clusterId, sql: udfDebugSql, jobName: `udf-preview-${draft.udfFunctionName || selectedJob.jobName}`, dependencyRefs: draft.dependencyRefs ?? '', runtimeMode: 'BATCH', limit: 20, timeoutSeconds: 60 })
                            .then(setUdfDebugResult)
                            .catch((error: unknown) => setUdfDebugError(error instanceof Error ? error.message : String(error)))
                            .finally(() => setUdfDebugRunning(false));
                        }}>{udfDebugRunning ? '运行中…' : '运行 SQL'}</Button>
                      </div>
                    </div>
                  </Modal>
                </div>
              ) : isShell ? (
                <ShellEditor
                  onOpenLineage={openSelectedJobLineage}
                  content={draft.content ?? ''}
                  jobName={draft.jobName || '未命名 Shell 作业'}
                  onChange={(content) => onChangeDraft({ ...draft, content })}
                  onSave={onSave}
                  onRun={handleRunDebug}
                  onRunVersion={handleRunVersion}
                  onCancel={onCancel}
                  onPublish={() => {
                    setRightPanelTab('versions');
                    onPublish();
                  }}
                  publishDisabled={publishDisabled}
                  publishStatusDot={publishStatusDot}
                  publishTooltip={publishTooltip}
                  saveDisabled={!selectedJob || saveDisabled}
                  runDisabled={runDebugDisabled}
                  runTooltip="保存并调试运行当前 Shell 草稿"
                  runVersionDisabled={runVersionDisabled}
                  runVersionTooltip={runVersionTooltip}
                  cancelDisabled={cancelDisabled}
                  jobDescription={jobDescription || ''}
                  monitoringDisabled={Boolean(monitoringDisabledReason)}
                  monitoringTooltip={monitoringDisabledReason ?? '打开当前 Flink 作业监控'}
                  onOpenMonitoring={openSelectedJobMonitoring}
                  docUrl={draft.docUrl}
                  status={status}
                />
              ) : (
                <JarConfigPanel
                  onOpenLineage={openSelectedJobLineage}
                  monitoringDisabled={Boolean(monitoringDisabledReason)}
                  monitoringTooltip={monitoringDisabledReason ?? '打开当前 Flink 作业监控'}
                  onOpenMonitoring={openSelectedJobMonitoring}
                  draft={draft}
                  onChange={onChangeDraft}
                  onSave={onSave}
                  onPublish={() => {
                    setRightPanelTab('versions');
                    onPublish();
                  }}
                  onRun={handleRunDebug}
                  onRunVersion={handleRunVersion}
                  onCancel={onCancel}
                  runDisabled={runDebugDisabled}
                  runTooltip={runDebugTooltip}
                  runVersionDisabled={runVersionDisabled}
                  runVersionTooltip={runVersionTooltip}
                  publishDisabled={publishDisabled}
                  publishStatusDot={publishStatusDot}
                  publishTooltip={publishTooltip}
                  saveDisabled={!selectedJob || saveDisabled}
                  cancelDisabled={cancelDisabled}
                  showRunDebug={!k8sApplicationDraft}
                  flinkJobId={selectedJob?.flinkJobId}
                  flinkUiUrl={flinkUiUrl}
                  clusterName={draft.clusterId ? clusterNameById.get(draft.clusterId) : undefined}
                  flinkVersion={clusterList.find((cluster) => cluster.id === draft.clusterId)?.flinkVersion}
                  status={status}
                  docUrl={draft.docUrl}
                />
              )}
              </div>
            </div>
            {showBottomPanel ? (
              <PreviewPanel
                data={previewData}
                loading={previewLoading}
                running={previewRunning}
                onStop={onStopPreview}
                outputLoading={previewOutputLoading}
                outputText={previewOutputText}
                activeTab={previewTab}
                onActiveTabChange={setPreviewTab}
                  showResultTab={isSql && !isStarRocksSql}
                onClear={onClearPreview}
                onResizeStart={onPreviewResizeStart}
                onCollapse={onCollapsePreview}
                onExpand={onExpandPreview}
                isCollapsed={previewHeight <= 36}
              />
            ) : null}
          </section>

          {!settingsCollapsed ? (
            <Tooltip content="拖动调整配置面板宽度" side="left" className="w-2 shrink-0 self-stretch">
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="拖动调整配置面板宽度"
                onMouseDown={onSettingsResizeStart}
                className="h-full w-full cursor-col-resize bg-zinc-100 transition hover:bg-primary/20"
              />
            </Tooltip>
          ) : null}

          <DevelopmentSettingsSidebar
            clusterAddress={selectedJob?.clusterId ? clusterAddressById.get(selectedJob.clusterId) : undefined}
            clusterList={clusterList}
            draft={draft}
            hasUnsavedChanges={hasUnsavedChanges}
            groupOptions={groupOptions}
            isRunning={isRunning}
            onChangeDraft={onChangeDraft}
            onPublish={onPublish}
            onToggle={onToggleSettings}
            onTriggerSavepoint={onTriggerSavepoint}
            onVersionsChanged={onVersionsChanged}
            publishPending={publishPending || saving}
            publishStatusDot={publishStatusDot}
            publishTooltip={publishTooltip}
            rightPanelTab={rightPanelTab}
            selectedJob={selectedJob}
            setRightPanelTab={setRightPanelTab}
            settingsCollapsed={settingsCollapsed}
            settingsWidth={settingsWidth}
          />
        </div>
      )}
    </main>
  );
}
