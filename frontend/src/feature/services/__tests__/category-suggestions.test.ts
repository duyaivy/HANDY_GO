import { describe, expect, it } from "vitest";
import { ServiceCategory, ServiceItem } from "../types";
import { resolveParentCategorySuggestions } from "../utils/category-suggestions";

const groupsA = [
  {
    key: "issue",
    label: "Nhóm A",
    selectionMode: "single" as const,
    options: ["Chip A"],
  },
];

const groupsB = [
  {
    key: "issue",
    label: "Nhóm B",
    selectionMode: "multiple" as const,
    options: ["Chip B1", "Chip B2"],
  },
];

const groupsC = [
  {
    key: "severity",
    label: "Nhóm C",
    selectionMode: "single" as const,
    options: ["Chip C"],
  },
];

const baseCategories: ServiceCategory[] = [
  { id: "cat-1", name: "Điện lạnh", suggestionGroups: groupsA },
  { id: "cat-2", name: "Điện nước", suggestionGroups: null },
];

const baseService: ServiceItem = {
  id: "svc-1",
  categoryId: "cat-1",
  name: "Sửa máy lạnh",
  description: null,
  iconUrl: null,
  isActive: true,
  suggestionGroups: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("resolveParentCategorySuggestions (P2-06)", () => {
  it("prefers fresh serviceDetail.category (B) over stale categories cache (A)", () => {
    const result = resolveParentCategorySuggestions({
      targetCategoryId: "cat-1",
      serviceDetail: {
        ...baseService,
        category: { id: "cat-1", name: "Điện lạnh", suggestionGroups: groupsB },
      },
      serviceDetailUpdatedAt: 2000,
      categories: baseCategories,
      categoriesUpdatedAt: 1000,
    });

    expect(result.suggestionGroups).toEqual(groupsB);
  });

  it("preserves explicit null from serviceDetail instead of falling back to stale cache A", () => {
    const result = resolveParentCategorySuggestions({
      targetCategoryId: "cat-1",
      serviceDetail: {
        ...baseService,
        category: { id: "cat-1", name: "Điện lạnh", suggestionGroups: null },
      },
      serviceDetailUpdatedAt: 2000,
      categories: baseCategories,
      categoriesUpdatedAt: 1000,
    });

    expect(result.suggestionGroups).toBeNull();
  });

  it("uses newer categories list or categoryDetail (C) when fresher than serviceDetail (A)", () => {
    const fromNewerList = resolveParentCategorySuggestions({
      targetCategoryId: "cat-1",
      serviceDetail: {
        ...baseService,
        category: { id: "cat-1", name: "Điện lạnh", suggestionGroups: groupsA },
      },
      serviceDetailUpdatedAt: 1000,
      categories: [{ id: "cat-1", name: "Điện lạnh", suggestionGroups: groupsC }],
      categoriesUpdatedAt: 3000,
    });
    expect(fromNewerList.suggestionGroups).toEqual(groupsC);

    const fromCategoryDetail = resolveParentCategorySuggestions({
      targetCategoryId: "cat-1",
      categoryDetail: { id: "cat-1", name: "Điện lạnh", suggestionGroups: groupsC },
      categoryDetailUpdatedAt: 4000,
      serviceDetail: {
        ...baseService,
        category: { id: "cat-1", name: "Điện lạnh", suggestionGroups: groupsA },
      },
      serviceDetailUpdatedAt: 2000,
      categories: baseCategories,
      categoriesUpdatedAt: 1000,
    });
    expect(fromCategoryDetail.suggestionGroups).toEqual(groupsC);
  });

  it("ignores old service category snapshot when targetCategoryId changes", () => {
    const result = resolveParentCategorySuggestions({
      targetCategoryId: "cat-2",
      serviceDetail: {
        ...baseService,
        categoryId: "cat-1",
        category: { id: "cat-1", name: "Điện lạnh", suggestionGroups: groupsB },
      },
      serviceDetailUpdatedAt: 5000,
      categories: baseCategories,
      categoriesUpdatedAt: 1000,
    });

    expect(result.categoryName).toBe("Điện nước");
    expect(result.suggestionGroups).toBeNull();
  });

  it("distinguishes undefined (unknown) from explicit null and falls back only on undefined", () => {
    const withUndefinedDetail = resolveParentCategorySuggestions({
      targetCategoryId: "cat-1",
      serviceDetail: {
        ...baseService,
        category: { id: "cat-1", name: "Điện lạnh" },
      },
      serviceDetailUpdatedAt: 5000,
      categories: baseCategories,
      categoriesUpdatedAt: 1000,
    });
    expect(withUndefinedDetail.suggestionGroups).toEqual(groupsA);
  });
});
