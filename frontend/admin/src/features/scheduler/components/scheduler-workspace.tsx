'use client';

import React, { useRef, useState } from 'react';
import { Calendar, Clock, History, RefreshCw, Save, Terminal } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import {
  getListSchedulerWorkflowsQueryKey,
  getSchedulerWorkflowDefinition,
  useListFlinkJobs,
  useListNotificationChannels,
  useRunSchedulerWorkflow,
  useUpdateSchedulerWorkflowDefinition,
} from '@/shared/api/generated';
import { toAtomicJob, toDefinitionRequest, toEdge, toNode, toWorkflowFromDefinition } from '@/features/scheduler/api-adapters';
import {
  initialSelectedWorkflow,
} from '@/features/scheduler/mock-data';
import {
  CreateWorkflowModal,
  DeleteWorkflowModal,
  HistoryVersionsModal,
  NodeConfigModal,
  SaveVersionModal,
  ScheduleConfigModal,
  SchedulerToast,
  WorkflowDesignerView,
  WorkflowListView,
} from '@/features/scheduler/components';
import {
  useSchedulerDesignerState,
  useSchedulerVersionState,
  useSchedulerWorkflowState,
} from '@/features/scheduler/hooks';
import type { Workflow, WorkflowNode } from '@/features/scheduler/types';

