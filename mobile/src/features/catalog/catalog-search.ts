export function normalizeCatalogSearch(value: string): string {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

export function matchesCatalogSearch(item: { name: string; description: string | null }, query: string): boolean {
  return normalizeCatalogSearch(item.name).includes(query)
    || normalizeCatalogSearch(item.description ?? '').includes(query);
}
