export function normalizeFilterValues<T extends string>(
  values: readonly T[] | undefined,
): T[] | undefined {
  return values?.length ? [...new Set(values)].sort() : undefined;
}
