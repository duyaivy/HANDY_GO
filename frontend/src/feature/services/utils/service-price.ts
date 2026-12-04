import { HttpError } from "@/shared/api/http";
import { ServiceItem } from "../types";
import { CreateServiceBodyType, UpdateServiceBodyType } from "../schema/service.schema";

export const MIN_SERVICE_PRICE = 1;
export const MAX_SERVICE_PRICE = 9_999_999_999;
export const UNCONFIGURED_PRICE_LABEL = "Chưa cấu hình";

export type ServiceFormFieldName =
  | "name"
  | "categoryId"
  | "description"
  | "basePriceMin"
  | "basePriceMax"
  | "isActive";

export type ServiceFormFieldErrors = Partial<Record<ServiceFormFieldName, string>>;

type ParsedPriceResult =
  | { isEmpty: true }
  | { isEmpty: false; value: number }
  | { isEmpty: false; error: string };

/**
 * Formats a nullable service price string or number in VND (`150.000 ₫`)
 * or returns `"Chưa cấu hình"` when null, empty, or invalid.
 */
export function formatServicePriceVnd(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) {
    return UNCONFIGURED_PRICE_LABEL;
  }

  const trimmed = String(value).trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return UNCONFIGURED_PRICE_LABEL;
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return UNCONFIGURED_PRICE_LABEL;
  }

  return `${new Intl.NumberFormat("vi-VN").format(parsed)} ₫`;
}

/**
 * Converts a stored nullable price value to an editable form input string.
 */
export function toEditablePriceString(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).trim();
}

/**
 * Parses and validates a raw VND price input string against integer and range rules.
 */
export function parseServicePriceInput(raw: string): ParsedPriceResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { isEmpty: true };
  }

  if (/[.,]/.test(trimmed)) {
    return {
      isEmpty: false,
      error: "Giá phải là số nguyên VND (không chứa phần thập phân hoặc dấu phân cách).",
    };
  }

  if (!/^-?\d+$/.test(trimmed)) {
    return {
      isEmpty: false,
      error: "Giá phải là số nguyên VND hợp lệ.",
    };
  }

  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_SERVICE_PRICE ||
    parsed > MAX_SERVICE_PRICE
  ) {
    return {
      isEmpty: false,
      error: "Giá phải là số nguyên từ 1 đến 9.999.999.999 VND.",
    };
  }

  return { isEmpty: false, value: parsed };
}

/**
 * Returns true only when both prices are present, valid VND integers, and min < max.
 */
export function hasValidConfiguredPricePair(
  service: Pick<ServiceItem, "basePriceMin" | "basePriceMax">,
): boolean {
  const minParsed = parseServicePriceInput(toEditablePriceString(service.basePriceMin));
  const maxParsed = parseServicePriceInput(toEditablePriceString(service.basePriceMax));

  if (
    minParsed.isEmpty ||
    "error" in minParsed ||
    maxParsed.isEmpty ||
    "error" in maxParsed
  ) {
    return false;
  }

  return minParsed.value < maxParsed.value;
}

function validatePricePair(params: {
  minInput: string;
  maxInput: string;
  requirePair: boolean;
  disallowClearingConfigured?: { hadMin: boolean; hadMax: boolean };
}): {
  fieldErrors: ServiceFormFieldErrors;
  minValue?: number;
  maxValue?: number;
} {
  const { minInput, maxInput, requirePair, disallowClearingConfigured } = params;
  const fieldErrors: ServiceFormFieldErrors = {};

  const minParsed = parseServicePriceInput(minInput);
  const maxParsed = parseServicePriceInput(maxInput);

  if (!minParsed.isEmpty && "error" in minParsed) {
    fieldErrors.basePriceMin = minParsed.error;
  }
  if (!maxParsed.isEmpty && "error" in maxParsed) {
    fieldErrors.basePriceMax = maxParsed.error;
  }

  const hasAnyInput = !minParsed.isEmpty || !maxParsed.isEmpty;
  const hadPreviouslyConfigured = Boolean(
    disallowClearingConfigured &&
      (disallowClearingConfigured.hadMin || disallowClearingConfigured.hadMax),
  );

  if (requirePair || hasAnyInput || hadPreviouslyConfigured) {
    if (minParsed.isEmpty) {
      fieldErrors.basePriceMin = requirePair
        ? "Vui lòng nhập giá báo tối thiểu."
        : "Vui lòng nhập đủ giá báo tối thiểu và giá tham khảo tối đa.";
    }
    if (maxParsed.isEmpty) {
      fieldErrors.basePriceMax = requirePair
        ? "Vui lòng nhập giá tham khảo tối đa."
        : "Vui lòng nhập đủ giá báo tối thiểu và giá tham khảo tối đa.";
    }
  }

  const minValue =
    !minParsed.isEmpty && !("error" in minParsed) ? minParsed.value : undefined;
  const maxValue =
    !maxParsed.isEmpty && !("error" in maxParsed) ? maxParsed.value : undefined;

  if (
    minValue !== undefined &&
    maxValue !== undefined &&
    minValue >= maxValue
  ) {
    fieldErrors.basePriceMax =
      "Giá tham khảo tối đa phải lớn hơn giá báo tối thiểu.";
  }

  return { fieldErrors, minValue, maxValue };
}

