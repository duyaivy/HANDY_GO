import { ServiceSuggestionGroup } from "@/shared/validators/suggestion-groups.schema";
import { ServiceCategory, ServiceItem } from "../types";

export interface CategoryDetailCandidate {
  id: string;
  name?: string | null;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
}

export interface ResolveParentCategorySuggestionsInput {
  targetCategoryId: string;
  categoryDetail?: CategoryDetailCandidate | null;
  categoryDetailUpdatedAt?: number;
  serviceDetail?: ServiceItem | null;
  serviceDetailUpdatedAt?: number;
  service?: ServiceItem | null;
  serviceUpdatedAt?: number;
  categories?: ServiceCategory[];
  categoriesUpdatedAt?: number;
}

export interface ResolvedParentCategorySuggestions {
  categoryName?: string;
  suggestionGroups: ServiceSuggestionGroup[] | null | undefined;
}

interface CandidateEntry {
  updatedAt: number;
  rank: number;
  name?: string;
  groups: ServiceSuggestionGroup[] | null;
}

/**
 * Resolves the authoritative parent category suggestionGroups for a target categoryId.
 *
 * Picks the freshest source by React Query update timestamp; when timestamps are equal
 * or absent (e.g. unit test fixtures), prefers:
 * categoryDetail > serviceDetail.category > service.category > categories list.
 * Distinguishes explicit `null` (configured empty) from `undefined` (not loaded).
 */
export function resolveParentCategorySuggestions({
  targetCategoryId,
  categoryDetail,
  categoryDetailUpdatedAt = 0,
  serviceDetail,
  serviceDetailUpdatedAt = 0,
  service,
  serviceUpdatedAt = 0,
  categories = [],
  categoriesUpdatedAt = 0,
}: ResolveParentCategorySuggestionsInput): ResolvedParentCategorySuggestions {
  const listCategory = categories.find((cat) => cat.id === targetCategoryId);

  const candidates: CandidateEntry[] = [];

  if (
    categoryDetail &&
    categoryDetail.id === targetCategoryId &&
    categoryDetail.suggestionGroups !== undefined
  ) {
    candidates.push({
      updatedAt: categoryDetailUpdatedAt,
      rank: 4,
      name: categoryDetail.name ?? undefined,
      groups: categoryDetail.suggestionGroups,
    });
  }

  if (
    serviceDetail &&
    serviceDetail.categoryId === targetCategoryId &&
    serviceDetail.category?.suggestionGroups !== undefined
  ) {
    candidates.push({
      updatedAt: serviceDetailUpdatedAt,
      rank: 3,
      name: serviceDetail.category.name,
      groups: serviceDetail.category.suggestionGroups,
    });
  }

  if (
    service &&
    service.categoryId === targetCategoryId &&
    service.category?.suggestionGroups !== undefined
  ) {
    candidates.push({
      updatedAt: serviceUpdatedAt,
      rank: 2,
      name: service.category.name,
      groups: service.category.suggestionGroups,
    });
  }

  if (listCategory && listCategory.suggestionGroups !== undefined) {
    candidates.push({
      updatedAt: categoriesUpdatedAt,
      rank: 1,
      name: listCategory.name,
      groups: listCategory.suggestionGroups,
    });
  }

  const fallbackName =
    (categoryDetail?.id === targetCategoryId
      ? (categoryDetail.name ?? undefined)
      : undefined) ??
    (serviceDetail?.categoryId === targetCategoryId
      ? serviceDetail.category?.name
      : undefined) ??
    (service?.categoryId === targetCategoryId
      ? service.category?.name
      : undefined) ??
    listCategory?.name;

  if (candidates.length === 0) {
    return {
      categoryName: fallbackName,
      suggestionGroups: undefined,
    };
  }

  candidates.sort((a, b) => b.updatedAt - a.updatedAt || b.rank - a.rank);

  return {
    categoryName: candidates[0].name ?? fallbackName,
    suggestionGroups: candidates[0].groups,
  };
}
