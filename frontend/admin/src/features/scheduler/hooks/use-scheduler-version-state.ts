'use client';

import { useState } from 'react';
import {
  getListSchedulerWorkflowVersionsQueryKey,
  getListSchedulerWorkflowsQueryKey,
  useListSchedulerWorkflowVersions,
  usePublishSchedulerWorkflow,
  useRollbackSchedulerWorkflowVersion,
} from '@/shared/api';
import { useQueryClient } from '@tanstack/react-query';
import { toVersionSnapshot } from '@/features/scheduler/api-adapters';
import { getErrorMessage } from '@/lib/error-message';
import type { VersionSnapshot, Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';

interface UseSchedulerVersionStateOptions {
  designerEdges: WorkflowEdge[];
  designerNodes: WorkflowNode[];
  selectedWorkflow: Workflow | null;
  setSelectedWorkflow: (workflow: Workflow | null) => void;
  showToast: (message: string) => void;
}

export function useSchedulerVersionState({
  designerEdges,
  designerNodes,
  selectedWorkflow,
  setSelectedWorkflow,
  showToast,
}: UseSchedulerVersionStateOptions) {
  const queryClient = useQueryClient();
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [saveRemarkModalOpen, setSaveRemarkModalOpen] = useState(false);
  const [versionRemark, setVersionRemark] = useState('');
  const versionsQuery = useListSchedulerWorkflowVersions(selectedWorkflow?.id ?? 0, {
    query: { enabled: Boolean(selectedWorkflow?.id) },
  });
  const publishMutation = usePublishSchedulerWorkflow();
  const rollbackMutation = useRollbackSchedulerWorkflowVersion();

  const workflowVersions: Record<number, VersionSnapshot[]> = selectedWorkflow?.id
    ? { [selectedWorkflow.id]: (versionsQuery.data ?? []).map(toVersionSnapshot) }
    : {};

  function handleSaveClick() {
    setVersionRemark('');
    setSaveRemarkModalOpen(true);
  }

  async function handleConfirmSaveVersion() {
    if (!selectedWorkflow) return false;
    if (designerNodes.length === 0) {
      showToast('请先添加至少一个作业节点');
      return false;
    }
    try {
      const version = await publishMutation.mutateAsync({
        id: selectedWorkflow.id,
        data: { remark: versionRemark.trim() || `发布编排版本（${designerNodes.length} 个节点，${designerEdges.length} 条依赖）` },
      });
      void queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowVersionsQueryKey(selectedWorkflow.id) });
      void queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() });
      setSelectedWorkflow({
        ...selectedWorkflow,
        nodeCount: designerNodes.length,
        latestVersion: version.versionName ?? selectedWorkflow.latestVersion,
      });
      setSaveRemarkModalOpen(false);
      showToast(`版本 ${version.versionName ?? ''} 发布成功`);
      return true;
    } catch (error) {
      showToast(getErrorMessage(error, '发布版本失败，请先保存当前编排并检查依赖'));
      return false;
    }
  }

  async function handleRollbackVersion(snapshot: VersionSnapshot) {
    if (!selectedWorkflow || snapshot.id <= 0) return false;
    try {
      const version = await rollbackMutation.mutateAsync({
        id: selectedWorkflow.id,
        versionId: snapshot.id,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowVersionsQueryKey(selectedWorkflow.id) }),
        queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() }),
      ]);
      setSelectedWorkflow({
        ...selectedWorkflow,
        latestVersion: version.versionName ?? selectedWorkflow.latestVersion,
      });
      showToast(`已将运行编排回滚至 ${snapshot.version} 并发布为 ${version.versionName ?? '新版本'}；调度计划和名称描述保持不变`);
      return true;
    } catch (error) {
      showToast(getErrorMessage(error, `回滚版本 ${snapshot.version} 失败`));
      return false;
    }
  }

  return {
    handleConfirmSaveVersion,
    handleRollbackVersion,
    handleSaveClick,
    historyModalOpen,
    saveRemarkModalOpen,
    setHistoryModalOpen,
    setSaveRemarkModalOpen,
    setVersionRemark,
    versionRemark,
    workflowVersions,
    rollbackVersionId: rollbackMutation.isPending ? rollbackMutation.variables?.versionId ?? null : null,
  };
}