export interface CreateServiceValidationInput {
  name: string;
  categoryId: string;
  description: string;
  iconUrl: string | null;
  isActive: boolean;
  basePriceMinInput: string;
  basePriceMaxInput: string;
}

export type ServiceValidationResult<TBody> =
  | { success: true; body: TBody }
  | { success: false; fieldErrors: ServiceFormFieldErrors; formError?: string };

/**
 * Validates create form values and produces a request payload matching the backend DTO
 * (omitting price keys when inactive and both inputs are empty).
 */
export function validateAndBuildCreateServiceBody(
  input: CreateServiceValidationInput,
): ServiceValidationResult<CreateServiceBodyType> {
  const fieldErrors: ServiceFormFieldErrors = {};
  const trimmedName = input.name.trim();

  if (!trimmedName) {
    fieldErrors.name = "Vui lòng nhập tên dịch vụ.";
  }
  if (!input.categoryId) {
    fieldErrors.categoryId = "Vui lòng chọn danh mục.";
  }

  const priceCheck = validatePricePair({
    minInput: input.basePriceMinInput,
    maxInput: input.basePriceMaxInput,
    requirePair: input.isActive,
  });

  Object.assign(fieldErrors, priceCheck.fieldErrors);

  if (Object.keys(fieldErrors).length > 0) {
    return { success: false, fieldErrors };
  }

  const body: CreateServiceBodyType = {
    name: trimmedName,
    categoryId: input.categoryId,
    description: input.description.trim() || null,
    iconUrl: input.iconUrl,
    isActive: input.isActive,
  };

  if (priceCheck.minValue !== undefined && priceCheck.maxValue !== undefined) {
    body.basePriceMin = priceCheck.minValue;
    body.basePriceMax = priceCheck.maxValue;
  }

  return { success: true, body };
}

export interface EditServiceValidationInput {
  service: ServiceItem;
  name: string;
  categoryId: string;
  description: string;
  iconUrl: string | null;
  isActive: boolean;
  basePriceMinInput: string;
  basePriceMaxInput: string;
}

/**
 * Validates edit form values and builds a minimal PATCH payload:
 * - Omits unchanged prices and unchanged `isActive` so legacy records missing prices can update metadata.
 * - Requires a valid complete price pair when changing prices or activating the service.
 */
export function validateAndBuildEditServiceBody(
  input: EditServiceValidationInput,
): ServiceValidationResult<UpdateServiceBodyType> {
  const { service } = input;
  const fieldErrors: ServiceFormFieldErrors = {};
  const trimmedName = input.name.trim();

  if (!trimmedName) {
    fieldErrors.name = "Vui lòng nhập tên dịch vụ.";
  }
  if (!input.categoryId) {
    fieldErrors.categoryId = "Vui lòng chọn danh mục.";
  }

  const initialMinStr = toEditablePriceString(service.basePriceMin);
  const initialMaxStr = toEditablePriceString(service.basePriceMax);
  const currentMinStr = input.basePriceMinInput.trim();
  const currentMaxStr = input.basePriceMaxInput.trim();

  const pricesChanged =
    currentMinStr !== initialMinStr || currentMaxStr !== initialMaxStr;
  const isActiveChanged = input.isActive !== service.isActive;
  const isActivating = !service.isActive && input.isActive;

  // Validate price fields whenever the user changes prices or activates the service.
  // If both prices and activation are untouched on a legacy record, skip strict price
  // requirement so name/description/icon edits succeed without sending price fields.
  let minValue: number | undefined;
  let maxValue: number | undefined;

  if (pricesChanged || isActivating) {
    const priceCheck = validatePricePair({
      minInput: input.basePriceMinInput,
      maxInput: input.basePriceMaxInput,
      requirePair: isActivating || pricesChanged,
      disallowClearingConfigured: {
        hadMin: Boolean(initialMinStr),
        hadMax: Boolean(initialMaxStr),
      },
    });
    Object.assign(fieldErrors, priceCheck.fieldErrors);
    minValue = priceCheck.minValue;
    maxValue = priceCheck.maxValue;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { success: false, fieldErrors };
  }

  const body: UpdateServiceBodyType = {
    name: trimmedName,
    categoryId: input.categoryId,
    description: input.description.trim() || null,
    iconUrl: input.iconUrl,
  };

  if (isActiveChanged) {
    body.isActive = input.isActive;
  }

  if (pricesChanged && minValue !== undefined && maxValue !== undefined) {
    body.basePriceMin = minValue;
    body.basePriceMax = maxValue;
  }

  return { success: true, body };
}

