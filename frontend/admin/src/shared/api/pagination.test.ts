import { describe, expect, it, vi } from 'vitest';
import { collectAllPages } from '@/shared/api/pagination';

describe('collectAllPages', () => {
  it('collects every page and removes duplicate records by key', async () => {
    const fetchPage = vi.fn(async (page: number) => {
      if (page === 1) return { list: [{ id: 1 }, { id: 2 }], pagination: { pages: 2 } };
      return { list: [{ id: 2 }, { id: 3 }], pagination: { pages: 2 } };
    });

    await expect(collectAllPages(fetchPage, (item) => item.id, 2)).resolves.toEqual([
      { id: 1 },
      { id: 2 },
      { id: 3 },
    ]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('continues when a later response reports additional pages', async () => {
    const fetchPage = vi.fn(async (page: number) => ({
      list: [{ id: page }],
      pagination: { pages: page === 1 ? 2 : 3 },
    }));

    const result = await collectAllPages(fetchPage, (item) => item.id);

    expect(result).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });
});
