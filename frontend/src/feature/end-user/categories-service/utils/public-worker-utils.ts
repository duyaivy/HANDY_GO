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

export function formatPublicWorkerAreas(areas: PublicWorkerArea[]): string {
  if (!Array.isArray(areas) || areas.length === 0) {
    return "Chưa cập nhật khu vực";
  }

  const formatted = areas
    .map((area) => {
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
    })
    .filter((item): item is string => Boolean(item));

  if (formatted.length === 0) {
    return "Chưa cập nhật khu vực";
  }

  if (formatted.length <= 2) {
    return formatted.join(" · ");
  }

  return `${formatted.slice(0, 2).join(" · ")} (+${formatted.length - 2})`;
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
