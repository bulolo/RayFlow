'use client';

import { ConfirmModal, Field, Modal, Tooltip } from '@/components/ui';
import { useState } from 'react';
import { isK8sSessionJob } from '@/features/development/lib/execution-mode';
import type { JobResponse } from '@/shared/api';
import { DevelopmentContextMenus } from '@/features/development/components/development-context-menus';
import { DevelopmentJobSidebar } from '@/features/development/components/development-job-sidebar';
import { DevelopmentMainContent } from '@/features/development/components/development-main-content';
import { PublishVersionModal } from '@/features/development/components/publish-version-modal';
import { DevelopmentModals } from '@/features/development/components/development-modals';
import { JobTransferModals } from '@/features/development/components/job-transfer-modals';
import { LeftPanelTabs } from '@/features/development/components/panel-rails';
import { VariablesPanel } from '@/features/development/components/variables-panel';
import { PlayCircle } from 'lucide-react';
import { toast } from '@/lib/toast';

import { useDevelopmentWorkspaceController } from '../hooks/use-development-workspace-controller';

export function DevelopmentWorkspace(props: Parameters<typeof useDevelopmentWorkspaceController>[0]) {
  const [recoveryJob, setRecoveryJob] = useState<JobResponse | null>(null);
  const [recoveryJobId, setRecoveryJobId] = useState('');
  const [recovering, setRecovering] = useState(false);
  const {
    handleSaveCurrentJob,
    sidebarCollapsed,
    viewMode,
    sidebarWidth,
    leftPanelTab,
    setLeftPanelTab,
    setSidebarCollapsed,
    handleOpsSelectionModeChange,
    setOpsSelectionMode,
    setSelectedOpsJobIds,
    onViewModeChange,
    openCreateJob,
    handleRefreshJobs,
    toggleSidebar,
    opsSelectionMode,
    opsInitialLoading,
    opsRefreshing,
    developInitialLoading,
    developRefreshing,
    collapsedGroups,
    dragOverGroupKey,
    dragOverRoot,
    draggingGroupKey,
    draggingJobId,
    groupTree,
    legacyGroupCount,
    confirmLegacyGroupsImport,
    jobSearch,
    jobsSearchLoading,
    openCreateGroup,
    setDragOverGroupKey,
    setDraggingGroupKey,
    setDraggingJobId,
    setDragOverRoot,
    handleGroupDrop,
    handleRootDrop,
    openGroupContextMenu,
    openJobContextMenu,
    setJobSearch,
    jobTransfer,
    openJobTab,
    toggleGroup,
    selectedJobSummary,
    ungroupedJobs,
    sqlPlaceholders,
    deletingVariable,
    variablesLoading,
    handleCreateVariable,
    handleDeleteVariable,
    handleUpdateVariable,
    variableRows,
    startSidebarResize,
    cancelJob,
    clusterAddressById,
    clusterList,
    clusterNameById,
    draft,
    dirtyJobIds,
    groupOptions,
    hasJobs,
    isRunning,
    isSql,
    selectedJob,
    openJobs,
    handleCancel,
    handleCancelJob,
    handleDraftChange,
    setPreviewData,
    setPreviewHeight,
    handleDelete,
    handleEditJob,
    handleForceCancelJob,
    handleFormatSql,
    handleOpsJobNameSearchChange,
    handleOpsTagSearchChange,
    handleUpdateJobTags,
    handleBatchCancelJobs,
    handleBatchDeleteJobs,
    handleBatchPublishJobs,
    handleBatchRunJobs,
    openBatchSavepoint,
    setOpsPage,
    setOpsPageSize,
    handlePublishJob,
    handleRecoverRuntimeJob,
    openJobSavepoint,
    handleOpsSortChange,
    handleOpsFilterChange,
    handleOpsTypeFilterChange,
    handleOpsModeFilterChange,
    previewDialogRequestRef,
    previewDefaults,
    setPreviewParallelism,
    setPreviewTimeoutSeconds,
    setPreviewConfigOpen,
    selectedJobId,
    startVerticalResize,
    setSqlCheckOutputText,
    stopPreview,
    setPreviewTab,
    previewHeight,
    runWithOutput,
    handleRun,
    handleRunJob,
    handlePublish,
    publishDialog,
    publishSubmitting,
    closePublishDialog,
    confirmPublishVersion,
    handleCloseJobTab,
    handleCloseJobTabs,
    handleValidateSql,
    refetchAllJobs,
    startSettingsResize,
    toggleSettingsPanel,
    operatingJobIds,
    publishPending,
    opsRows,
    opsJobNameKeyword,
    opsTagKeyword,
    opsPage,
    opsPageCount,
    opsPageSize,
    opsSortField,
    opsSortOrder,
    opsFilterOptions,
    opsStatusFilter,
    opsK8sStatusFilterOptions,
    opsK8sStatusFilter,
    handleOpsK8sStatusFilterChange,
    opsTotal,
    opsTypeFilterOptions,
    opsTypeFilter,
    opsModeFilterOptions,
    opsModeFilter,
    opsTargetFilter,
    handleOpsTargetFilterChange,
    previewData,
    activePreviewJobIds,
    previewLoading,
    previewRunning,
    sqlCheckLoading,
    validatingSql,
    hasPreviewOutput,
    sqlCheckOutputText,
    previewOutputLoading,
    sqlPreviewOutputText,
    previewOutputText,
    previewTab,
    rightPanelTab,
    saving,
    selectedOpsJobIds,
    selectedOpsJobs,
    setRightPanelTab,
    settingsCollapsed,
    settingsWidth,
    sqlSchema,
    sqlValidationDiagnostic,
    unresolvedSqlPlaceholders,
    groupContextMenu,
    jobContextMenu,
    handleContextDelete,
    setJobContextMenu,
    setRenameJob,
    setRenameJobName,
    handleCreateJobInGroup,
    handleCreateSubGroup,
    handleDeleteGroup,
    handleOpenEditGroup,
    pendingCloseJobIds,
    setPendingCloseJobIds,
    closeJobTabsImmediately,
    previewConfigOpen,
    validPreviewParallelism,
    batchPreview,
    validPreviewTimeout,
    resetDraftOutput,
    handlePreview,
    previewParallelism,
    previewTimeoutSeconds,
    batchSavepointJobs,
    confirmDialog,
    setConfirmDialog,
    createGroupOpen,
    createOpen,
    deleteJob,
    editGroupName,
    editGroupOpen,
    editGroupParent,
    editingGroupPath,
    newGroupName,
    newGroupParent,
    newJob,
    renameJobName,
    renameJob,
    handleConfirmDialogOpenChange,
    handleConfirmSubmit,
    handleCreateGroup,
    handleCreate,
    handleEditGroup,
    setEditGroupName,
    handleEditGroupOpenChange,
    setEditGroupParent,
    setNewGroupName,
    setCreateGroupOpen,
    setNewGroupParent,
    setNewJob,
    setCreateOpen,
    renameJobMutation,
    handleRenameJob,
    closeSavepointDialog,
    handleTriggerSavepoint,
    setSavepointTarget,
    setRunJob,
    handleRunJobSubmit,
    handleRunPaimonTableStartupChange,
    handleRunPaimonStartupEnabledChange,
    handleRunSavepointPathChange,
    setStopJobs,
    handleStopJobSubmit,
    setStopWithSavepoint,
    runJob,
    runPaimonSourceTables,
    runPaimonStartupByTable,
    runPaimonSourcesLoading,
    runPaimonStartupEnabled,
    runSavepointPath,
    runSavepoints,
    runSavepointsLoading,
    runSubmitting,
    savepointJob,
    savepointTarget,
    stopJobs,
    stopWithSavepoint,
    submitPending,
    triggerSavepointPending,
    updatePending,
  } = useDevelopmentWorkspaceController(props);

  async function submitRecovery() {
    if (!recoveryJob || !recoveryJobId.trim() || recovering) return;
    setRecovering(true);
    try {
      if (await handleRecoverRuntimeJob(recoveryJob, recoveryJobId)) setRecoveryJob(null);
    } finally {
      setRecovering(false);
    }
  }
  return (
    <>
      <div className="flex min-h-[420px] flex-col items-center justify-center rounded-lg border border-dashed border-border-subtle bg-white px-6 py-12 text-center shadow-card lg:hidden">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <PlayCircle className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-bold text-slate-900">开发运维工作台需要更宽的屏幕</h2>
        <p className="mt-2 max-w-sm text-sm font-medium leading-6 text-muted-foreground">
          SQL 编辑器、作业树、运行配置和运维表格需要桌面布局。请在平板横屏或桌面浏览器中使用完整工作台。
        </p>
      </div>
      <div className="hidden h-[calc(100vh-112px)] min-h-[720px] overflow-hidden rounded-lg border border-border-subtle bg-white shadow-card lg:flex">
        <aside
          className="flex shrink-0 bg-zinc-50/60"
          style={{ width: sidebarCollapsed || viewMode === 'ops' ? 56 : sidebarWidth + 56 }}
        >
          <LeftPanelTabs
            activeTab={leftPanelTab}
            collapsed={sidebarCollapsed}
            onChange={(tab) => {
              setLeftPanelTab(tab);
              if (sidebarCollapsed) {
                setSidebarCollapsed(false);
              }
            }}
            onOpsSelectionModeChange={handleOpsSelectionModeChange}
            onModeChange={(mode) => {
              setOpsSelectionMode(false);
              setSelectedOpsJobIds([]);
              onViewModeChange(mode);
            }}
            onCreateJob={() => openCreateJob()}
            onRefresh={() => void handleRefreshJobs()}
            onToggle={toggleSidebar}
            opsSelectionMode={opsSelectionMode}
            refreshing={
              viewMode === 'ops'
                ? opsInitialLoading || opsRefreshing
                : developInitialLoading || developRefreshing
            }
            viewMode={viewMode}
          />
          {!sidebarCollapsed && viewMode === 'develop' && leftPanelTab === 'jobs' && (
            <DevelopmentJobSidebar
              collapsedGroups={collapsedGroups}
              dragOverGroupKey={dragOverGroupKey}
              dragOverRoot={dragOverRoot}
              draggingGroupKey={draggingGroupKey}
              draggingJobId={draggingJobId}
              groupTree={groupTree}
              legacyGroupCount={legacyGroupCount}
              onImportLegacyGroups={confirmLegacyGroupsImport}
              isRefreshing={developRefreshing}
              jobSearch={jobSearch}
              loading={developInitialLoading || jobsSearchLoading}
              onCreateGroup={() => openCreateGroup()}
              onCreateJob={() => openCreateJob()}
              onDragLeaveGroup={(groupKey) => {
                setDragOverGroupKey((prev) => (prev === groupKey ? null : prev));
              }}
              onDragOverGroup={(groupKey) => {
                if (draggingJobId || draggingGroupKey) setDragOverGroupKey(groupKey);
              }}
              onDragStartGroup={(event, groupKey) => {
                setDraggingGroupKey(groupKey);
                setDraggingJobId(null);
                setDragOverGroupKey(null);
                setDragOverRoot(false);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('application/x-rayflow-group', groupKey);
              }}
              onDropGroup={handleGroupDrop}
              onDropRoot={handleRootDrop}
              onGroupContextMenu={openGroupContextMenu}
              onJobContextMenu={openJobContextMenu}
              onJobSearchChange={setJobSearch}
              onImportJobs={jobTransfer.openImport}
              onRefresh={() => void handleRefreshJobs()}
              onRootDragOver={() => {
                if (draggingJobId || draggingGroupKey) {
                  setDragOverGroupKey(null);
                  setDragOverRoot(true);
                }
              }}
              onRootDragLeave={(event) => {
                event.stopPropagation();
                const related = event.relatedTarget as Node | null;
                if (!related || !event.currentTarget.contains(related)) {
                  setDragOverRoot(false);
                }
              }}
              onSelectJob={(job) => job.id && openJobTab(job.id)}
              onToggleGroup={toggleGroup}
              selectedJobId={selectedJobSummary?.id}
              setDraggingGroupKey={setDraggingGroupKey}
              setDraggingJobId={setDraggingJobId}
              setDragOverGroupKey={setDragOverGroupKey}
              setDragOverRoot={setDragOverRoot}
              ungroupedJobs={ungroupedJobs}
            />
          )}
          {!sidebarCollapsed && viewMode === 'develop' && leftPanelTab === 'variables' && (
            <div className="flex min-w-0 flex-1 flex-col">
              <VariablesPanel
                currentPlaceholders={sqlPlaceholders}
                deleting={deletingVariable}
                isLoading={variablesLoading}
                onCreate={handleCreateVariable}
                onDelete={handleDeleteVariable}
                onOpenJob={openJobTab}
                onUpdate={handleUpdateVariable}
                variables={variableRows}
              />
            </div>
          )}
        </aside>
        {!sidebarCollapsed && viewMode === 'develop' && (
          <Tooltip content="拖动调整作业导航宽度" side="right" className="w-2 shrink-0 self-stretch">
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整作业导航宽度"
              onMouseDown={startSidebarResize}
              className="h-full w-full cursor-col-resize bg-zinc-100 transition hover:bg-primary/20"
            />
          </Tooltip>
        )}

        <DevelopmentMainContent
          cancelDisabled={cancelJob.isPending}
          clusterAddressById={clusterAddressById}
          clusterList={clusterList}
          clusterNameById={clusterNameById}
          draft={draft}
          dirtyJobIds={dirtyJobIds}
          groupOptions={groupOptions}
          hasJobs={hasJobs}
          initialLoading={developInitialLoading}
          isRunning={isRunning}
          isSql={isSql}
          jobDescription={draft.description || selectedJob?.description || ''}
          openJobs={openJobs}
          onCancel={handleCancel}
          onCancelJob={handleCancelJob}
          onChangeDraft={handleDraftChange}
          onClearPreview={() => setPreviewData(null)}
          onCollapsePreview={() => setPreviewHeight(36)}
          onCreateGroup={() => openCreateGroup()}
          onCreateJob={() => openCreateJob()}
          onCopyJob={jobTransfer.openCopy}
          onDeleteJob={handleDelete}
          onEditJob={(job) => handleEditJob(job, onViewModeChange)}
          onForceCancelJob={handleForceCancelJob}
          onExpandPreview={() => setPreviewHeight(224)}
          onFormatSql={handleFormatSql}
          onJobNameKeywordChange={handleOpsJobNameSearchChange}
          onTagKeywordChange={handleOpsTagSearchChange}
          onUpdateJobTags={handleUpdateJobTags}
          onOpsBatchCancel={handleBatchCancelJobs}
          onOpsBatchDelete={handleBatchDeleteJobs}
          onOpsBatchExport={(rows) => void jobTransfer.exportJobs(rows)}
          onOpsBatchPublish={handleBatchPublishJobs}
          onOpsBatchRun={handleBatchRunJobs}
          onOpsBatchSavepoint={openBatchSavepoint}
          onOpsPageChange={(nextPage) => {
            setSelectedOpsJobIds([]);
            setOpsPage(nextPage);
          }}
          onOpsPageSizeChange={(nextSize) => {
            setSelectedOpsJobIds([]);
            setOpsPage(1);
            setOpsPageSize(nextSize);
          }}
          onOpsPublish={handlePublishJob}
          onOpsRecoverRuntime={(job) => {
            if (isK8sSessionJob(job)) {
              setRecoveryJobId('');
              setRecoveryJob(job);
            } else {
              void handleRecoverRuntimeJob(job);
            }
          }}
          onOpsSavepoint={openJobSavepoint}
          onOpsSortChange={handleOpsSortChange}
          onOpsStatusFilterChange={handleOpsFilterChange}
          onOpsTypeFilterChange={handleOpsTypeFilterChange}
          onOpsModeFilterChange={handleOpsModeFilterChange}
          onPreview={async () => {
            const dialogRequest = ++previewDialogRequestRef.current;
            const result = await previewDefaults.refetch();
            if (dialogRequest !== previewDialogRequestRef.current) return;
            if (result.isError) {
              toast.error('读取预览默认设置失败，请重试');
              return;
            }
            setPreviewParallelism(String(result.data?.previewParallelism ?? 1));
            setPreviewTimeoutSeconds(String(result.data?.previewTimeoutSeconds ?? 60));
            setPreviewConfigOpen({ jobId: selectedJobId });
          }}
          onPreviewResizeStart={startVerticalResize}
          onRun={async () => {
            const runDraft = async () => {
              setSqlCheckOutputText('');
              if (!(await stopPreview())) return;
              setPreviewData(null);
              setPreviewTab('output');
              if (previewHeight < 140) setPreviewHeight(224);
              await runWithOutput(handleRun);
            };
            if (draft.jobType === 'DB_SQL' && draft.starrocksStatementType === 'COMMAND') {
              setConfirmDialog({
                title: '确认执行 StarRocks 数据变更',
                description: '当前 SQL 会直接连接 StarRocks 并执行真实的数据变更。请确认目标连接、SQL 和影响范围后继续。',
                submitLabel: '确认执行变更',
                onConfirm: async () => {
                  setConfirmDialog(null);
                  await runDraft();
                },
              });
              return;
            }
            if (draft.jobType === 'DB_SQL' && draft.starrocksStatementType === 'PROCEDURE') {
              setConfirmDialog({
                title: '确认调用 SQL Server 存储过程',
                description: '此调用会执行存储过程中的数据库操作。请确认目标 SQL Server 数据源、过程名称和当前数据范围后继续。',
                submitLabel: '确认调用',
                onConfirm: async () => { setConfirmDialog(null); await runDraft(); },
              });
              return;
            }
            await runDraft();
          }}
          onRunJob={handleRunJob}
          onPublish={handlePublish}
          onSave={handleSaveCurrentJob}
          onCloseJobTab={handleCloseJobTab}
          onCloseJobTabs={handleCloseJobTabs}
          onSelectJobTab={openJobTab}
          onValidateSql={handleValidateSql}
          onVersionsChanged={async () => {
            await refetchAllJobs();
          }}
          onSelectedOpsJobIdsChange={setSelectedOpsJobIds}
          onSelectionModeChange={handleOpsSelectionModeChange}
          onSettingsResizeStart={startSettingsResize}
          onToggleSettings={toggleSettingsPanel}
          onTriggerSavepoint={() => selectedJob && openJobSavepoint(selectedJob)}
          operatingJobIds={operatingJobIds}
          publishPending={publishPending}
          opsJobs={opsRows}
          opsJobNameKeyword={opsJobNameKeyword}
          opsTagKeyword={opsTagKeyword}
          opsLoading={opsInitialLoading || opsRefreshing}
          opsPage={opsPage}
          opsPageCount={opsPageCount}
          opsPageSize={opsPageSize}
          opsSelectionMode={opsSelectionMode}
          opsSortField={opsSortField}
          opsSortOrder={opsSortOrder}
          opsStatusFilterOptions={opsFilterOptions}
          opsStatusFilterValue={opsStatusFilter}
          opsK8sStatusFilterOptions={opsK8sStatusFilterOptions}
          opsK8sStatusFilterValue={opsK8sStatusFilter}
          onK8sStatusFilterChange={handleOpsK8sStatusFilterChange}
          opsTotal={opsTotal}
          opsTypeFilterOptions={opsTypeFilterOptions}
          opsTypeFilterValue={opsTypeFilter}
          opsModeFilterOptions={opsModeFilterOptions}
          opsModeFilterValue={opsModeFilter}
          onOpsTargetFilterChange={handleOpsTargetFilterChange}
          opsTargetFilterValue={opsTargetFilter}
          previewData={previewData}
          activePreviewJobIds={activePreviewJobIds}
          previewHeight={previewHeight}
          previewLoading={previewLoading}
          previewRunning={previewRunning}
          onStopPreview={() => void stopPreview()}
          previewOutputLoading={
            sqlCheckLoading ||
            validatingSql ||
            (!hasPreviewOutput && !sqlCheckOutputText && previewOutputLoading)
          }
          previewOutputText={
            sqlCheckOutputText || (hasPreviewOutput ? sqlPreviewOutputText : previewOutputText)
          }
          previewTab={previewTab}
          rightPanelTab={rightPanelTab}
          saveDisabled={!selectedJob || saving}
          saving={saving}
          selectedJob={selectedJob}
          selectedJobId={selectedJobSummary?.id}
          selectedOpsJobIds={selectedOpsJobIds}
          selectedOpsJobs={selectedOpsJobs}
          setPreviewTab={setPreviewTab}
          setRightPanelTab={setRightPanelTab}
          settingsCollapsed={settingsCollapsed}
          settingsWidth={settingsWidth}
          sqlPlaceholders={sqlPlaceholders}
          sqlSchema={sqlSchema}
          sqlValidationDiagnostic={sqlValidationDiagnostic}
          status={selectedJob?.status}
          unresolvedSqlPlaceholders={unresolvedSqlPlaceholders}
          validatingSql={validatingSql}
          viewMode={viewMode}
        />
      </div>

      {publishDialog ? (
        <PublishVersionModal
          jobNames={publishDialog.jobNames}
          submitting={publishSubmitting}
          onClose={closePublishDialog}
          onConfirm={confirmPublishVersion}
        />
      ) : null}

      <DevelopmentContextMenus
        groupContextMenu={groupContextMenu}
        jobContextMenu={jobContextMenu}
        onContextDelete={handleContextDelete}
        onCopyJob={() => {
          if (!jobContextMenu) return;
          const job = jobContextMenu.job;
          setJobContextMenu(null);
          jobTransfer.openCopy(job);
        }}
        onExportJob={() => {
          if (!jobContextMenu) return;
          const job = jobContextMenu.job;
          setJobContextMenu(null);
          void jobTransfer.exportJobs([job]);
        }}
        onRenameJob={() => {
          if (!jobContextMenu) return;
          setRenameJob(jobContextMenu.job);
          setRenameJobName(jobContextMenu.job.jobName ?? '');
          setJobContextMenu(null);
        }}
        onCreateJobInGroup={handleCreateJobInGroup}
        onCreateSubGroup={handleCreateSubGroup}
        onDeleteGroup={handleDeleteGroup}
        onOpenEditGroup={handleOpenEditGroup}
      />

      <JobTransferModals
        clusterList={jobTransfer.clusterList}
        copyDraft={jobTransfer.copyDraft}
        copyOpen={jobTransfer.copyOpen}
        copyPending={jobTransfer.copyPending}
        copySource={jobTransfer.copySource}
        importError={jobTransfer.importError}
        importFileName={jobTransfer.importFileName}
        importSourceDocument={jobTransfer.importSourceDocument}
        importGroupMode={jobTransfer.importGroupMode}
        groupOptions={groupOptions}
        importOpen={jobTransfer.importOpen}
        importPending={jobTransfer.importPending}
        importAlertMappings={jobTransfer.importAlertMappings}
        importAlertNames={jobTransfer.importAlertNames}
        importRuntimeMappings={jobTransfer.importRuntimeMappings}
        importRuntimeNames={jobTransfer.importRuntimeNames}
        importDatabaseMappings={jobTransfer.importDatabaseMappings}
        importDatabaseReferences={jobTransfer.importDatabaseReferences}
        importServerMappings={jobTransfer.importServerMappings}
        importServerNames={jobTransfer.importServerNames}
        serverConnections={jobTransfer.serverConnections}
        databaseConnections={jobTransfer.databaseConnections}
        importTargetGroup={jobTransfer.importTargetGroup}
        importValidation={jobTransfer.importValidation}
        notificationChannels={jobTransfer.alertChannels}
        onCopyDraftChange={jobTransfer.setCopyDraft}
        onCopyOpenChange={jobTransfer.setCopyOpen}
        onCopySubmit={jobTransfer.submitCopy}
        onImportFile={jobTransfer.selectImportFile}
        onImportGroupModeChange={jobTransfer.setImportGroupMode}
        onImportAlertMappingChange={jobTransfer.setImportAlertMapping}
        onImportOpenChange={jobTransfer.setImportOpen}
        onImportRuntimeMappingChange={jobTransfer.setImportRuntimeMapping}
        onImportDatabaseMappingChange={jobTransfer.setImportDatabaseMapping}
        onImportServerMappingChange={jobTransfer.setImportServerMapping}
        onImportSubmit={jobTransfer.submitImport}
        onImportTargetGroupChange={jobTransfer.setImportTargetGroup}
        validateImportPending={jobTransfer.validateImportPending}
      />

      <ConfirmModal
        confirmLabel="放弃修改并关闭"
        description={
          pendingCloseJobIds.length > 1
            ? '要关闭的 tab 中有未保存修改，关闭后这些修改不会保留。'
            : '当前 tab 有未保存修改，关闭后这些修改不会保留。'
        }
        onClose={() => setPendingCloseJobIds([])}
        onConfirm={async () => {
          if (pendingCloseJobIds.length > 0) {
            await closeJobTabsImmediately(pendingCloseJobIds);
          }
          setPendingCloseJobIds([]);
        }}
        open={pendingCloseJobIds.length > 0}
        title="关闭未保存作业"
        tone="danger"
      />

      <Modal
        open={previewConfigOpen !== null && previewConfigOpen.jobId === selectedJobId}
        onOpenChange={(open) => {
          if (!open) setPreviewConfigOpen(null);
        }}
        title="调试预览"
        size="sm"
        submitLabel="开始预览"
        submitDisabled={!validPreviewParallelism || (batchPreview && !validPreviewTimeout)}
        onSubmit={() => {
          if (!validPreviewParallelism || (batchPreview && !validPreviewTimeout)) return;
          setPreviewConfigOpen(null);
          setSqlCheckOutputText('');
          resetDraftOutput();
          setPreviewTab('result');
          void handlePreview(
            previewHeight,
            Number(previewParallelism),
            batchPreview ? Number(previewTimeoutSeconds) : undefined,
          );
        }}
      >
        <Field
          label="预览并行度"
          type="number"
          min={1}
          max={1024}
          step={1}
          value={previewParallelism}
          onChange={(event) => setPreviewParallelism(event.target.value)}
          error={validPreviewParallelism ? undefined : '请输入 1～1024 的整数'}
          autoFocus
        />
        {batchPreview && (
          <div className="mt-4">
            <Field
              label="预览超时（秒）"
              type="number"
              min={1}
              max={1800}
              step={1}
              value={previewTimeoutSeconds}
              onChange={(event) => setPreviewTimeoutSeconds(event.target.value)}
              error={validPreviewTimeout ? undefined : '请输入 1～1800 的整数'}
              hint="等待结果的最长时间，超时后自动取消预览。"
            />
          </div>
        )}
      </Modal>

      <Modal
        open={recoveryJob !== null}
        title="恢复运行实例"
        description={recoveryJob?.jobName}
        size="sm"
        submitLabel="恢复"
        closeDisabled={recovering}
        submitLoading={recovering}
        submitDisabled={!recoveryJobId.trim()}
        onOpenChange={(open) => { if (!open) setRecoveryJob(null); }}
        onSubmit={submitRecovery}
      >
        <Field
          autoFocus
          label="Flink Job ID"
          hint="输入要重新绑定的运行实例 ID"
          value={recoveryJobId}
          onChange={(event) => setRecoveryJobId(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submitRecovery();
            }
          }}
        />
      </Modal>

      <DevelopmentModals
        batchSavepointJobs={batchSavepointJobs}
        cancelDeletePending={cancelJob.isPending}
        clusterList={clusterList}
        confirmDialog={confirmDialog}
        createGroupOpen={createGroupOpen}
        createOpen={createOpen}
        deletePending={deleteJob.isPending}
        editGroupName={editGroupName}
        editGroupOpen={editGroupOpen}
        editGroupParent={editGroupParent}
        editingGroupPath={editingGroupPath}
        groupOptions={groupOptions}
        newGroupName={newGroupName}
        newGroupParent={newGroupParent}
        newJob={newJob}
        renameJobName={renameJobName}
        renameJobOpen={Boolean(renameJob)}
        onConfirmDialogOpenChange={handleConfirmDialogOpenChange}
        onConfirmDialogSubmit={handleConfirmSubmit}
        onCreateGroup={handleCreateGroup}
        onCreateJob={handleCreate}
        onEditGroup={handleEditGroup}
        onEditGroupNameChange={setEditGroupName}
        onEditGroupOpenChange={handleEditGroupOpenChange}
        onEditGroupParentChange={setEditGroupParent}
        onNewGroupNameChange={setNewGroupName}
        onNewGroupOpenChange={setCreateGroupOpen}
        onNewGroupParentChange={setNewGroupParent}
        onNewJobChange={setNewJob}
        onNewJobOpenChange={setCreateOpen}
        onRenameJobNameChange={setRenameJobName}
        onRenameJobOpenChange={(open) => {
          if (!open && !renameJobMutation.isPending) setRenameJob(null);
        }}
        onRenameJobSubmit={() => void handleRenameJob()}
        onSavepointOpenChange={(open) => {
          if (!open) {
            closeSavepointDialog();
          }
        }}
        onSavepointSubmit={handleTriggerSavepoint}
        onSavepointTargetChange={setSavepointTarget}
        onRunJobOpenChange={(open) => {
          if (!open) setRunJob(null);
        }}
        onRunJobSubmit={handleRunJobSubmit}
        onRunPaimonTableStartupChange={handleRunPaimonTableStartupChange}
        onRunPaimonStartupEnabledChange={handleRunPaimonStartupEnabledChange}
        onRunSavepointPathChange={handleRunSavepointPathChange}
        onStopJobOpenChange={(open) => {
          if (!open) setStopJobs([]);
        }}
        onStopJobSubmit={handleStopJobSubmit}
        onStopWithSavepointChange={setStopWithSavepoint}
        runJob={runJob}
        runPaimonSourceTables={runPaimonSourceTables}
        runPaimonStartupByTable={runPaimonStartupByTable}
        runPaimonSourcesLoading={runPaimonSourcesLoading}
        runPaimonStartupEnabled={runPaimonStartupEnabled}
        runSavepointPath={runSavepointPath}
        runSavepoints={runSavepoints}
        runSavepointsLoading={runSavepointsLoading}
        runSubmitting={runSubmitting}
        savepointJob={savepointJob}
        savepointTarget={savepointTarget}
        stopJobs={stopJobs}
        stopWithSavepoint={stopWithSavepoint}
        submitPending={submitPending}
        triggerSavepointPending={triggerSavepointPending}
        updatePending={updatePending || renameJobMutation.isPending}
      />
    </>
  );
}
