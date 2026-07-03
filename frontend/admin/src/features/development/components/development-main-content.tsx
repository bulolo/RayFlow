'use client';

import { Folder, FolderPlus, Plus } from 'lucide-react';
import type { FlinkClusterResponse, FlinkJobResponse, FlinkJobRequest } from '@/shared/api/generated';
import { Button, Tooltip } from '@/components/ui';
import { DevelopmentSettingsSidebar } from '@/features/development/components/development-settings-sidebar';
import {
  JarConfigPanel,
  PreviewPanel,
  type PreviewData,
  SqlEditor,
} from '@/features/development/components/job-editor-panels';
import type { SqlValidationDiagnostic } from '@/features/development/lib/sql-editor-diagnostics';
import { JobOpsView } from '@/features/development/components/job-ops-view';
import type { RightPanelTab } from '@/features/development/components/panel-rails';
import type { ExtendedFlinkJob } from '@/types/extended';

interface DevelopmentMainContentProps {
  cancelDisabled: boolean;
  clusterAddressById: Map<number | undefined, string | undefined>;
  clusterList: FlinkClusterResponse[];
  clusterNameById: Map<number | undefined, string | undefined>;
  draft: FlinkJobRequest;
  groupOptions: string[];
  hasJobs: boolean;
  isRunning: boolean;
  isSql: boolean;
  jobDescription?: string;
  onCancel: () => void;
  onCancelJob: (job: FlinkJobResponse) => void;
  onChangeDraft: (value: FlinkJobRequest) => void;
  onClearPreview: () => void;
  onCollapsePreview: () => void;
  onCreateGroup: () => void;
  onCreateJob: () => void;
  onDeleteJob: (job: FlinkJobResponse) => void;
  onEditJob: (job: FlinkJobResponse) => void;
  onExpandPreview: () => void;
  onFormatSql: () => void;
  onKeywordChange: (value: string) => void;
  onOpsBatchCancel: (jobs: ExtendedFlinkJob[]) => void;
  onOpsBatchRun: (jobs: ExtendedFlinkJob[]) => void;
  onOpsBatchSavepoint: (jobs: ExtendedFlinkJob[]) => void;
  onOpsPageChange: (page: number) => void;
  onOpsPageSizeChange: (size: number) => void;
  onOpsSavepoint: (job: FlinkJobResponse) => void;
  onPreview: () => void;
  onPreviewResizeStart: (event: React.MouseEvent) => void;
  onRun: () => void;
  onRunJob: (job: FlinkJobResponse) => void;
  onSave: () => void;
  onValidateSql: () => void;
  onSelectedOpsJobIdsChange: (ids: number[]) => void;
  onSelectionModeChange: (enabled: boolean) => void;
  onSettingsResizeStart: (event: React.MouseEvent) => void;
  onToggleSettings: () => void;
  onTriggerSavepoint: () => void;
  operatingJobIds: Record<number, 'run' | 'cancel' | 'savepoint' | 'delete' | boolean>;
  opsJobs: ExtendedFlinkJob[];
  opsKeyword: string;
  opsLoading: boolean;
  opsPage: number;
  opsPageCount: number;
  opsPageSize: number;
  opsSelectionMode: boolean;
  opsTotal: number;
  previewData: PreviewData | null;
  previewHeight: number;
  previewLoading: boolean;
  rightPanelTab: RightPanelTab;
  saveDisabled: boolean;
  saving: boolean;
  selectedJob: FlinkJobResponse | null;
  selectedJobId?: number;
  selectedOpsJobIds: number[];
  selectedOpsJobs: ExtendedFlinkJob[];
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
  groupOptions,
  hasJobs,
  isRunning,
  isSql,
  jobDescription,
  onCancel,
  onCancelJob,
  onChangeDraft,
  onClearPreview,
  onCollapsePreview,
  onCreateGroup,
  onCreateJob,
  onDeleteJob,
  onEditJob,
  onExpandPreview,
  onFormatSql,
  onKeywordChange,
  onOpsBatchCancel,
  onOpsBatchRun,
  onOpsBatchSavepoint,
  onOpsPageChange,
  onOpsPageSizeChange,
  onOpsSavepoint,
  onPreview,
  onPreviewResizeStart,
  onRun,
  onRunJob,
  onSave,
  onValidateSql,
  onSelectedOpsJobIdsChange,
  onSelectionModeChange,
  onSettingsResizeStart,
  onToggleSettings,
  onTriggerSavepoint,
  operatingJobIds,
  opsJobs,
  opsKeyword,
  opsLoading,
  opsPage,
  opsPageCount,
  opsPageSize,
  opsSelectionMode,
  opsTotal,
  previewData,
  previewHeight,
  previewLoading,
  rightPanelTab,
  saveDisabled,
  saving,
  selectedJob,
  selectedJobId,
  selectedOpsJobIds,
  selectedOpsJobs,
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
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!hasJobs ? (
        <section className="flex min-h-0 flex-1 items-center justify-center bg-zinc-50/60 p-8">
          <div className="flex max-w-md flex-col items-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm">
              <Folder className="h-7 w-7 text-slate-300" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">还没有作业</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">先创建一个 SQL 或 JAR 作业，再进入编辑器、预览结果和配置面板继续开发。</p>
            <div className="mt-6 flex items-center gap-2">
              <Button onClick={onCreateGroup} type="button">
                <FolderPlus className="h-4 w-4" />
                新建目录
              </Button>
              <Button onClick={onCreateJob} type="button" variant="primary">
                <Plus className="h-4 w-4" />
                新建作业
              </Button>
            </div>
          </div>
        </section>
      ) : viewMode === 'ops' ? (
        <JobOpsView
          clusterNameById={clusterNameById}
          clusterAddressById={clusterAddressById}
          jobs={opsJobs}
          keyword={opsKeyword}
          loading={opsLoading}
          operatingJobIds={operatingJobIds}
          onCancel={onCancelJob}
          onDelete={onDeleteJob}
          onEdit={onEditJob}
          onBatchCancel={onOpsBatchCancel}
          onBatchRun={onOpsBatchRun}
          onBatchSavepoint={onOpsBatchSavepoint}
          onKeywordChange={onKeywordChange}
          onRun={onRunJob}
          onSavepoint={onOpsSavepoint}
          onPageChange={onOpsPageChange}
          onPageSizeChange={onOpsPageSizeChange}
          page={opsPage}
          pageCount={opsPageCount}
          pageSize={opsPageSize}
          selectionMode={opsSelectionMode}
          selectedJobIds={selectedOpsJobIds}
          selectedJobId={selectedJobId}
          selectedJobs={selectedOpsJobs}
          onSelectedJobIdsChange={onSelectedOpsJobIdsChange}
          onSelectionModeChange={onSelectionModeChange}
          totalJobs={opsTotal}
        />
      ) : (
        <div
          className="grid min-h-0 flex-1 bg-zinc-50/60"
          style={{ gridTemplateColumns: settingsCollapsed ? 'minmax(0, 1fr) 56px' : `minmax(0, 1fr) 5px ${settingsWidth}px` }}
        >
          <section
            className="grid min-h-0 min-w-0 bg-white"
            style={{ gridTemplateRows: isSql && previewHeight >= 36 ? `minmax(0, 1fr) ${previewHeight}px` : 'minmax(0, 1fr)' }}
          >
            <div className="min-h-0 min-w-0">
              {isSql ? (
                <SqlEditor
                  content={draft.content ?? ''}
                  placeholders={sqlPlaceholders}
                  unresolvedPlaceholders={unresolvedSqlPlaceholders}
                  sqlSchema={sqlSchema}
                  onChange={(content: string) => onChangeDraft({ ...draft, content })}
                  onFormat={onFormatSql}
                  onQuery={onPreview}
                  onRun={onRun}
                  onSave={onSave}
                  onValidate={onValidateSql}
                  onCancel={onCancel}
                  queryDisabled={!selectedJob || previewLoading}
                  runDisabled={!selectedJob || saving}
                  saveDisabled={!selectedJob || saveDisabled}
                  validateDisabled={!selectedJob || validatingSql}
                  validating={validatingSql}
                  validationDiagnostic={sqlValidationDiagnostic}
                  cancelDisabled={cancelDisabled}
                  jobName={draft.jobName || '未命名作业'}
                  jobDescription={jobDescription || ''}
                  status={status}
                />
              ) : (
                <JarConfigPanel
                  draft={draft}
                  onChange={onChangeDraft}
                  onSave={onSave}
                  onRun={onRun}
                  onCancel={onCancel}
                  runDisabled={!selectedJob || saving}
                  saveDisabled={!selectedJob || saveDisabled}
                  cancelDisabled={cancelDisabled}
                  clusterName={draft.clusterId ? clusterNameById.get(draft.clusterId) : undefined}
                  status={status}
                />
              )}
            </div>
            {isSql && previewHeight >= 36 ? (
              <PreviewPanel
                data={previewData}
                loading={previewLoading}
                onClear={onClearPreview}
                onResizeStart={onPreviewResizeStart}
                onCollapse={onCollapsePreview}
                onExpand={onExpandPreview}
                isCollapsed={previewHeight <= 36}
              />
            ) : null}
          </section>

          {!settingsCollapsed ? (
            <Tooltip content="拖动调整配置面板宽度" side="left">
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="拖动调整配置面板宽度"
                onMouseDown={onSettingsResizeStart}
                className="group relative cursor-col-resize bg-slate-100 transition hover:bg-primary/20"
              >
                <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-slate-300 group-hover:bg-primary" />
              </div>
            </Tooltip>
          ) : null}

          <DevelopmentSettingsSidebar
            clusterAddress={selectedJob?.clusterId ? clusterAddressById.get(selectedJob.clusterId) : undefined}
            clusterList={clusterList}
            draft={draft}
            groupOptions={groupOptions}
            isRunning={isRunning}
            onChangeDraft={onChangeDraft}
            onToggle={onToggleSettings}
            onTriggerSavepoint={onTriggerSavepoint}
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
