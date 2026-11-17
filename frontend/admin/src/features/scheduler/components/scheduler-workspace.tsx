'use client';

import { Button, ConfirmModal, Modal, Textarea, Tooltip } from '@/components/ui';
import { FloatingMenu } from '@/components/ui/floating-menu';
import {
  CreateWorkflowModal,
  NodeConfigModal,
  WorkflowConfigModal,
} from '@/features/scheduler/components/scheduler-config-modals';
import { SchedulerExecutionLogsModal } from '@/features/scheduler/components/scheduler-execution-logs-modal';
import { DeleteWorkflowModal } from '@/features/scheduler/components/scheduler-feedback';
import {
  HistoryVersionsModal,
  SaveVersionModal,
} from '@/features/scheduler/components/scheduler-history-modals';
import { WorkflowDesignerView } from '@/features/scheduler/components/scheduler-workflow-designer-view';
import { useSchedulerWorkflowTransfer } from '../hooks/use-scheduler-workflow-transfer';
import { WorkflowListView, WorkflowSettingsMenu } from '@/features/scheduler/components/scheduler-workflow-list-view';
import type { WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';
import {
  Calendar,
  ChevronDown,
  History,
  Play,
  RefreshCw,
  Rocket,
  Save,
  Terminal,
  X,
} from 'lucide-react';

import { useSchedulerWorkspaceController } from '../hooks/use-scheduler-workspace-controller';
import { useState } from 'react';

export function SchedulerWorkspace() {
  const [cancelReasonOpen, setCancelReasonOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [openingPublishWorkflowId, setOpeningPublishWorkflowId] = useState<number | null>(null);
  const {
    autoLayoutWorkflow,
    viewMode,
    selectedWorkflow,
    draftBaselineReady,
    hasUnsavedDraftChanges,
    hasUnpublishedDraftChanges,
    leaveDesigner,
    isRunning,
    setHistoryModalOpen,
    setWorkflowToConfig,
    setWorkflowConfigModalOpen,
    cancelRunningWorkflow,
    runningExecutionId,
    cancelExecutionMutation,
    openWorkflowExecutionLogs,
    runMenuTriggerRef,
    setRunMenuOpen,
    runWorkflowMutation,
    runMenuOpen,
    runDraftWorkflow,
    runPublishedWorkflow,
    saveCurrentDefinition,
    updateDefinitionMutation,
    handleSaveClick,
    showPublishAttention,
    channelsList,
    workflowAlertFilter,
    workflowExecutionFilter,
    workflowsLoading,
    handleWorkflowAlertFilterChange,
    handleClearWorkflowFilters,
    handleOpenCreateModal,
    handleRequestDelete,
    openWorkflowDesignerById,
    handleWorkflowExecutionFilterChange,
    setWorkflowPage,
    handleRefreshWorkflows,
    setPlatformOpen,
    handleOpenScheduleConfig,
    handleOpenRuntimeConfig,
    runWorkflowFromList,
    runningWorkflowId,
    workflowsRefreshing,
    handleWorkflowSearchChange,
    handleWorkflowSortChange,
    handleWorkflowStatusFilterChange,
    handleToggleWorkflowStatus,
    workflowPage,
    workflowPageCount,
    workflowPageSize,
    workflowRows,
    workflowKeyword,
    handleWorkflowPageSizeChange,
    workflowSortField,
    workflowSortOrder,
    workflowStatusFilter,
    workflowTotal,
    workflowsError,
    workflowsLicenseError,
    atomicJobs,
    canvasRef,
    connectingFromId,
    runConsoleOpen,
    runLogs,
    designerEdges,
    designerNodes,
    jobKeyword,
    flinkJobsQuery,
    handleAnchorClick,
    setConnectingFromId,
    handleCanvasDrop,
    setRunLogs,
    setRunConsoleOpen,
    setDesignerEdges,
    showToast,
    setDesignerNodes,
    handleDragStartFromPool,
    setJobKeyword,
    setNodeJobKeyword,
    setDebouncedNodeJobKeyword,
    setNodeToConfig,
    atomicJobById,
    setNodeConfigModalOpen,
    handleNodeMouseDown,
    toggleEdgeStrategy,
    deleteConfirmOpen,
    workflowToDelete,
    setDeleteConfirmOpen,
    setWorkflowToDelete,
    handleConfirmDeleteWorkflow,
    nodeModalJobs,
    nodeJobKeyword,
    nodeFlinkJobsQuery,
    nodeConfigModalOpen,
    nodeToConfig,
    saveNodeConfig,
    historyModalOpen,
    workflowVersions,
    setPendingRollbackSnapshot,
    setPendingDesignerNavigation,
    pendingDesignerNavigation,
    replaceSchedulerUrl,
    resetDesignerState,
    pendingRollbackSnapshot,
    rollbackVersionId,
    handleRollbackVersion,
    saveRemarkModalOpen,
    versionRemark,
    setVersionRemark,
    setSaveRemarkModalOpen,
    handleConfirmSaveVersion,
    setDraftChangedSincePublish,
    workflowConfigMode,
    workflowConfigModalOpen,
    workflowToConfig,
    saveWorkflowConfig,
    createModalOpen,
    creatingWorkflow,
    workflowToCopy,
    handleOpenCopyModal,
    newWorkflowName,
    newWorkflowDesc,
    newWorkflowTags,
    setCreateModalOpen,
    handleConfirmCreateWorkflow,
    setNewWorkflowName,
    setNewWorkflowDesc,
    setNewWorkflowTags,
    executionLogsOpen,
    executionLogsWorkflow,
    executionRows,
    selectedExecutionId,
    executionLogRows,
    executionNodeRows,
    executionLogsLoading,
    executionDetailsLoading,
    executionDetailsError,
    closeExecutionLogs,
    loadExecutionDetails,
  } = useSchedulerWorkspaceController();
  const transfer = useSchedulerWorkflowTransfer(showToast, (name) => {
    handleClearWorkflowFilters();
    handleWorkflowSearchChange(name);
  });

  return (
    <main
      className={`${viewMode === 'designer' ? 'flex h-[calc(100vh-4rem)] min-h-0 flex-col overflow-hidden' : 'min-h-0 overflow-y-auto'} px-6 py-5 lg:px-8 animate-in fade-in-50 duration-200`}
    >
      <div
        className={`${viewMode === 'designer' ? 'mb-3 shrink-0 pb-3' : 'mb-6 pb-4'} flex flex-col gap-4 border-b border-border`}
      >
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <Calendar className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">任务调度</h1>
          </div>
          <p className={`${viewMode === 'designer' ? 'hidden' : 'mt-1.5'} text-sm text-muted-foreground`}>
            以开发与运维中的作业为节点，支持 Flink SQL、Flink JAR、StarRocks SQL 和 Shell 作业编排；发布或运行工作流前需确保对应作业已有发布版本。
          </p>
        </div>

        {viewMode === 'designer' && selectedWorkflow && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-white px-3 py-2 shadow-sm">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
                <span>当前编排</span>
                {draftBaselineReady ? (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${hasUnsavedDraftChanges ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-100' : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100'}`}
                  >
                    {hasUnsavedDraftChanges
                      ? '未保存'
                      : !selectedWorkflow.latestVersion?.trim()
                        ? '未发布'
                        : hasUnpublishedDraftChanges
                          ? '待发布'
                          : '已发布'}
                  </span>
                ) : null}
              </div>
              <div className="truncate text-sm font-bold text-slate-900">{selectedWorkflow.name}</div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                onClick={leaveDesigner}
                variant="secondary"
                size="sm"
                title={isRunning ? '返回列表（后台运行不会被取消）' : '返回工作流列表'}
              >
                返回列表
              </Button>
              <Button
                onClick={() => setHistoryModalOpen(true)}
                variant="secondary"
                size="sm"
                className="active:scale-95 transition-all"
                title={isRunning ? '查看历史版本（运行中仅允许查看，不可回滚）' : '查看历史版本'}
              >
                <History className="h-3.5 w-3.5" />
                历史版本
              </Button>
              <WorkflowSettingsMenu
                workflow={selectedWorkflow}
                onScheduleOpen={handleOpenScheduleConfig}
                onRuntimeOpen={handleOpenRuntimeConfig}
                runtimeDisabled={isRunning}
              />
              <Button
                onClick={() => setCancelReasonOpen(true)}
                variant="secondary"
                size="sm"
                className="border-rose-200 text-rose-600 hover:bg-rose-50 active:scale-95 transition-all"
                disabled={!runningExecutionId || cancelExecutionMutation.isPending}
              >
                <X className="h-3.5 w-3.5" />
                取消运行
              </Button>
              <div className="relative">
                <Button
                  onClick={(event) => {
                    if (isRunning && runningExecutionId) {
                      void openWorkflowExecutionLogs(selectedWorkflow, runningExecutionId);
                      return;
                    }
                    runMenuTriggerRef.current = event.currentTarget;
                    setRunMenuOpen((open) => !open);
                  }}
                  disabled={runWorkflowMutation.isPending}
                  size="sm"
                  className="bg-amber-600 border-amber-700 text-white hover:bg-amber-500 active:scale-95 transition-all disabled:opacity-50"
                  title={isRunning && runningExecutionId ? '查看当前运行实例日志' : '选择运行草稿或发布版本'}
                  aria-expanded={runMenuOpen}
                >
                  {runWorkflowMutation.isPending ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : isRunning ? (
                    <Terminal className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {runWorkflowMutation.isPending ? '提交中' : isRunning ? '查看运行' : '运行'}
                  {!isRunning ? <ChevronDown className="h-3.5 w-3.5" /> : null}
                </Button>
                <FloatingMenu
                  align="end"
                  className="overflow-hidden p-1"
                  onClose={() => setRunMenuOpen(false)}
                  open={runMenuOpen && !isRunning}
                  triggerRef={runMenuTriggerRef}
                  width={176}
                >
                  <Tooltip asChild content="保存当前编排后按草稿运行">
                    <button
                      type="button"
                      onClick={() => void runDraftWorkflow()}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-amber-50 hover:text-amber-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      运行草稿
                    </button>
                  </Tooltip>
                  <Tooltip
                    asChild
                    content={
                      selectedWorkflow.latestVersion
                        ? `运行最新发布版本 ${selectedWorkflow.latestVersion}`
                        : '运行最新发布版本'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => void runPublishedWorkflow()}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-primary"
                    >
                      <Rocket className="h-3.5 w-3.5" />
                      运行发布版本
                    </button>
                  </Tooltip>
                </FloatingMenu>
              </div>
              <Button
                onClick={() => {
                  if (selectedWorkflow) void openWorkflowExecutionLogs(selectedWorkflow);
                }}
                variant="secondary"
                size="sm"
                className="active:scale-95 transition-all"
              >
                <Terminal className="h-3.5 w-3.5" />
                运行日志
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="active:scale-95 transition-all"
                onClick={() => void saveCurrentDefinition()}
                disabled={isRunning || updateDefinitionMutation.isPending || !hasUnsavedDraftChanges}
                title={hasUnsavedDraftChanges ? '保存当前草稿改动' : '当前草稿没有未保存改动'}
              >
                <Save className="h-3.5 w-3.5" />
                {updateDefinitionMutation.isPending
                  ? '保存中'
                  : hasUnsavedDraftChanges
                    ? '保存草稿'
                    : '已保存'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="relative active:scale-95 transition-all"
                onClick={async () => {
                  const saved = await saveCurrentDefinition();
                  if (saved) handleSaveClick();
                }}
                disabled={isRunning || updateDefinitionMutation.isPending}
                title={hasUnpublishedDraftChanges ? '发布版本：当前草稿与最新发布版本不一致' : '发布版本'}
              >
                <span className="relative inline-flex">
                  <Rocket className="h-3.5 w-3.5" />
                  {showPublishAttention ? (
                    <span
                      aria-hidden="true"
                      className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white"
                    />
                  ) : null}
                </span>
                发布版本
              </Button>
            </div>
          </div>
        )}
      </div>

      {viewMode === 'workflows' ? (
        <WorkflowListView
            channelsList={channelsList}
          alertFilter={workflowAlertFilter}
          executionFilter={workflowExecutionFilter}
          loading={workflowsLoading}
          onAlertFilterChange={handleWorkflowAlertFilterChange}
          onClearFilters={handleClearWorkflowFilters}
          onCreate={handleOpenCreateModal}
          onCopy={handleOpenCopyModal}
          onImport={transfer.openImport}
          onExport={transfer.exportWorkflow}
          onDelete={handleRequestDelete}
          onDesignerOpen={(workflow) => {
            void openWorkflowDesignerById(workflow.id, workflow);
          }}
          onExecutionFilterChange={handleWorkflowExecutionFilterChange}
          onLogsOpen={(workflow) => {
            void openWorkflowExecutionLogs(workflow);
          }}
          onPageChange={setWorkflowPage}
          onCancelRun={() => setCancelReasonOpen(true)}
          onRefresh={() => void handleRefreshWorkflows()}
          onOpenPlatformSettings={() => setPlatformOpen(true)}
          onScheduleOpen={handleOpenScheduleConfig}
          onRuntimeOpen={handleOpenRuntimeConfig}
          onRun={runWorkflowFromList}
          onPublish={async (workflow) => {
            setOpeningPublishWorkflowId(workflow.id);
            try {
              const loadedWorkflow = await openWorkflowDesignerById(workflow.id, workflow);
              if (loadedWorkflow) handleSaveClick();
            } finally {
              setOpeningPublishWorkflowId(null);
            }
          }}
          openingPublishWorkflowId={openingPublishWorkflowId}
          runningWorkflowId={runningWorkflowId}
          refreshing={workflowsRefreshing}
          onSearchChange={handleWorkflowSearchChange}
          onSortChange={handleWorkflowSortChange}
          onStatusFilterChange={handleWorkflowStatusFilterChange}
          onToggleStatus={handleToggleWorkflowStatus}
          page={workflowPage}
          pageCount={workflowPageCount}
          pageSize={workflowPageSize}
          rows={workflowRows}
          searchValue={workflowKeyword}
          setPageSize={handleWorkflowPageSizeChange}
          sortField={workflowSortField}
          sortOrder={workflowSortOrder}
          statusFilter={workflowStatusFilter}
          total={workflowTotal}
          workflowsError={workflowsError}
          workflowsLicenseError={workflowsLicenseError}
        />
      ) : null}

      {viewMode === 'designer' && selectedWorkflow ? (
        <div className="min-h-0 flex-1">
          <WorkflowDesignerView
            atomicJobs={atomicJobs}
            canvasRef={canvasRef}
            connectingFromId={connectingFromId}
            runConsoleOpen={runConsoleOpen}
            runLogs={runLogs}
            designerEdges={designerEdges}
            designerNodes={designerNodes}
            jobKeyword={jobKeyword}
            jobsLoading={flinkJobsQuery.isFetching}
            isRunning={isRunning}
            onAnchorClick={handleAnchorClick}
            onCanvasClick={() => setConnectingFromId(null)}
            onCanvasDrop={handleCanvasDrop}
            onClearLogs={() => setRunLogs([])}
            onCloseConsole={() => {
              setRunConsoleOpen(false);
            }}
            onDeleteEdge={(edge) => {
              setDesignerEdges((prev) =>
                prev.filter((item) => !(item.from === edge.from && item.to === edge.to)),
              );
              showToast('已成功断开任务依赖');
            }}
            onDeleteNode={(nodeId) => {
              setDesignerNodes((prev) => prev.filter((node) => node.id !== nodeId));
              setDesignerEdges((prev) => prev.filter((edge) => edge.from !== nodeId && edge.to !== nodeId));
              showToast('成功移除了任务节点');
            }}
            onDragStartFromPool={handleDragStartFromPool}
            onJobSearchChange={setJobKeyword}
            onNodeConfigOpen={(node) => {
              setNodeJobKeyword('');
              setDebouncedNodeJobKeyword('');
              setNodeToConfig({
                ...node,
                jobDescription:
                  node.jobDescription ?? (node.jobId ? atomicJobById.get(node.jobId)?.desc : undefined),
              });
              setNodeConfigModalOpen(true);
            }}
            onNodeMouseDown={handleNodeMouseDown}
            onAutoLayout={autoLayoutWorkflow}
            onReorderExecutionOrder={(nextOrder) => {
              if (nextOrder.length === 0) return;
              const xStart = Math.max(40, Math.min(...nextOrder.map((node) => node.x)));
              const yStart = Math.max(80, Math.min(...nextOrder.map((node) => node.y)));
              const yOffsets = [0, 90, 0, -90];
              const strategyByPair = new Map<string, WorkflowEdge['strategy']>(
                designerEdges.map((edge) => [`${edge.from}->${edge.to}`, edge.strategy]),
              );
              const nextNodes = nextOrder.map((node, index) => ({
                ...node,
                x: xStart + index * 320,
                y: Math.max(40, yStart + yOffsets[index % yOffsets.length]),
              }));
              const nextEdges: WorkflowEdge[] = nextNodes.slice(0, -1).map((node, index) => {
                const nextNode = nextNodes[index + 1];
                return {
                  from: node.id,
                  to: nextNode.id,
                  strategy: strategyByPair.get(`${node.id}->${nextNode.id}`) ?? 'WAIT_SUCCESS',
                };
              });
              setDesignerNodes(nextNodes);
              setDesignerEdges(nextEdges);
              setConnectingFromId(null);
              showToast('已更新节点执行顺序');
            }}
            onToggleEdgeStrategy={toggleEdgeStrategy}
          />
        </div>
      ) : null}

      <DeleteWorkflowModal
        open={deleteConfirmOpen}
        workflow={workflowToDelete}
        onClose={() => {
          setDeleteConfirmOpen(false);
          setWorkflowToDelete(null);
        }}
        onConfirm={handleConfirmDeleteWorkflow}
      />

      <NodeConfigModal
        atomicJobs={nodeModalJobs}
        jobKeyword={nodeJobKeyword}
        jobsLoading={nodeFlinkJobsQuery.isFetching}
        open={nodeConfigModalOpen}
        node={nodeToConfig}
        onClose={() => {
          setNodeConfigModalOpen(false);
          setNodeToConfig(null);
          setNodeJobKeyword('');
          setDebouncedNodeJobKeyword('');
        }}
        onJobSearchChange={setNodeJobKeyword}
        onNodeChange={setNodeToConfig as (node: WorkflowNode) => void}
        onSave={saveNodeConfig}
        saving={updateDefinitionMutation.isPending}
      />

      <HistoryVersionsModal
        open={historyModalOpen}
        workflow={selectedWorkflow}
        versions={selectedWorkflow ? (workflowVersions[selectedWorkflow.id] ?? []) : []}
        onRollback={(snapshot) => {
          setPendingRollbackSnapshot(snapshot);
          setHistoryModalOpen(false);
        }}
        onClose={() => setHistoryModalOpen(false)}
      />

      <ConfirmModal
        confirmLabel="放弃修改"
        description="当前工作流编排存在未保存修改。离开后这些修改不会保留。"
        onClose={() => setPendingDesignerNavigation(null)}
        onConfirm={async () => {
          const destination = pendingDesignerNavigation;
          if (!destination) return;
          setPendingDesignerNavigation(null);
          if (destination.mode === 'workflows') {
            replaceSchedulerUrl('workflows');
            resetDesignerState();
            return;
          }
          await openWorkflowDesignerById(destination.workflowId);
        }}
        open={pendingDesignerNavigation !== null}
        title="放弃未保存修改"
        tone="danger"
      />

      <ConfirmModal
        confirmLabel="确认回滚并发布"
        description={
          pendingRollbackSnapshot ? (
            <div className="space-y-2">
              <p>确定回滚到历史版本「{pendingRollbackSnapshot.version}」吗？</p>
              <p>系统会恢复该版本的工作流配置、节点、依赖和变量，并发布为一个新的最新版本。</p>
            </div>
          ) : null
        }
        loading={rollbackVersionId !== null}
        onClose={() => {
          if (rollbackVersionId !== null) return;
          setPendingRollbackSnapshot(null);
          setHistoryModalOpen(true);
        }}
        onConfirm={async () => {
          if (!selectedWorkflow || !pendingRollbackSnapshot) return;
          const workflowId = selectedWorkflow.id;
          const restored = await handleRollbackVersion(pendingRollbackSnapshot);
          if (!restored) return;
          setPendingRollbackSnapshot(null);
          await openWorkflowDesignerById(workflowId, undefined, false);
        }}
        open={pendingRollbackSnapshot !== null}
        title="回滚工作流版本"
        tone="danger"
      />

      <SaveVersionModal
        open={saveRemarkModalOpen}
        versionRemark={versionRemark}
        onRemarkChange={setVersionRemark}
        onClose={() => setSaveRemarkModalOpen(false)}
        onConfirm={async () => {
          const published = await handleConfirmSaveVersion();
          if (published) setDraftChangedSincePublish(false);
        }}
      />

      <WorkflowConfigModal
        mode={workflowConfigMode}
        open={workflowConfigModalOpen}
        workflow={workflowToConfig}
        channelsList={channelsList}
        onWorkflowChange={setWorkflowToConfig}
        onClose={() => {
          setWorkflowConfigModalOpen(false);
          setWorkflowToConfig(null);
        }}
        onSave={() => void saveWorkflowConfig()}
      />

      {transfer.importModal}
      <CreateWorkflowModal
        open={createModalOpen}
        submitting={creatingWorkflow}
        copySourceName={workflowToCopy?.name}
        name={newWorkflowName}
        description={newWorkflowDesc}
        tags={newWorkflowTags}
        onClose={setCreateModalOpen}
        onConfirm={handleConfirmCreateWorkflow}
        onNameChange={setNewWorkflowName}
        onDescriptionChange={setNewWorkflowDesc}
        onTagsChange={setNewWorkflowTags}
      />

      <SchedulerExecutionLogsModal
        open={executionLogsOpen}
        workflow={executionLogsWorkflow}
        executions={executionRows}
        selectedExecutionId={selectedExecutionId}
        logs={executionLogRows}
        nodes={executionNodeRows}
        loadingExecutions={executionLogsLoading}
        loadingDetails={executionDetailsLoading}
        detailsError={executionDetailsError}
        onClose={closeExecutionLogs}
        onRefresh={() => {
          if (executionLogsWorkflow)
            void openWorkflowExecutionLogs(executionLogsWorkflow, selectedExecutionId ?? undefined);
        }}
        onSelectExecution={(executionId) => {
          void loadExecutionDetails(executionId);
        }}
        workflowNodes={designerNodes}
        jobNamesById={Object.fromEntries(atomicJobs.map((job) => [job.id, job.name]))}
        jobRuntimeNamesById={Object.fromEntries(atomicJobs.map((job) => [job.id, job.runtimeName ?? '']))}
      />
      <Modal
        open={cancelReasonOpen}
        onOpenChange={(open) => {
          setCancelReasonOpen(open);
          if (!open) setCancelReason('');
        }}
        title="取消工作流运行"
        submitLabel="确认取消"
        disabled={cancelExecutionMutation.isPending}
        onSubmit={async () => {
          if (await cancelRunningWorkflow(cancelReason)) {
            setCancelReasonOpen(false);
            setCancelReason('');
          }
        }}
        size="sm"
      >
        <Textarea
          label="取消原因"
          placeholder="填写取消原因（选填）"
          value={cancelReason}
          onChange={(event) => setCancelReason(event.target.value)}
          maxLength={500}
          rows={3}
          hint="取消原因会记录在工作流运行记录中。"
        />
      </Modal>
    </main>
  );
}
