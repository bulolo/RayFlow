'use client';

import { useMemo, useState } from 'react';
import { initialWorkflows } from '@/features/scheduler/mock-data';
import type { Workflow } from '@/features/scheduler/types';
import { createWorkflow } from '@/features/scheduler/utils';

interface UseSchedulerWorkflowStateOptions {
  selectedWorkflow: Workflow | null;
  setSelectedWorkflow: (workflow: Workflow | null) => void;
  showToast: (message: string) => void;
}

export function useSchedulerWorkflowState({
  selectedWorkflow,
  setSelectedWorkflow,
  showToast,
}: UseSchedulerWorkflowStateOptions) {
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [newWorkflowDesc, setNewWorkflowDesc] = useState('');
  const [newWorkflowName, setNewWorkflowName] = useState('');
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [workflowKeyword, setWorkflowKeyword] = useState('');
  const [workflowPage, setWorkflowPage] = useState(1);
  const [workflowPageSize, setWorkflowPageSize] = useState(10);
  const [workflowToConfig, setWorkflowToConfig] = useState<Workflow | null>(null);
  const [workflowToDelete, setWorkflowToDelete] = useState<Workflow | null>(null);
  const [workflowsList, setWorkflowsList] = useState<Workflow[]>(initialWorkflows);

  const filteredWorkflows = useMemo(() => {
    const keyword = workflowKeyword.trim().toLowerCase();
    if (!keyword) return workflowsList;
    return workflowsList.filter((workflow) =>
      [workflow.name, workflow.description, workflow.period, workflow.cron, workflow.status]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(keyword),
    );
  }, [workflowKeyword, workflowsList]);

  const workflowTotal = filteredWorkflows.length;
  const workflowPageCount = Math.max(1, Math.ceil(workflowTotal / workflowPageSize));
  const workflowRows = filteredWorkflows.slice((workflowPage - 1) * workflowPageSize, workflowPage * workflowPageSize);

  function handleOpenCreateModal() {
    setNewWorkflowName('');
    setNewWorkflowDesc('');
    setCreateModalOpen(true);
  }

  function handleConfirmCreateWorkflow() {
    if (!newWorkflowName.trim()) {
      showToast('请填写工作流名称');
      return;
    }

    const baseWorkflow = createWorkflow(workflowsList);
    const newWorkflow: Workflow = {
      ...baseWorkflow,
      name: newWorkflowName.trim(),
      description: newWorkflowDesc.trim() || baseWorkflow.description,
    };

    setWorkflowsList((prev) => [...prev, newWorkflow]);
    setCreateModalOpen(false);
    showToast('新建工作流成功');
  }

  function handleRequestDelete(workflow: Workflow) {
    setWorkflowToDelete(workflow);
    setDeleteConfirmOpen(true);
  }

  function handleConfirmDeleteWorkflow() {
    if (!workflowToDelete) return;
    setWorkflowsList((prev) => prev.filter((workflow) => workflow.id !== workflowToDelete.id));
    if (selectedWorkflow?.id === workflowToDelete.id) {
      setSelectedWorkflow(null);
    }
    setDeleteConfirmOpen(false);
    setWorkflowToDelete(null);
    showToast('工作流已成功删除！');
  }

  function handleToggleWorkflowStatus(workflow: Workflow) {
    const nextStatus = workflow.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setWorkflowsList((prev) => prev.map((item) => (item.id === workflow.id ? { ...item, status: nextStatus } : item)));
    showToast(`工作流已${nextStatus === 'ACTIVE' ? '开启自动调度' : '暂停调度托管'}`);
  }

  function handleWorkflowSearchChange(value: string) {
    setWorkflowKeyword(value);
    setWorkflowPage(1);
  }

  function handleWorkflowPageSizeChange(size: number) {
    setWorkflowPage(1);
    setWorkflowPageSize(size);
  }

  function handleOpenScheduleConfig(workflow: Workflow) {
    setWorkflowToConfig({ ...workflow });
    setScheduleModalOpen(true);
  }

  function handleSaveScheduleConfig() {
    if (!workflowToConfig) return;
    setWorkflowsList((prev) => prev.map((workflow) => (workflow.id === workflowToConfig.id ? workflowToConfig : workflow)));
    if (selectedWorkflow?.id === workflowToConfig.id) {
      setSelectedWorkflow(workflowToConfig);
    }
    setScheduleModalOpen(false);
    showToast('调度定时与变量参数配置保存成功');
  }

  return {
    createModalOpen,
    deleteConfirmOpen,
    filteredWorkflows,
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
    setWorkflowsList,
    workflowKeyword,
    workflowPage,
    workflowPageCount,
    workflowPageSize,
    workflowRows,
    workflowToConfig,
    workflowToDelete,
    workflowTotal,
    workflowsList,
  };
}
