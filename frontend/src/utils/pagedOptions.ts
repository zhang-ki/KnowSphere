interface OptionPage<T> {
  items: T[];
  total: number;
}

/** Deduplicate shifting pages and stop on stalled pagination or cancellation. */
export async function loadPagedOptions<T extends { id: string }>(
  fetchPage: (page: number) => Promise<OptionPage<T>>,
  signal: AbortSignal,
  maxPages = 50
) {
  const byId = new Map<string, T>();
  let total = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    signal.throwIfAborted();
    const result = await fetchPage(page);
    signal.throwIfAborted();
    const before = byId.size;
    for (const item of result.items) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    total = Math.max(total, result.total, byId.size);
    if (byId.size >= total || byId.size === before) break;
  }
  return { byId, total, complete: byId.size >= total };
}
