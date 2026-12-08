// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { PaimonBrowserSection } from './paimon-browser-section';

it('finds tables across collapsed databases without losing the selected table', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  const client = new QueryClient();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const base = '/api/paimon/catalogs/1/databases';
  const responses = new Map<string, unknown>([
    [base, [{ databaseName: 'default' }, { databaseName: 'sap' }, { databaseName: 'system' }]],
    [`${base}/default/tables`, [{ tableName: 'dwm_orders' }, { tableName: 'dim_customers' }]],
    [`${base}/sap/tables`, [{ tableName: 'dwm_stock' }]],
    [`${base}/system/tables`, [{ tableName: 'logs' }]],
    [`${base}/sap/tables/dwm_stock/definition`, {}],
  ]);
  const fetchMock = vi.fn(async (url: string) => {
    const data = responses.get(new URL(url, window.location.href).pathname);
    return Response.json({ code: 0, data });
  });
  vi.stubGlobal('fetch', fetchMock);

  const button = (name: string) => Array.from(container.querySelectorAll('button'))
    .find((element) => element.textContent?.trim() === name);
  const search = async (value: string) => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <PaimonBrowserSection catalog={{ id: 1, catalogName: 'lake' }} />
      </QueryClientProvider>,
    ));
    expect(container.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await search('  DWM  ');
    expect(button('dwm_orders')).toBeDefined();
    expect(button('dwm_stock')).toBeDefined();
    expect(button('dim_customers')).toBeUndefined();
    expect(container.textContent).not.toContain('system');

    await act(async () => button('dwm_stock')?.click());
    expect(container.textContent).toContain('lake.sap.dwm_stock');
    await search('unknown');
    expect(container.textContent).toContain('没有匹配的表');
    expect(container.textContent).toContain('lake.sap.dwm_stock');
    await search('');
    expect(button('dwm_stock')).toBeDefined();
    expect(button('dwm_orders')).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    client.clear();
    notifyManager.setScheduler((callback) => setTimeout(callback, 0));
    vi.unstubAllGlobals();
  }
});
