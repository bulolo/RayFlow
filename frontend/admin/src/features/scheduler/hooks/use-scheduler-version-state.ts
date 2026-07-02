'use client';

import { useState } from 'react';
import { initialWorkflowVersions } from '@/features/scheduler/mock-data';
import type { VersionSnapshot, Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';

interface UseSchedulerVersionStateOptions {
  designerEdges: WorkflowEdge[];
  designerNodes: WorkflowNode[];
  selectedWorkflow: Workflow | null;
  setSelectedWorkflow: (workflow: Workflow | null) => void;
  setWorkflowsList: React.Dispatch<React.SetStateAction<Workflow[]>>;
  showToast: (message: string) => void;
}

export function useSchedulerVersionState({
  designerEdges,
  designerNodes,
  selectedWorkflow,
  setSelectedWorkflow,
  setWorkflowsList,
  showToast,
}: UseSchedulerVersionStateOptions) {
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [saveRemarkModalOpen, setSaveRemarkModalOpen] = useState(false);
  const [versionRemark, setVersionRemark] = useState('');
  const [workflowVersions, setWorkflowVersions] = useState<Record<number, VersionSnapshot[]>>(initialWorkflowVersions);

  function handleSaveClick() {
    setVersionRemark('');
    setSaveRemarkModalOpen(true);
  }

  function handleConfirmSaveVersion() {
    if (!selectedWorkflow) return;
    const workflowId = selectedWorkflow.id;
    const versionCount = (workflowVersions[workflowId]?.length ?? 0) + 1;
    const newVersionName = `V${versionCount}`;
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const newSnapshot: VersionSnapshot = {
      version: newVersionName,
      time: nowStr,
      nodes: [...designerNodes],
      edges: [...designerEdges],
      remark: versionRemark.trim() || `版本快照更新（共 ${designerNodes.length} 个任务节点）`,
    };

    setWorkflowVersions((prev) => ({
      ...prev,
      [workflowId]: [...(prev[workflowId] ?? []), newSnapshot],
    }));

    const updatedWorkflow = { ...selectedWorkflow, nodeCount: designerNodes.length };
    setWorkflowsList((prev) => prev.map((workflow) => (workflow.id === workflowId ? updatedWorkflow : workflow)));
    setSelectedWorkflow(updatedWorkflow);
    setSaveRemarkModalOpen(false);
    showToast(`版本快照 ${newVersionName} 保存成功`);
  }

  return {
    handleConfirmSaveVersion,
    handleSaveClick,
    historyModalOpen,
    saveRemarkModalOpen,
    setHistoryModalOpen,
    setSaveRemarkModalOpen,
    setVersionRemark,
    versionRemark,
    workflowVersions,
  };
}
