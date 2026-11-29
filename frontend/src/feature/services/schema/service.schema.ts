import type { ServiceItem } from "../types";

export type ServiceResType = ServiceItem & {
  category: {
    id: string;
    name: string;
    imageUrl: string | null;
  };
};
export type ServiceDetailResType = ServiceResType;

export type CreateServiceBodyType = Partial<ServicePriceRange> & {
  categoryId: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  isActive: boolean;
};
export type UpdateServiceBodyType = Partial<CreateServiceBodyType>;

type ServicePriceRange = { basePriceMin: number; basePriceMax: number };
export type ServicePriceInput = Record<keyof ServicePriceRange, string>;
export type ServicePriceErrors = Partial<ServicePriceInput>;

export function validateServicePriceRange(input: ServicePriceInput, required: boolean):
  | { prices: Partial<ServicePriceRange>; errors?: never }
  | { errors: ServicePriceErrors; prices?: never } {
  const min = input.basePriceMin.trim();
  const max = input.basePriceMax.trim();
  if (!required && !min && !max) return { prices: {} };

  const basePriceMin = Number(min);
  const basePriceMax = Number(max);
  const isWholeVnd = (value: string, amount: number) =>
    /^\d+(?:\.0+)?$/.test(value) && amount >= 1 && amount <= 9_999_999_999;
  const invalidAmount = "Vui lòng nhập số nguyên từ 1 đến 9.999.999.999 VNĐ.";
  const errors: ServicePriceErrors = {};
  if (!isWholeVnd(min, basePriceMin)) {
    errors.basePriceMin = min ? invalidAmount : "Vui lòng nhập giá báo tối thiểu.";
  }
  if (!isWholeVnd(max, basePriceMax)) {
    errors.basePriceMax = max ? invalidAmount : "Vui lòng nhập giá tham khảo tối đa.";
  }
  if (errors.basePriceMin || errors.basePriceMax) return { errors };
  if (basePriceMin >= basePriceMax) {
    return { errors: { basePriceMax: "Giá tham khảo tối đa phải lớn hơn giá báo tối thiểu." } };
  }
  return { prices: { basePriceMin, basePriceMax } };
}
