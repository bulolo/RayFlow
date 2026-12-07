// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { getFlinkMonitoringConfig, listFlinkMonitoringLabels, queryFlinkMonitoringMetric } from '@/shared/api';
import { FlinkMonitoringDashboardDialog } from './flink-monitoring-plugin';

vi.mock('@/shared/api', () => ({
  getFlinkMonitoringConfig: vi.fn(),
  listFlinkMonitoringLabels: vi.fn(),
  queryFlinkMonitoringMetric: vi.fn(),
}));

it('shows why the local job cannot be monitored without selecting an unrelated namespace', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getFlinkMonitoringConfig).mockClear();
  vi.mocked(listFlinkMonitoringLabels).mockClear();
  vi.mocked(queryFlinkMonitoringMetric).mockClear();
  const unavailableReason = '当前作业使用 Standalone 运行时，没有关联 Kubernetes 命名空间。';
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(
      <FlinkMonitoringDashboardDialog open onOpenChange={() => {}} initialSelection={{ unavailableReason }} />,
    ));
    expect(document.body.textContent).toContain(unavailableReason);
    expect(getFlinkMonitoringConfig).not.toHaveBeenCalled();
    expect(listFlinkMonitoringLabels).not.toHaveBeenCalled();
    expect(queryFlinkMonitoringMetric).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each(['flink', 'flink-dev'])('opens a DIM job on the sampled Session deployment with runtime namespace %s', async (runtimeNamespace) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getFlinkMonitoringConfig).mockResolvedValue({ configured: true, namespaces: ['flink', 'flink-dev'] });
  vi.mocked(listFlinkMonitoringLabels).mockClear().mockImplementation(async ({ name }) => (
    name === 'namespace' ? ['flink'] : ['rayflow-session-t2-r8']
  ));
  vi.mocked(queryFlinkMonitoringMetric).mockClear().mockResolvedValue([] as unknown as Awaited<ReturnType<typeof queryFlinkMonitoringMetric>>);
  const flinkJobId = '200d7573342c0664a2ec26aa382207ce';
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(
      <FlinkMonitoringDashboardDialog
        open
        onOpenChange={() => {}}
        initialSelection={{ namespace: runtimeNamespace, jobName: 'dim-bpm-companies', sessionJob: true, flinkJobId }}
      />,
    ));
    expect(listFlinkMonitoringLabels).toHaveBeenNthCalledWith(1, { name: 'namespace', flinkJobId });
    expect(listFlinkMonitoringLabels).toHaveBeenNthCalledWith(2, { name: 'app', namespace: 'flink', flinkJobId });
    expect(queryFlinkMonitoringMetric).toHaveBeenCalledWith(expect.objectContaining({
      metric: 'recordsOut', namespace: 'flink', app: 'rayflow-session-t2-r8', flinkJobId,
    }));
    expect(document.body.textContent).toContain('dim-bpm-companies');
    expect(document.body.textContent).toContain('Session 集群共享资源');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('restores the selected range on reopen and expands the existing metric data', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getFlinkMonitoringConfig).mockResolvedValue({ configured: true, namespaces: ['flink'] });
  vi.mocked(listFlinkMonitoringLabels).mockResolvedValue(['example-deployment']);
  const now = Math.floor(Date.now() / 30_000) * 30;
  const clock = vi.spyOn(Date, 'now').mockReturnValue((now + 7) * 1000);
  const series = [{ values: [[now - 600, '1'], [now - 450, 'NaN'], [now - 300, '2']] }] as unknown as Awaited<ReturnType<typeof queryFlinkMonitoringMetric>>;
  vi.mocked(queryFlinkMonitoringMetric).mockResolvedValue(series);
  const root = createRoot(document.createElement('div'));
  const render = (open: boolean, hours?: string) => act(async () => {
    root.render(<FlinkMonitoringDashboardDialog open={open} onOpenChange={() => {}} initialSelection={{ deploymentName: 'example-deployment', hours }} />);
  });
  const range = () => document.querySelector<HTMLButtonElement>('button[aria-label="时间范围"]');
  try {
    await render(true);
    expect(range()?.textContent).toContain('最近 1 小时');
    await act(async () => range()?.click());
    const sixHours = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
      .find((option) => option.textContent === '最近 6 小时');
    await act(async () => sixHours?.click());
    expect(range()?.textContent).toContain('最近 6 小时');

    await render(false);
    vi.mocked(queryFlinkMonitoringMetric).mockClear();
    await render(true);
    expect(range()?.textContent).toContain('最近 6 小时');
    const queries = vi.mocked(queryFlinkMonitoringMetric).mock;
    expect(queries.calls.length).toBeGreaterThan(0);
    expect(queries.calls.every(([query]) => query.hours === 6 && query.end === now)).toBe(true);

    vi.mocked(queryFlinkMonitoringMetric).mockClear();
    clock.mockReturnValue((now + 22) * 1000);
    let completeRefresh!: () => void;
    vi.mocked(queryFlinkMonitoringMetric).mockReturnValue(new Promise((resolve) => {
      completeRefresh = () => resolve(series);
    }));
    const refresh = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === '刷新');
    await act(async () => refresh?.click());
    expect(queries.calls.length).toBeGreaterThan(0);
    expect(queries.calls.every(([query]) => query.end === now)).toBe(true);
    const heapChart = [...document.querySelectorAll('h3')].find((heading) => heading.textContent === 'TaskManager JVM 堆内存')?.closest('section');
    const heapPath = heapChart?.querySelector('path[stroke="#2563eb"]')?.getAttribute('d');
    expect(heapPath).toMatch(/^M /);
    expect(heapPath).not.toContain('NaN');
    await act(async () => completeRefresh());
    vi.mocked(queryFlinkMonitoringMetric).mockResolvedValue(series);

    vi.mocked(queryFlinkMonitoringMetric).mockClear();
    const zoomButton = document.querySelector<HTMLButtonElement>('button[aria-label="放大查看 作业重启次数"]');
    expect(zoomButton).not.toBeNull();
    await act(async () => zoomButton?.click());
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(2);
    const zoom = document.querySelectorAll('[role="dialog"]')[1];
    expect(zoom?.querySelector('h2')?.textContent).toBe('作业重启次数');
    expect(zoom?.textContent).not.toContain('暂无指标数据');
    expect(queryFlinkMonitoringMetric).not.toHaveBeenCalled();
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })));
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(range()?.textContent).toContain('最近 6 小时');

    await render(false);
    await render(true, '24');
    expect(range()?.textContent).toContain('最近 24 小时');
  } finally {
    await act(async () => root.unmount());
    clock.mockRestore();
    window.localStorage.clear();
    vi.unstubAllGlobals();
  }
});