function normalizeFieldErrorValue(raw: unknown): string | undefined {
  if (typeof raw === "string") {
    return raw.trim() || undefined;
  }
  if (Array.isArray(raw)) {
    const first = raw.find((item) => typeof item === "string" && item.trim());
    return typeof first === "string" ? first.trim() : undefined;
  }
  return undefined;
}

const VALID_FIELD_NAMES = new Set<ServiceFormFieldName>([
  "name",
  "categoryId",
  "description",
  "basePriceMin",
  "basePriceMax",
  "isActive",
]);

function parseFieldErrorsFromPayload(data: unknown): ServiceFormFieldErrors {
  const result: ServiceFormFieldErrors = {};
  if (!data || typeof data !== "object") {
    return result;
  }

  const rawFieldErrors =
    "fieldErrors" in data
      ? (data as { fieldErrors?: unknown }).fieldErrors
      : undefined;

  if (Array.isArray(rawFieldErrors)) {
    for (const entry of rawFieldErrors) {
      if (!entry || typeof entry !== "object") continue;
      const field = (entry as { field?: unknown }).field;
      const message = (entry as { message?: unknown }).message;
      if (
        typeof field === "string" &&
        VALID_FIELD_NAMES.has(field as ServiceFormFieldName) &&
        typeof message === "string" &&
        message.trim()
      ) {
        result[field as ServiceFormFieldName] = message.trim();
      }
    }
    return result;
  }

  if (rawFieldErrors && typeof rawFieldErrors === "object") {
    for (const [key, value] of Object.entries(
      rawFieldErrors as Record<string, unknown>,
    )) {
      if (!VALID_FIELD_NAMES.has(key as ServiceFormFieldName)) continue;
      const msg = normalizeFieldErrorValue(value);
      if (msg) {
        result[key as ServiceFormFieldName] = msg;
      }
    }
  }

  return result;
}

export interface ExtractedServiceError {
  formError: string;
  fieldErrors: ServiceFormFieldErrors;
  shouldRefresh: boolean;
}

/**
 * Extracts structured inline field errors and user-friendly alert messages
 * from backend HttpError payloads (400 VALIDATION_ERROR / INVALID_CATALOG_PRICE_RANGE,
 * 401, 403, 404, 409 CONFLICT).
 */
export function extractServiceApiError(
  error: unknown,
  fallbackMessage: string,
): ExtractedServiceError {
  if (error instanceof HttpError) {
    const payload = error.payload ?? {};
    const code = typeof payload.code === "string" ? payload.code : undefined;
    const message =
      typeof payload.message === "string" ? payload.message.trim() : "";
    const fieldErrors = parseFieldErrorsFromPayload(payload.data);

    if (error.status === 401) {
      return {
        formError:
          "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.",
        fieldErrors,
        shouldRefresh: false,
      };
    }

    if (error.status === 403) {
      return {
        formError:
          message || "Bạn không có quyền thực hiện thao tác với dịch vụ này.",
        fieldErrors,
        shouldRefresh: false,
      };
    }

    if (error.status === 404) {
      return {
        formError:
          message || "Không tìm thấy dịch vụ hoặc danh mục tương ứng.",
        fieldErrors,
        shouldRefresh: true,
      };
    }

    if (error.status === 409) {
      return {
        formError:
          message ||
          "Dữ liệu dịch vụ đã thay đổi hoặc bị xung đột. Vui lòng tải lại dữ liệu mới nhất trước khi lưu.",
        fieldErrors,
        shouldRefresh: true,
      };
    }

    if (code === "INVALID_CATALOG_PRICE_RANGE") {
      const rangeMessage =
        message ||
        "Khoảng giá không hợp lệ. Giá báo tối thiểu phải nhỏ hơn giá tham khảo tối đa.";
      if (!fieldErrors.basePriceMin && !fieldErrors.basePriceMax) {
        fieldErrors.basePriceMax = rangeMessage;
      }
      return {
        formError: rangeMessage,
        fieldErrors,
        shouldRefresh: false,
      };
    }

    if (
      code === "VALIDATION_ERROR" &&
      Object.keys(fieldErrors).length > 0
    ) {
      return {
        formError: message || "Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.",
        fieldErrors,
        shouldRefresh: false,
      };
    }

    return {
      formError: message || fallbackMessage,
      fieldErrors,
      shouldRefresh: false,
    };
  }

  if (error instanceof Error) {
    return {
      formError: error.message || fallbackMessage,
      fieldErrors: {},
      shouldRefresh: false,
    };
  }

  return {
    formError: fallbackMessage,
    fieldErrors: {},
    shouldRefresh: false,
  };
}
