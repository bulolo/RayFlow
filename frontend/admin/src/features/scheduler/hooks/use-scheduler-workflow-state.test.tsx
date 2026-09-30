// @vitest-environment jsdom
'use client';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSchedulerWorkflowState } from './use-scheduler-workflow-state';
import { toWorkflow } from '../api-adapters';

const api = vi.hoisted(() => ({ copy: vi.fn(), create: vi.fn(), busy: false }));
vi.mock('@/shared/api', () => ({
  ApiError: class extends Error {},
  getListSchedulerWorkflowsQueryKey: () => ['/api/scheduler/workflows'],
  useCopySchedulerWorkflow: () => ({ mutateAsync: api.copy, isPending: api.busy }),
  useCreateSchedulerWorkflow: () => ({ mutateAsync: api.create, isPending: false }),
  useDeleteSchedulerWorkflow: () => ({}),
  useUpdateSchedulerWorkflow: () => ({}),
  useListSchedulerWorkflows: () => ({ data: { list: [] }, refetch: vi.fn() }),
}));
let root: Root;
let client: QueryClient;
let state: ReturnType<typeof useSchedulerWorkflowState>;
const toast = vi.fn();
function Harness() {
  const value = useSchedulerWorkflowState({ selectedWorkflow: null, setSelectedWorkflow: vi.fn(), showToast: toast });
  useEffect(() => { state = value; }, [value]);
  return null;
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  api.busy = false; api.copy.mockReset(); api.create.mockReset(); toast.mockReset();
  const container = document.createElement('div'); document.body.append(container);
  root = createRoot(container); client = new QueryClient();
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(Harness))));
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

it('copies the selected workflow, preserves the entered name and reveals the paused result', async () => {
  const source = toWorkflow({ id: 5, workflowName: 'source', description: 'desc', status: 'ACTIVE' });
  api.copy.mockResolvedValue({ id: 6, workflowName: 'renamed copy', status: 'PAUSED' });
  await act(async () => state.handleOpenCopyModal(source));
  expect(state.newWorkflowName).toBe('source_副本');
  await act(async () => state.setNewWorkflowName(' renamed copy '));
  await act(async () => state.handleConfirmCreateWorkflow());
  expect(api.copy).toHaveBeenCalledExactlyOnceWith({ id: 5, data: { workflowName: 'renamed copy', description: 'desc' } });
  expect(api.create).not.toHaveBeenCalled();
  expect(state.createModalOpen).toBe(false);
  expect(state.workflowKeyword).toBe('renamed copy');
  expect(state.workflowStatusFilter).toBe('all');
  await act(async () => state.handleOpenCreateModal());
  expect(state.workflowToCopy).toBeNull();
  expect(state.newWorkflowName).toBe('');
});

it('keeps the copy dialog open on a rejected name and prevents repeat submission while pending', async () => {
  api.copy.mockRejectedValue(new Error('工作流名称已存在'));
  await act(async () => state.handleOpenCopyModal(toWorkflow({ id: 5, workflowName: 'source' })));
  await act(async () => state.handleConfirmCreateWorkflow());
  expect(state.createModalOpen).toBe(true);
  expect(toast).toHaveBeenCalled();
  api.busy = true;
  await act(async () => state.setNewWorkflowName('other'));
  await act(async () => state.handleConfirmCreateWorkflow());
  expect(api.copy).toHaveBeenCalledTimes(1);
});
