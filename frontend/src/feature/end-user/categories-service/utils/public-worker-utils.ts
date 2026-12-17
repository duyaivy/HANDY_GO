import type { PublicWorkerArea } from "../types/public-workers.types";

const reviewDateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const criterionTextMap: Record<string, string> = {
  good: "Tốt",
  neutral: "Bình thường",
  bad: "Chưa tốt",
  fast: "Nhanh",
  slow: "Chậm",
};

const REPEATED_SPECIALTY_PREFIX = /^thợ\s*chuyên\s*:\s*/i;

export function formatPublicAreaItem(area: PublicWorkerArea): string | null {
  const label = area.areaLabel?.trim();
  const radius =
    typeof area.radiusKm === "number" &&
    Number.isFinite(area.radiusKm) &&
    area.radiusKm > 0
      ? `${area.radiusKm} km`
      : null;

  if (label && radius) return `${label} (${radius})`;
  if (label) return label;
  if (radius) return `Phục vụ bán kính ${radius}`;
  return null;
}

export function formatPublicWorkerAreaList(areas: PublicWorkerArea[]): string[] {
  if (!Array.isArray(areas) || areas.length === 0) return [];
  return areas
    .map(formatPublicAreaItem)
    .filter((item): item is string => Boolean(item));
}

export function formatPublicWorkerAreas(areas: PublicWorkerArea[]): string {
  const formatted = formatPublicWorkerAreaList(areas);

  if (formatted.length === 0) {
    return "Chưa cập nhật khu vực";
  }

  if (formatted.length <= 2) {
    return formatted.join(" · ");
  }

  return `${formatted.slice(0, 2).join(" · ")} (+${formatted.length - 2} khu vực)`;
}

export function formatPublicSpecialtyTitle(
  rawTitle: string | null | undefined,
  fallback = "Dịch vụ HandyGo",
): string {
  const trimmed = rawTitle?.trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed.replace(REPEATED_SPECIALTY_PREFIX, "").trim();
  return cleaned || trimmed;
}

export function getPaginationRange(
  currentPage: number,
  totalPages: number,
): (number | "ellipsis-left" | "ellipsis-right")[] {
  const safeTotal = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, currentPage), safeTotal);
  const windowSize = 5;
  const start = Math.max(
    1,
    Math.min(safePage - Math.floor(windowSize / 2), safeTotal - windowSize + 1),
  );
  const end = Math.min(safeTotal, start + windowSize - 1);

  const pageNumbers = new Set<number>([1, safeTotal]);
  for (let p = start; p <= end; p += 1) {
    pageNumbers.add(p);
  }

  const sorted = [...pageNumbers].sort((a, b) => a - b);
  const items: (number | "ellipsis-left" | "ellipsis-right")[] = [];

  for (let index = 0; index < sorted.length; index += 1) {
    const number = sorted[index];
    const previous = sorted[index - 1];
    if (previous !== undefined && number - previous === 2) {
      items.push(previous + 1);
    } else if (previous !== undefined && number - previous > 2) {
      items.push(previous === 1 ? "ellipsis-left" : "ellipsis-right");
    }
    items.push(number);
  }

  return items;
}

export function formatPublicReviewDate(value: string | null | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : reviewDateFormatter.format(parsed);
}

export function formatCriterionValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  return criterionTextMap[normalized] ?? null;
}

export function safePublicMediaUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export function formatWorkerAverageRating(rating: number, ratingCount: number): string {
  if (ratingCount <= 0) return "Chưa có đánh giá";
  return rating.toFixed(1).replace(/\.0$/, "");
}
