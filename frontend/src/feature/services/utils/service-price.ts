export const MAX_SERVICE_PRICE = 9999999999;

export type PriceErrors = { basePriceMin?: string; basePriceMax?: string };

export function isServicePrice(value: string | null | undefined): boolean {
  return typeof value === "string" && /^\d+$/.test(value) &&
    Number(value) >= 1 && Number(value) <= MAX_SERVICE_PRICE;
}

export function hasValidServicePrices(min?: string | null, max?: string | null): boolean {
  return isServicePrice(min) && isServicePrice(max) && Number(min) < Number(max);
}

export function validateServicePrices(min: string, max: string, required: boolean): PriceErrors {
  if (!required && min === "" && max === "") return {};
  const errors: PriceErrors = {};
  const message = "Nhập số nguyên từ 1 đến 9.999.999.999 đồng.";
  if (!isServicePrice(min)) errors.basePriceMin = min === "" ? "Vui lòng nhập giá báo tối thiểu." : message;
  if (!isServicePrice(max)) errors.basePriceMax = max === "" ? "Vui lòng nhập giá tham khảo tối đa." : message;
  if (!errors.basePriceMin && !errors.basePriceMax && Number(min) >= Number(max)) {
    errors.basePriceMax = "Giá tham khảo tối đa phải lớn hơn giá báo tối thiểu.";
  }
  return errors;
}

export function formatServicePrice(value?: string | null): string {
  return value == null ? "Chưa cấu hình" : Number(value).toLocaleString("vi-VN") + " ₫";
}
