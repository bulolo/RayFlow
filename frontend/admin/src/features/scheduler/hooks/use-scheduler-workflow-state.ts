'use client';

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListSchedulerWorkflowsQueryKey,
  ApiError,
  useCreateSchedulerWorkflow,
  useCopySchedulerWorkflow,
  useDeleteSchedulerWorkflow,
  useListSchedulerWorkflows,
  useUpdateSchedulerWorkflow,
} from '@/shared/api';
import { toWorkflow, toWorkflowRequest } from '@/features/scheduler/api-adapters';
import { DEFAULT_WORKFLOW_ALERT_RULE } from '@/features/scheduler/types';
import { getErrorMessage } from '@/lib/error-message';
import type {
  Workflow,
  WorkflowAlertFilter,
  WorkflowExecutionFilter,
  WorkflowSortField,
  WorkflowSortOrder,
  WorkflowStatusFilter,
} from '@/features/scheduler/types';

interface UseSchedulerWorkflowStateOptions {
  selectedWorkflow: Workflow | null;
  setSelectedWorkflow: (workflow: Workflow | null) => void;
  showToast: (message: string) => void;
  onWorkflowCreated?: (workflow: Workflow) => void | Promise<void>;
}

export function useSchedulerWorkflowState({
  selectedWorkflow,
  setSelectedWorkflow,
  showToast,
  onWorkflowCreated,
}: UseSchedulerWorkflowStateOptions) {
  const queryClient = useQueryClient();
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [workflowToCopy, setWorkflowToCopy] = useState<Workflow | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [newWorkflowDesc, setNewWorkflowDesc] = useState('');
  const [newWorkflowName, setNewWorkflowName] = useState('');
  const [newWorkflowTags, setNewWorkflowTags] = useState('');
  const [workflowConfigModalOpen, setWorkflowConfigModalOpen] = useState(false);
  const [workflowConfigMode, setWorkflowConfigMode] = useState<'schedule' | 'runtime'>('schedule');
  const [workflowKeyword, setWorkflowKeyword] = useState('');
  const [workflowTagFilter, setWorkflowTagFilter] = useState('');
  const [workflowPage, setWorkflowPage] = useState(1);
  const [workflowPageSize, setWorkflowPageSize] = useState(10);
  const [workflowStatusFilter, setWorkflowStatusFilter] = useState<WorkflowStatusFilter>('all');
  const [workflowExecutionFilter, setWorkflowExecutionFilter] = useState<WorkflowExecutionFilter>('all');
  const [workflowAlertFilter, setWorkflowAlertFilter] = useState<WorkflowAlertFilter>('all');
  const [workflowSortField, setWorkflowSortField] = useState<WorkflowSortField>('name');
  const [workflowSortOrder, setWorkflowSortOrder] = useState<WorkflowSortOrder>('asc');
  const [workflowToConfig, setWorkflowToConfig] = useState<Workflow | null>(null);
  const [workflowToDelete, setWorkflowToDelete] = useState<Workflow | null>(null);
  const workflowsQuery = useListSchedulerWorkflows({
    alertBinding: workflowAlertFilter === 'bound' || workflowAlertFilter === 'unbound' ? workflowAlertFilter : undefined,
    alertChannelId: workflowAlertFilter.startsWith('channel:') ? Number(workflowAlertFilter.slice('channel:'.length)) : undefined,
    isPager: 1,
    keyword: workflowKeyword || undefined,
    tag: workflowTagFilter.trim() || undefined,
    latestExecutionStatus: workflowExecutionFilter === 'all' ? undefined : workflowExecutionFilter,
    order: workflowSortOrder,
    page: workflowPage,
    size: workflowPageSize,
    sort: workflowSortField,
    status: workflowStatusFilter === 'all' ? undefined : workflowStatusFilter,
  }, {
    query: {
      refetchInterval: (query) => {
        const error = query.state.error;
        return error instanceof ApiError
          && error.status === 403
          && error.message.includes('advanced_scheduler')
          ? false
          : 5000;
      },
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      staleTime: 2000,
    },
  });
  const createWorkflowMutation = useCreateSchedulerWorkflow();
  const copyWorkflowMutation = useCopySchedulerWorkflow();
  const creatingWorkflow = createWorkflowMutation.isPending || copyWorkflowMutation.isPending;
  const updateWorkflowMutation = useUpdateSchedulerWorkflow();
  const deleteWorkflowMutation = useDeleteSchedulerWorkflow();

  const workflowsList = useMemo(
    () => (workflowsQuery.data?.list ?? []).map(toWorkflow),
    [workflowsQuery.data?.list],
  );

  const workflowTotal = workflowsQuery.data?.pagination?.total ?? workflowsList.length;
  const workflowPageCount = Math.max(1, workflowsQuery.data?.pagination?.pages ?? 1);
  const workflowRows = workflowsList;

  function invalidateWorkflows() {
    void queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() });
  }

  async function handleRefreshWorkflows() {
    await workflowsQuery.refetch();
  }

  function handleOpenCreateModal() {
    setWorkflowToCopy(null);
    setNewWorkflowName('');
    setNewWorkflowDesc('');
    setNewWorkflowTags('');
    setCreateModalOpen(true);
  }

  function handleOpenCopyModal(workflow: Workflow) {
    setWorkflowToCopy(workflow);
    setNewWorkflowName(`${workflow.name.slice(0, 252)}_副本`);
    setNewWorkflowDesc(workflow.description ?? '');
    setCreateModalOpen(true);
  }

  async function handleConfirmCreateWorkflow() {
    if (creatingWorkflow) return;
    if (!newWorkflowName.trim()) {
      showToast('请填写工作流名称');
      return;
    }

    const newWorkflow: Workflow = {
      id: 0,
      name: newWorkflowName.trim(),
      description: newWorkflowDesc.trim(),
      tags: newWorkflowTags.trim(),
      cron: '',
      period: '',
      status: 'PAUSED',
      latestExecutionStatus: 'UNKNOWN',
      nodeCount: 0,
      lastRunTime: '-',
      nextRunTime: '-',
      createdAt: '-',
      updatedAt: '-',
      executionMode: 'TOPOLOGY',
      failureStrategy: 'BLOCK_ALL',
      concurrentPolicy: 'SERIAL_RUNS',
      variables: [],
      alertRule: DEFAULT_WORKFLOW_ALERT_RULE,
    };

    try {
      const created = toWorkflow(workflowToCopy
        ? await copyWorkflowMutation.mutateAsync({ id: workflowToCopy.id, data: { workflowName: newWorkflowName.trim(), description: newWorkflowDesc.trim() } })
        : await createWorkflowMutation.mutateAsync({ data: toWorkflowRequest(newWorkflow) }));
      invalidateWorkflows();
      setCreateModalOpen(false);
      if (workflowToCopy) {
        handleClearWorkflowFilters();
        setWorkflowKeyword(created.name);
      }
      showToast(workflowToCopy ? '工作流已复制，副本未发布且保持暂停' : '新建工作流成功');
      await onWorkflowCreated?.(created);
    } catch (error) {
      showToast(getErrorMessage(error, workflowToCopy ? '复制工作流失败' : '新建工作流失败'));
    }
  }

  function handleRequestDelete(workflow: Workflow) {
    setWorkflowToDelete(workflow);
    setDeleteConfirmOpen(true);
  }

  async function handleConfirmDeleteWorkflow() {
    if (!workflowToDelete) return;
    try {
      await deleteWorkflowMutation.mutateAsync({ id: workflowToDelete.id });
      invalidateWorkflows();
      if (selectedWorkflow?.id === workflowToDelete.id) {
        setSelectedWorkflow(null);
      }
      setDeleteConfirmOpen(false);
      setWorkflowToDelete(null);
      showToast('工作流已成功删除！');
    } catch (error) {
      showToast(getErrorMessage(error, '删除工作流失败'));
    }
  }

  async function handleUpdateWorkflowTags(workflow: Workflow, tags: string) {
    try {
      const updated = await updateWorkflowMutation.mutateAsync({
        id: workflow.id,
        data: toWorkflowRequest({ ...workflow, tags }),
      });
      invalidateWorkflows();
      if (selectedWorkflow?.id === workflow.id) {
        setSelectedWorkflow({ ...selectedWorkflow, tags: updated.tags ?? tags });
      }
      showToast('工作流标签已更新');
    } catch (error) {
      showToast(getErrorMessage(error, '更新工作流标签失败'));
      throw error;
    }
  }

  async function handleToggleWorkflowStatus(workflow: Workflow) {
    const nextStatus = workflow.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    if (nextStatus === 'ACTIVE' && !workflow.latestVersion?.trim()) {
      showToast(`工作流「${workflow.name}」尚未发布版本，请先发布后再启用`);
      return;
    }
    try {
      const updated = await updateWorkflowMutation.mutateAsync({
        id: workflow.id,
        data: toWorkflowRequest({ ...workflow, status: nextStatus }),
      });
      invalidateWorkflows();
      if (selectedWorkflow?.id === workflow.id) {
        setSelectedWorkflow({ ...toWorkflow(updated), variables: selectedWorkflow.variables });
      }
      showToast(nextStatus === 'ACTIVE' ? '工作流已启用' : '工作流已暂停');
    } catch (error) {
      showToast(getErrorMessage(error, '切换工作流状态失败'));
    }
  }

  function handleWorkflowSearchChange(value: string) {
    setWorkflowKeyword(value);
    setWorkflowPage(1);
  }

  function handleWorkflowTagFilterChange(value: string) {
    setWorkflowTagFilter(value);
    setWorkflowPage(1);
  }

  function handleWorkflowStatusFilterChange(value: WorkflowStatusFilter) {
    setWorkflowStatusFilter(value);
    setWorkflowPage(1);
  }

  function handleWorkflowExecutionFilterChange(value: WorkflowExecutionFilter) {
    setWorkflowExecutionFilter(value);
    setWorkflowPage(1);
  }

  function handleWorkflowAlertFilterChange(value: WorkflowAlertFilter) {
    setWorkflowAlertFilter(value);
    setWorkflowPage(1);
  }

  function handleWorkflowSortChange(field: WorkflowSortField) {
    if (field === workflowSortField) {
      setWorkflowSortOrder((current) => (current === 'asc' ? 'desc' : 'asc'));
    } else {
      setWorkflowSortField(field);
      setWorkflowSortOrder(field === 'name' || field === 'schedule' ? 'asc' : 'desc');
    }
    setWorkflowPage(1);
  }

  function handleClearWorkflowFilters() {
    setWorkflowStatusFilter('all');
    setWorkflowExecutionFilter('all');
    setWorkflowAlertFilter('all');
    setWorkflowTagFilter('');
    setWorkflowPage(1);
  }

  function handleWorkflowPageSizeChange(size: number) {
    setWorkflowPage(1);
    setWorkflowPageSize(size);
  }

  function handleOpenScheduleConfig(workflow: Workflow) {
    setWorkflowToConfig({ ...workflow });
    setWorkflowConfigMode('schedule');
    setWorkflowConfigModalOpen(true);
  }

  async function saveWorkflowConfigFields({ deferCompletion = false } = {}): Promise<Workflow | null> {
    if (!workflowToConfig) return null;
    if (workflowToConfig.status === 'ACTIVE' && !workflowToConfig.latestVersion?.trim()) {
      showToast(`工作流「${workflowToConfig.name}」尚未发布版本，请先发布后再启用`);
      return null;
    }
    try {
      const updated = await updateWorkflowMutation.mutateAsync({
        id: workflowToConfig.id,
        data: toWorkflowRequest(workflowToConfig),
      });
      const updatedWorkflow = { ...toWorkflow(updated), variables: workflowToConfig.variables };
      invalidateWorkflows();
      if (selectedWorkflow?.id === workflowToConfig.id) {
        setSelectedWorkflow(updatedWorkflow);
      }
      if (!deferCompletion) {
        setWorkflowConfigModalOpen(false);
        setWorkflowToConfig(null);
        showToast('调度设置已保存并生效');
      }
      return updatedWorkflow;
    } catch (error) {
      showToast(getErrorMessage(error, '保存工作流配置失败'));
      return null;
    }
  }

  return {
    createModalOpen,
    creatingWorkflow,
    workflowToCopy,
    handleOpenCopyModal,
    deleteConfirmOpen,
    handleConfirmCreateWorkflow,
    handleConfirmDeleteWorkflow,
    handleClearWorkflowFilters,
    handleOpenCreateModal,
    handleOpenScheduleConfig,
    handleRequestDelete,
    handleRefreshWorkflows,
    saveWorkflowConfigFields,
    handleWorkflowAlertFilterChange,
    handleWorkflowExecutionFilterChange,
    handleWorkflowStatusFilterChange,
    handleWorkflowSortChange,
    handleToggleWorkflowStatus,
    handleUpdateWorkflowTags,
    handleWorkflowPageSizeChange,
    handleWorkflowSearchChange,
    handleWorkflowTagFilterChange,
    newWorkflowDesc,
    newWorkflowName,
    newWorkflowTags,
    workflowConfigModalOpen,
    setCreateModalOpen,
    setDeleteConfirmOpen,
    setNewWorkflowDesc,
    setNewWorkflowName,
    setNewWorkflowTags,
    setWorkflowConfigModalOpen,
    setWorkflowPage,
    setWorkflowConfigMode,
    setWorkflowToConfig,
    setWorkflowToDelete,
    workflowsLoading: workflowsQuery.isLoading,
    workflowsRefreshing: workflowsQuery.isFetching,
    workflowsError: workflowsQuery.error ? getErrorMessage(workflowsQuery.error, '任务调度加载失败') : null,
    workflowsLicenseError: workflowsQuery.error instanceof ApiError
      && workflowsQuery.error.status === 403
      && workflowsQuery.error.message.includes('advanced_scheduler'),
    workflowKeyword,
    workflowTagFilter,
    workflowAlertFilter,
    workflowConfigMode,
    workflowExecutionFilter,
    workflowPage,
    workflowPageCount,
    workflowPageSize,
    workflowRows,
    workflowSortField,
    workflowSortOrder,
    workflowStatusFilter,
    workflowToConfig,
    workflowToDelete,
    workflowTotal,
    workflowsList,
  };
}
