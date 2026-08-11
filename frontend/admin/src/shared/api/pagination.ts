type PageResult<T> = {
  list?: T[];
  pagination?: { pages?: number };
};

export async function collectAllPages<T, K>(
  fetchPage: (page: number, size: number) => Promise<PageResult<T>>,
  keyOf: (item: T) => K,
  pageSize = 200,
): Promise<T[]> {
  const first = await fetchPage(1, pageSize);
  const itemsByKey = new Map((first.list ?? []).map((item) => [keyOf(item), item]));
  let pages = Math.max(1, first.pagination?.pages ?? 1);
  for (let page = 2; page <= pages; page += 1) {
    const response = await fetchPage(page, pageSize);
    for (const item of response.list ?? []) itemsByKey.set(keyOf(item), item);
    pages = Math.max(pages, response.pagination?.pages ?? pages);
  }
  return Array.from(itemsByKey.values());
}
