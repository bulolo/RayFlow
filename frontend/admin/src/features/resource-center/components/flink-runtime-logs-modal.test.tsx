// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FlinkRuntimeLogsModal } from './flink-runtime-logs-modal';

let root: Root;
let client: QueryClient;
let unmounted = false;
const response = (data: unknown) =>
  new Response(JSON.stringify({ code: 0, data }), { headers: { 'Content-Type': 'application/json' } });
const processes = [
  { processType: 'JOB_MANAGER', processId: 'jm', displayName: 'JM', files: [{ name: 'jm.log' }] },
  { processType: 'TASK_MANAGER', processId: 'empty', displayName: 'No logs', files: [] },
];

beforeEach(() => {
  unmounted = false;
  notifyManager.setScheduler(queueMicrotask);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => {
  if (!unmounted) await act(async () => root.unmount());
  client.clear();
  notifyManager.setScheduler((callback) => setTimeout(callback, 0));
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});
async function render() {
  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(FlinkRuntimeLogsModal, {
          runtime: { id: 7, clusterName: 'test' },
          onOpenChange: vi.fn(),
        }),
      ),
    );
  });
}
async function until(assertion: () => void) {
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assertion();
  });
}

it('aborts an in-flight log request when the dialog unmounts', async () => {
  let signal: AbortSignal | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      if (!url.includes('/content')) return Promise.resolve(response({ processes }));
      signal = init.signal as AbortSignal;
      return new Promise<Response>((_resolve, reject) =>
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
      );
    }),
  );
  await render();
  await until(() => expect(signal).toBeDefined());
  await act(async () => root.unmount());
  unmounted = true;
  expect(signal?.aborted).toBe(true);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it('clears old content and truncation when switching to a process without files', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(
        response(url.includes('/content') ? { content: 'old log text', truncated: true } : { processes }),
      ),
    ),
  );
  await render();
  await until(() => expect(document.querySelector('pre')?.textContent).toContain('old log text'));
  await act(async () => {
    (document.querySelector('button[aria-label="进程"]') as HTMLButtonElement).click();
  });
  await act(async () => {
    const option = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]'))
      .find((item) => item.textContent === 'No logs');
    expect(option).toBeDefined();
    option!.click();
  });
  expect(document.querySelector('pre')?.textContent).toBe('暂无日志内容');
  expect(document.body.textContent).not.toContain('页面仅显示前 10 MB');
});
