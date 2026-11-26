// @vitest-environment jsdom
'use client';

import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { DevelopmentConfirmDialogState } from '@/features/development/types';
import { customGroupsStorageKey } from '@/features/development/lib/job-groups';
import { TENANT_HEADER } from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';
import { useDevelopmentJobGroups } from './use-development-job-groups';

function DirectoryImport() {
  const [confirmDialog, setConfirmDialog] = useState<DevelopmentConfirmDialogState | null>(null);
  const groups = useDevelopmentJobGroups({
    confirmDialog, setConfirmDialog, currentJobs: [], groupKeys: [],
    jobsRefetch: async () => {}, deleteJobImmediately: async () => {}, onDeleteJob: async () => {},
    onOpenCreateJob: () => {}, selectedJobId: null, setSelectedJobId: () => {}, setJobGroupOverrides: () => {},
    updateJobGroup: { mutateAsync: async () => {} }, moveJobGroup: { mutateAsync: async () => {} },
  });
  return <>
    <button onClick={groups.confirmLegacyGroupsImport}>发现 {groups.legacyGroupCount} 个旧目录</button>
    {confirmDialog && <button onClick={() => void groups.handleConfirmSubmit()}>确认导入</button>}
  </>;
}

it('waits for confirmation and preserves only the local directories whose import failed', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  const storageKey = customGroupsStorageKey('beta');
  window.localStorage.setItem(storageKey, JSON.stringify(['old-a', 'old-b']));
  document.cookie = 'XSRF-TOKEN=test-token';
  const initial = useTenantStore.getState();
  useTenantStore.setState({ selectedTenantSlug: 'beta' });

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.method !== 'POST') return Response.json({ code: 0, data: [] });
    const group = JSON.parse(String(init.body)).jobGroup;
    return group === 'old-a'
      ? Response.json({ code: 0, data: null })
      : Response.json({ code: 403, msg: '测试拒绝' }, { status: 403 });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement('div');
  const root = createRoot(container);
  const submitted = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  try {
    await act(async () => {
      root.render(<QueryClientProvider client={client}><DirectoryImport /></QueryClientProvider>);
    });
    expect(container.textContent).toContain('发现 2 个旧目录');
    expect(submitted()).toHaveLength(0);
    await act(async () => container.querySelector('button')?.click());
    expect(submitted()).toHaveLength(0);
    await act(async () => {
      const confirmButton = container.querySelectorAll('button')[1];
      confirmButton?.click();
      confirmButton?.click();
    });

    expect(submitted()).toHaveLength(2);
    expect(submitted().map(([, init]) => new Headers(init?.headers).get(TENANT_HEADER))).toEqual(['beta', 'beta']);
    expect(JSON.parse(window.localStorage.getItem(storageKey) ?? '[]')).toEqual(['old-b']);
    expect(container.textContent).toContain('发现 1 个旧目录');
  } finally {
    await act(async () => root.unmount());
    client.clear();
    useTenantStore.setState(initial);
    window.localStorage.removeItem(storageKey);
    document.cookie = 'XSRF-TOKEN=; max-age=0';
    fetchMock.mockRestore();
    notifyManager.setScheduler((callback) => setTimeout(callback, 0));
    vi.unstubAllGlobals();
  }
});