export function SchedulerWorkspace() {
  const queryClient = useQueryClient();
  const channelsQuery = useListNotificationChannels();
  const channelsList = channelsQuery.data?.list ?? [];
  const flinkJobsQuery = useListFlinkJobs({ is_pager: 0, page: 1, size: 100 });
  const atomicJobs = (flinkJobsQuery.data?.list ?? []).map(toAtomicJob).filter((job): job is NonNullable<typeof job> => Boolean(job));
  const updateDefinitionMutation = useUpdateSchedulerWorkflowDefinition();
  const runWorkflowMutation = useRunSchedulerWorkflow();

  const [viewMode, setViewMode] = useState<'workflows' | 'designer'>('workflows');
  const [selectedWorkflow, setSelectedWorkflow] = useState<Workflow | null>(initialSelectedWorkflow);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => setToastMessage(null), 2500);
  };

  const canvasRef = useRef<HTMLDivElement>(null);
  const {
    connectingFromId,
    debugConsoleOpen,
    debugLogs,
    designerEdges,
    designerNodes,
    handleAnchorClick,
    handleCanvasDrop,
    handleDragStartFromPool,
    handleNodeMouseDown,
    handleRollbackSnapshot,
    handleSaveNodeConfig,
    handleStartDebug,
    isDebugging,
    nodeConfigModalOpen,
    nodeToConfig,
    openWorkflowDesigner,
    openWorkflowLogs,
    setConnectingFromId,
    setDebugConsoleOpen,
    setDebugLogs,
    setDesignerEdges,
    setDesignerNodes,
    setIsDebugging,
    setNodeConfigModalOpen,
    setNodeToConfig,
    toggleEdgeStrategy,
  } = useSchedulerDesignerState({
    canvasRef,
    channelsList,
    selectedWorkflow,
    showToast,
  });
  const {
    createModalOpen,
    deleteConfirmOpen,
    handleConfirmCreateWorkflow,
    handleConfirmDeleteWorkflow,
    handleOpenCreateModal,
    handleOpenScheduleConfig,
    handleRequestDelete,
    handleSaveScheduleConfig,
    handleToggleWorkflowStatus,
    handleWorkflowPageSizeChange,
    handleWorkflowSearchChange,
    newWorkflowDesc,
    newWorkflowName,
    scheduleModalOpen,
    setCreateModalOpen,
    setDeleteConfirmOpen,
    setNewWorkflowDesc,
    setNewWorkflowName,
    setScheduleModalOpen,
    setWorkflowPage,
    setWorkflowToConfig,
    setWorkflowToDelete,
    workflowKeyword,
    workflowPage,
    workflowPageCount,
    workflowPageSize,
    workflowRows,
    workflowToConfig,
    workflowToDelete,
    workflowTotal,
  } = useSchedulerWorkflowState({
    selectedWorkflow,
    setSelectedWorkflow,
    showToast,
  });
  const {
    handleConfirmSaveVersion,
    handleSaveClick,
    historyModalOpen,
    saveRemarkModalOpen,
    setHistoryModalOpen,
    setSaveRemarkModalOpen,
    setVersionRemark,
    versionRemark,
    workflowVersions,
  } = useSchedulerVersionState({
    designerEdges,
    designerNodes,
    selectedWorkflow,
    setSelectedWorkflow,
    showToast,
  });

  async function saveCurrentDefinition(workflow = selectedWorkflow) {
    if (!workflow) return false;
    try {
      const definition = await updateDefinitionMutation.mutateAsync({
        id: workflow.id,
        data: toDefinitionRequest(workflow, designerNodes, designerEdges),
      });
      const nextWorkflow = toWorkflowFromDefinition(definition);
      if (nextWorkflow) setSelectedWorkflow(nextWorkflow);
      void queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() });
      return true;
    } catch {
      showToast('保存 DAG 编排失败，请检查节点和依赖');
      return false;
    }
  }

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="mb-6 flex flex-col gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <Calendar className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">任务调度</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">
            以开发与运维视图中的 Flink 作业为原子节点，管理工作流编排、依赖关系、调度策略和调试运行。
          </p>
        </div>

        {viewMode === 'designer' && selectedWorkflow && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-white px-3 py-2 shadow-sm">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-400">当前编排</div>
              <div className="truncate text-sm font-bold text-slate-900">{selectedWorkflow.name}</div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              onClick={() => {
                setViewMode('workflows');
                setConnectingFromId(null);
                setIsDebugging(false);
                setDebugConsoleOpen(false);
              }}
              variant="secondary"
              size="sm"
              disabled={isDebugging}
            >
              返回列表
            </Button>
            <Button
              onClick={() => setHistoryModalOpen(true)}
              variant="secondary"
              size="sm"
              className="active:scale-95 transition-all"
              disabled={isDebugging}
            >
              <History className="h-3.5 w-3.5" />
              历史版本
            </Button>
            <Button
              onClick={() => {
                setWorkflowToConfig({ ...selectedWorkflow });
                setScheduleModalOpen(true);
              }}
              variant="secondary"
              size="sm"
              className="active:scale-95 transition-all"
              disabled={isDebugging}
            >
              <Clock className="h-3.5 w-3.5" />
              控制与变量设置
            </Button>
            <Button
              onClick={async () => {
                const saved = await saveCurrentDefinition();
                if (!saved || !selectedWorkflow) return;
                try {
                  await runWorkflowMutation.mutateAsync({ id: selectedWorkflow.id });
                  handleStartDebug();
                } catch {
                  showToast('创建调度运行实例失败');
                }
              }}
              disabled={isDebugging || designerNodes.length === 0}
              size="sm"
              className="bg-amber-600 border-amber-700 text-white hover:bg-amber-500 active:scale-95 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isDebugging ? 'animate-spin' : ''}`} />
              调试运行
            </Button>
            <Button
              onClick={() => setDebugConsoleOpen((open) => !open)}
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
              onClick={async () => {
                const saved = await saveCurrentDefinition();
                if (saved) handleSaveClick();
              }}
              disabled={isDebugging || updateDefinitionMutation.isPending}
            >
              <Save className="h-3.5 w-3.5" />
              保存 DAG 编排
            </Button>
            </div>
          </div>
        )}
      </div>

      {viewMode === 'workflows' ? (
        <WorkflowListView
          channelsList={channelsList}
          onCreate={handleOpenCreateModal}
          onDelete={handleRequestDelete}
          onDesignerOpen={(workflow) => {
            void (async () => {
              setSelectedWorkflow(workflow);
              openWorkflowDesigner();
              setViewMode('designer');
              try {
                const definition = await getSchedulerWorkflowDefinition(workflow.id);
                setDesignerNodes((definition.nodes ?? []).map(toNode));
                setDesignerEdges((definition.edges ?? []).map(toEdge));
                const nextWorkflow = toWorkflowFromDefinition(definition);
                if (nextWorkflow) setSelectedWorkflow(nextWorkflow);
              } catch {
                showToast('加载工作流编排失败');
              }
            })();
          }}
          onLogsOpen={(workflow) => {
            setSelectedWorkflow(workflow);
            openWorkflowLogs(workflow);
            setViewMode('designer');
          }}
          onPageChange={setWorkflowPage}
          onScheduleOpen={handleOpenScheduleConfig}
          onSearchChange={handleWorkflowSearchChange}
          onToggleStatus={handleToggleWorkflowStatus}
          page={workflowPage}
          pageCount={workflowPageCount}
          pageSize={workflowPageSize}
          rows={workflowRows}
          searchValue={workflowKeyword}
          setPageSize={handleWorkflowPageSizeChange}
          total={workflowTotal}
        />
      ) : null}

      {viewMode === 'designer' && selectedWorkflow ? (
        <WorkflowDesignerView
          atomicJobs={atomicJobs}
          canvasRef={canvasRef}
          connectingFromId={connectingFromId}
          debugConsoleOpen={debugConsoleOpen}
          debugLogs={debugLogs}
          designerEdges={designerEdges}
          designerNodes={designerNodes}
          isDebugging={isDebugging}
          onAnchorClick={handleAnchorClick}
          onCanvasClick={() => setConnectingFromId(null)}
          onCanvasDrop={handleCanvasDrop}
          onClearLogs={() => setDebugLogs([])}
          onCloseConsole={() => {
            setDebugConsoleOpen(false);
            setIsDebugging(false);
          }}
          onDeleteEdge={(edge) => {
            setDesignerEdges((prev) => prev.filter((item) => !(item.from === edge.from && item.to === edge.to)));
            showToast('已成功断开任务依赖');
          }}
          onDeleteNode={(nodeId) => {
            setDesignerNodes((prev) => prev.filter((node) => node.id !== nodeId));
            setDesignerEdges((prev) => prev.filter((edge) => edge.from !== nodeId && edge.to !== nodeId));
            showToast('成功移除了任务节点');
          }}
          onDragStartFromPool={handleDragStartFromPool}
          onNodeConfigOpen={(node) => {
            setNodeToConfig({ ...node });
            setNodeConfigModalOpen(true);
          }}
          onNodeMouseDown={handleNodeMouseDown}
          onToggleEdgeStrategy={toggleEdgeStrategy}
        />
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
        open={nodeConfigModalOpen}
        node={nodeToConfig}
        onClose={() => {
          setNodeConfigModalOpen(false);
          setNodeToConfig(null);
        }}
        onNodeChange={setNodeToConfig as (node: WorkflowNode) => void}
        onSave={handleSaveNodeConfig}
      />

      <HistoryVersionsModal
        open={historyModalOpen}
        workflow={selectedWorkflow}
        versions={selectedWorkflow ? workflowVersions[selectedWorkflow.id] ?? [] : []}
        onRollback={(snapshot) => {
          handleRollbackSnapshot(snapshot);
          setHistoryModalOpen(false);
        }}
        onClose={() => setHistoryModalOpen(false)}
      />

      <SaveVersionModal
        open={saveRemarkModalOpen}
        versionRemark={versionRemark}
        onRemarkChange={setVersionRemark}
        onClose={() => setSaveRemarkModalOpen(false)}
        onConfirm={handleConfirmSaveVersion}
      />

      <ScheduleConfigModal
        open={scheduleModalOpen}
        workflow={workflowToConfig}
        channelsList={channelsList}
        onWorkflowChange={setWorkflowToConfig}
        onClose={() => {
          setScheduleModalOpen(false);
          setWorkflowToConfig(null);
        }}
        onSave={handleSaveScheduleConfig}
      />

      <CreateWorkflowModal
        open={createModalOpen}
        name={newWorkflowName}
        description={newWorkflowDesc}
        onClose={setCreateModalOpen}
        onConfirm={handleConfirmCreateWorkflow}
        onNameChange={setNewWorkflowName}
        onDescriptionChange={setNewWorkflowDesc}
      />

      <SchedulerToast message={toastMessage} />
    </main>
  );
}
