/**
 * Parses a single value, comma-separated string, or string array query parameter
 * into a deduplicated array for DTO validation (`@Transform`).
 *
 * Preserves empty tokens (e.g. `'a,'`, `'   '`, `','`, `['a', '']`) so strict
 * `@IsIn` / `@IsEnum` / `@IsUUID` / `@ArrayNotEmpty` validators reject malformed inputs.
 */
export function parseMultiSelectQuery(value: unknown): unknown {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || value === '') {
    return [];
  }

  const rawItems = Array.isArray(value) ? value : [value];
  if (rawItems.length === 0) {
    return [];
  }

  const expanded: unknown[] = [];
  for (const item of rawItems) {
    if (typeof item === 'string') {
      expanded.push(...item.split(',').map((part) => part.trim()));
    } else {
      expanded.push(item);
    }
  }

  return Array.from(new Set(expanded));
}

/**
 * Normalizes a multi-select query value (already-transformed array, single string,
 * or comma-separated string) into a deduplicated array of non-empty strings.
 */
export function normalizeMultiSelectValues<T extends string>(
  value?: T | readonly T[] | null,
): T[] {
  if (value === undefined || value === null) {
    return [];
  }

  const rawItems: unknown[] = Array.isArray(value) ? [...value] : [value];
  const normalized: T[] = [];
  const seen = new Set<string>();

  for (const item of rawItems) {
    if (typeof item !== 'string') {
      continue;
    }
    for (const part of item.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length === 0 || seen.has(trimmed)) {
        continue;
      }
      seen.add(trimmed);
      normalized.push(trimmed as T);
    }
  }

  return normalized;
}

/**
 * Converts normalized multi-select values into a Prisma scalar equality filter
 * (when 1 value) or `{ in: values }` (when >1 values), or `undefined` if empty.
 */
export function toPrismaMultiFilter<T extends string>(
  values: readonly T[],
): T | { in: T[] } | undefined {
  if (values.length === 0) {
    return undefined;
  }
  if (values.length === 1) {
    return values[0];
  }
  return { in: [...values] };
}
