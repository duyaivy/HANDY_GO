function pageData(data: unknown): unknown {
  if (data && typeof data === 'object' && 'data' in data && !('items' in data)) {
    return data.data;
  }
  return data;
}

export function orderPageItems<T>(data: unknown): T[] | undefined {
  const page = pageData(data);
  if (Array.isArray(page)) {
    return page;
  }
  if (page && typeof page === 'object' && 'items' in page && Array.isArray(page.items)) {
    return page.items;
  }
}

export function extractItems<T>(data: unknown): T[] {
  return orderPageItems<T>(data) ?? [];
}

export function getNextPageFromResponse(data: unknown): number | undefined {
  const page = pageData(data);
  if (page && typeof page === 'object' && 'page' in page && 'totalPages' in page
    && typeof page.page === 'number' && typeof page.totalPages === 'number' && page.page < page.totalPages) {
    return page.page + 1;
  }
}
