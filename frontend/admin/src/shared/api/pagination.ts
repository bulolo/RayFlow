type PageResult<T> = {
  list?: T[];
  pagination?: { pages?: number };
};

export async function collectAllPages<T, K>(
  fetchPage: (page: number, size: number) => Promise<PageResult<T>>,
  keyOf: (item: T) => K,
  pageSize = 200,
  concurrency = 4,
): Promise<T[]> {
  const first = await fetchPage(1, pageSize);
  const itemsByKey = new Map((first.list ?? []).map((item) => [keyOf(item), item]));
  let pages = Math.max(1, first.pagination?.pages ?? 1);
  let nextPage = 2;
  const batchSize = Number.isFinite(concurrency)
    ? Math.max(1, Math.floor(concurrency))
    : 4;

  while (nextPage <= pages) {
    const lastPage = Math.min(pages, nextPage + batchSize - 1);
    const pageNumbers = Array.from(
      { length: lastPage - nextPage + 1 },
      (_, index) => nextPage + index,
    );
    const responses = await Promise.all(pageNumbers.map((page) => fetchPage(page, pageSize)));
    for (const response of responses) {
      for (const item of response.list ?? []) itemsByKey.set(keyOf(item), item);
      pages = Math.max(pages, response.pagination?.pages ?? pages);
    }
    nextPage = lastPage + 1;
  }
  return Array.from(itemsByKey.values());
}
