// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { PaimonSqlPreview } from './paimon-sql-preview';

const { queryPaimonTableSql } = vi.hoisted(() => ({ queryPaimonTableSql: vi.fn() }));
vi.mock('@/shared/api', () => ({ queryPaimonTableSql }));

it('keeps the SQL editor available after a failed query and renders a successful retry', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  notifyManager.setScheduler(queueMicrotask);
  const client = new QueryClient();
  const container = document.createElement('div');
  const root = createRoot(container);
  const query = 'SELECT * FROM `lake`.`analytics`.`orders` LIMIT 100;';
  queryPaimonTableSql
    .mockRejectedValueOnce(new Error('SQL Gateway 暂不可用'))
    .mockResolvedValueOnce({
      databaseName: 'analytics',
      tableName: 'orders',
      columns: [{ name: 'order_id' }],
      data: [{ order_id: 42 }],
    });

  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <PaimonSqlPreview catalogId={13} catalogName="lake" databaseName="analytics" tableName="orders" hidden={false} />
        </QueryClientProvider>,
      );
    });

    const executeButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === '执行 SQL');
    expect(executeButton).toBeDefined();
    await act(async () => executeButton?.click());
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('SQL Gateway 暂不可用');
    });
    expect(container.querySelector('textarea')?.value).toBe(query);

    await act(async () => executeButton?.click());
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector('td')?.textContent).toBe('42');
    });
    expect(queryPaimonTableSql).toHaveBeenLastCalledWith(13, 'analytics', 'orders', { sql: query, limit: 100 });
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    client.clear();
    notifyManager.setScheduler((callback) => setTimeout(callback, 0));
    vi.unstubAllGlobals();
  }
});
