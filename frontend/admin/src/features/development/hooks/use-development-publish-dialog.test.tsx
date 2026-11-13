// @vitest-environment jsdom
'use client';
import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyJobForm } from '@/features/development/lib/job-forms';
import { useDevelopmentJobActions } from './use-development-job-actions';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

const mutation = () => ({ isPending: false, mutateAsync: vi.fn().mockResolvedValue({}) });
let root: Root;
let client: QueryClient;
let actions: ReturnType<typeof useDevelopmentJobActions>;
let options: Parameters<typeof useDevelopmentJobActions>[0];

function Harness() {
  const current = useDevelopmentJobActions(options);
  useLayoutEffect(() => { actions = current; });
  return null;
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  options = {
    cancelJob: mutation(), deleteJob: mutation(), forceCancelJob: mutation(),
    startJob: mutation(), debugJob: mutation(), publishJob: mutation(), createJob: mutation(),
    triggerSavepoint: mutation(), updateJob: mutation(),
    draft: { ...emptyJobForm(1), jobName: 'orders', content: 'SELECT 1' },
    selectedJob: { id: 7, jobName: 'orders', status: 'CREATED' }, selectedJobId: 7,
    jobsRefetch: vi.fn().mockResolvedValue(undefined), setConfirmDialog: vi.fn(),
    setSelectedJobId: vi.fn(), setSelectedOpsJobIds: vi.fn(),
  };
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>));
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('publish version dialog', () => {
  it('waits for toolbar confirmation before saving and publishing the draft with its remark', async () => {
    await act(async () => { await actions.handlePublish(); });
    expect(actions.publishDialog?.jobNames).toEqual(['orders']);
    expect(options.updateJob.mutateAsync).not.toHaveBeenCalled();
    expect(options.publishJob.mutateAsync).not.toHaveBeenCalled();
    await act(async () => actions.confirmPublishVersion('  修改 SQL\n调整并行度  '));
    expect(options.updateJob.mutateAsync).toHaveBeenCalledOnce();
    expect(options.publishJob.mutateAsync).toHaveBeenCalledWith({ id: 7, data: { remark: '修改 SQL\n调整并行度' } });
    expect(actions.publishDialog).toBeNull();
  });

  it('lets the user cancel a single list publish without writing anything', async () => {
    await act(async () => { await actions.handlePublishJob({ id: 9, jobName: 'daily' }); });
    expect(actions.publishDialog?.jobNames).toEqual(['daily']);
    await act(async () => actions.closePublishDialog());
    expect(actions.publishDialog).toBeNull();
    expect(options.publishJob.mutateAsync).not.toHaveBeenCalled();
  });

  it('publishes the selected list job with the entered remark without saving the open editor', async () => {
    await act(async () => { await actions.handlePublishJob({ id: 9, jobName: 'daily' }); });
    await act(async () => actions.confirmPublishVersion('更新依赖'));
    expect(options.publishJob.mutateAsync).toHaveBeenCalledWith({ id: 9, data: { remark: '更新依赖' } });
    expect(options.updateJob.mutateAsync).not.toHaveBeenCalled();
  });

  it('uses the same remark for every selected job and continues after one fails', async () => {
    vi.mocked(options.publishJob.mutateAsync).mockRejectedValueOnce(new Error('发布失败'));
    await act(async () => { await actions.handleBatchPublishJobs([{ id: 7, jobName: 'orders' }, { id: 9, jobName: 'daily' }]); });
    expect(actions.publishDialog?.jobNames).toEqual(['orders', 'daily']);
    expect(options.publishJob.mutateAsync).not.toHaveBeenCalled();
    await act(async () => actions.confirmPublishVersion('批量调整配置'));
    expect(options.publishJob.mutateAsync).toHaveBeenCalledTimes(2);
    expect(options.publishJob.mutateAsync).toHaveBeenNthCalledWith(1, { id: 7, data: { remark: '批量调整配置' } });
    expect(options.publishJob.mutateAsync).toHaveBeenNthCalledWith(2, { id: 9, data: { remark: '批量调整配置' } });
    expect(actions.publishDialog).toBeNull();
  });

  it('keeps the dialog open after a single publish fails so the user can retry', async () => {
    vi.mocked(options.publishJob.mutateAsync).mockRejectedValueOnce(new Error('发布失败'));
    await act(async () => { await actions.handlePublishJob({ id: 9, jobName: 'daily' }); });
    await act(async () => actions.confirmPublishVersion('更新依赖'));
    expect(actions.publishDialog).not.toBeNull();
    expect(actions.publishSubmitting).toBe(false);
    await act(async () => actions.confirmPublishVersion('更新依赖'));
    expect(actions.publishDialog).toBeNull();
  });

  it('keeps the versions panel direct publish path with its existing remark', async () => {
    await act(async () => actions.handlePublish('历史版本面板填写的备注'));
    expect(actions.publishDialog).toBeNull();
    expect(options.publishJob.mutateAsync).toHaveBeenCalledWith({ id: 7, data: { remark: '历史版本面板填写的备注' } });
  });
});
