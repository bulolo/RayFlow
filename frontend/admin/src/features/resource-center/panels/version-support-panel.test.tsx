// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VersionSupportPanel } from './version-support-panel';

let root: Root;
let client: QueryClient;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  notifyManager.setScheduler((callback) => setTimeout(callback, 0));
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});
const response = () => new Response(JSON.stringify({ code: 0, data: {
  flinkVersion: '2.2.99', flinkLine: '2.2', source: '测试清单',
  components: [{ name: 'Paimon Flink Adapter', version: '9.8.7', purpose: '湖表读写', status: '可用 · 已配套' }],
  plannedVersions: [{ flinkVersion: '2.3.0', flinkLine: '2.3', source: '官方资料', checkedOn: '2026-09-16', components: [
    { name: 'Kafka SQL Connector', version: null, purpose: '尚无可用版本', status: '暂无官方版本', sourceUrl: 'https://flink.apache.org/downloads/' },
    { name: 'Flink Kubernetes Operator', version: '1.16.0', purpose: '待验收', status: '可用 · 官方支持' },
  ] }],
} }), { headers: { 'Content-Type': 'application/json' } });
async function render() {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(VersionSupportPanel))));
}
async function until(assertion: () => void) {
  await vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    assertion();
  });
}

it('uses server versions and separates configured versions from planned support and verification', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => response()));
  await render();
  await until(() => expect(document.body.textContent).toContain('Flink 2.2.99'));
  expect(document.body.textContent).toContain('9.8.7');
  expect(Array.from(document.querySelectorAll('span')).find((item) => item.textContent === '可用 · 已配套')?.className).toContain('text-emerald-700');
  expect(document.body.textContent).toContain('规划中 · 未验收');
  expect(document.querySelector('table')?.textContent).not.toContain('未记录');
  expect(document.querySelector('table')?.textContent).not.toContain('已验证');
  expect(document.querySelector('a[href="?tab=flink"]')).not.toBeNull();
  expect(document.body.textContent).toContain('可能清理旧包');
});

it('shows an error without fabricated version data and retries on request', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    .mockImplementation(async () => response());
  vi.stubGlobal('fetch', fetchMock);
  await render();
  await until(() => expect(document.querySelector('[role="alert"]')).not.toBeNull());
  expect(document.body.textContent).not.toContain('2.2.1');
  const button = Array.from(document.querySelectorAll('button')).find((item) => item.textContent === '重新加载');
  await act(async () => button?.click());
  await until(() => expect(document.body.textContent).toContain('9.8.7'));
});

it('copies an existing command without executing it', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => response()));
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  await render();
  await until(() => expect(document.body.textContent).toContain('下载与检查'));
  const moreCommands = document.querySelector('details');
  expect(moreCommands?.open).toBe(false);
  await act(async () => moreCommands?.querySelector('summary')?.click());
  expect(moreCommands?.open).toBe(true);
  const copy = document.querySelector<HTMLButtonElement>('button[aria-label="复制 make verify-flink-libs"]');
  await act(async () => copy?.click());
  expect(writeText).toHaveBeenCalledWith('make verify-flink-libs');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('switches version lines without leaking baseline dependencies or download commands into the planned list', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => response()));
  await render();
  await until(() => expect(document.body.textContent).toContain('9.8.7'));
  const plannedButton = document.querySelector<HTMLButtonElement>('button[aria-label="查看 Flink 2.3.x 配套清单"]');
  await act(async () => plannedButton?.click());
  expect(plannedButton?.getAttribute('aria-pressed')).toBe('true');
  const table = document.querySelector('table');
  expect(table?.textContent).toContain('Flink 2.3.0');
  expect(table?.textContent).toContain('暂无对应配套版本');
  expect(table?.textContent).toContain('1.16.0');
  expect(Array.from(table?.querySelectorAll('span') ?? []).find((item) => item.textContent === '可用 · 官方支持')?.className).toContain('text-emerald-700');
  expect(table?.textContent).not.toContain('9.8.7');
  expect(table?.querySelector('a')?.getAttribute('href')).toBe('https://flink.apache.org/downloads/');
  expect(document.body.textContent).toContain('资料核对：2026-09-16');
  expect(document.querySelector('button[aria-label="复制 make verify-flink-libs"]')).toBeNull();
  const currentButton = document.querySelector<HTMLButtonElement>('button[aria-label="查看 Flink 2.2.x 配套清单"]');
  await act(async () => currentButton?.click());
  expect(document.querySelector('table')?.textContent).toContain('9.8.7');
  expect(document.querySelector('button[aria-label="复制 make verify-flink-libs"]')).not.toBeNull();
});
