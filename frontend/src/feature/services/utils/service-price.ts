import { HttpError } from "@/shared/api/http";
import {
  ServiceSuggestionGroup,
  areSuggestionGroupsEqual,
  normalizeStoredSuggestionGroups,
} from "@/shared/validators/suggestion-groups.schema";
import { ServiceItem } from "../types";
import { CreateServiceBodyType, UpdateServiceBodyType } from "../schema/service.schema";

export const MIN_SERVICE_PRICE = 1;
export const MAX_SERVICE_PRICE = 9_999_999_999;
export const UNCONFIGURED_PRICE_LABEL = "Chưa cấu hình";
export const INVALID_PRICE_LABEL = "Giá không hợp lệ";

export type ServiceFormFieldName =
  | "name"
  | "categoryId"
  | "description"
  | "basePriceMin"
  | "basePriceMax"
  | "inspectionFee"
  | "isActive"
  | "suggestionGroups";

export type ServiceFormFieldErrors = Partial<Record<ServiceFormFieldName, string>>;

type ParsedPriceResult =
  | { isEmpty: true }
  | { isEmpty: false; value: number }
  | { isEmpty: false; error: string };

/**
 * Formats a nullable service price string or number in VND (`150.000 ₫`),
 * `"Chưa cấu hình"` when missing, or `"Giá không hợp lệ"` when outside
 * the `1..9_999_999_999` whole-integer VND constraint.
 */
export function formatServicePriceVnd(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) {
    return UNCONFIGURED_PRICE_LABEL;
  }

  const parsed = parseServicePriceInput(String(value));
  if (parsed.isEmpty) {
    return UNCONFIGURED_PRICE_LABEL;
  }
  if ("error" in parsed) {
    return INVALID_PRICE_LABEL;
  }

  return `${new Intl.NumberFormat("vi-VN").format(parsed.value)} ₫`;
}

export function isPlaceholderPriceLabel(formatted: string): boolean {
  return (
    formatted === UNCONFIGURED_PRICE_LABEL ||
    formatted === INVALID_PRICE_LABEL
  );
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
export function parseInspectionFeeInput(raw: string): ParsedPriceResult {
  const trimmed = raw.trim();
  if (!trimmed) return { isEmpty: true };
  if (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(Number(trimmed)) || Number(trimmed) > MAX_SERVICE_PRICE) {
    return { isEmpty: false, error: "Phí khảo sát phải là số nguyên từ 0 đến 9.999.999.999 VND." };
  }
  return { isEmpty: false, value: Number(trimmed) };
}

export function formatInspectionFee(value: string | number | null | undefined): string {
  const parsed = parseInspectionFeeInput(toEditablePriceString(value));
  if (parsed.isEmpty) return "Chưa áp dụng khảo sát";
  if ("error" in parsed) return INVALID_PRICE_LABEL;
  if (parsed.value === 0) return "0 ₫ (khảo sát miễn phí)";
  return `${new Intl.NumberFormat("vi-VN").format(parsed.value)} ₫`;
}

function comparableInspectionFee(value: string | number | null | undefined): number | string | null {
  const raw = toEditablePriceString(value);
  const parsed = parseInspectionFeeInput(raw);
  return parsed.isEmpty ? null : "error" in parsed ? raw : parsed.value;
}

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
 * Parses a stored/nullable price value into a valid integer or null.
 */
export function parseStoredPriceNumber(
  value: string | number | null | undefined,
): number | null {
  const parsed = parseServicePriceInput(toEditablePriceString(value));
  if (parsed.isEmpty || "error" in parsed) {
    return null;
  }
  return parsed.value;
}

/**
 * Returns true only when both prices are present, valid VND integers, and min < max.
 */
export function hasValidConfiguredPricePair(
  service: Pick<ServiceItem, "basePriceMin" | "basePriceMax">,
): boolean {
  const minNum = parseStoredPriceNumber(service.basePriceMin);
  const maxNum = parseStoredPriceNumber(service.basePriceMax);

  return minNum !== null && maxNum !== null && minNum < maxNum;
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
  inspectionFeeInput?: string;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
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
  const fee = parseInspectionFeeInput(input.inspectionFeeInput ?? "");
  if (!fee.isEmpty && "error" in fee) fieldErrors.inspectionFee = fee.error;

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

  if (!fee.isEmpty && "value" in fee) body.inspectionFee = fee.value;

  if (input.suggestionGroups !== undefined) {
    body.suggestionGroups = normalizeStoredSuggestionGroups(
      input.suggestionGroups,
    );
  }

  return { success: true, body };
}

export interface EditServiceValidationInput {
  service: ServiceItem;
  name: string;
  categoryId: string;
  description: string;
  iconUrl: string | null;
  iconChanged?: boolean;
  isActive: boolean;
  basePriceMinInput: string;
  basePriceMaxInput: string;
  inspectionFeeInput?: string;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
}

export type EditServiceValidationResult =
  | { success: true; body: UpdateServiceBodyType; hasChanges: boolean }
  | { success: false; fieldErrors: ServiceFormFieldErrors; formError?: string };

function didSinglePriceChange(
  rawInput: string,
  baselineRaw: string,
  baselineNum: number | null,
): boolean {
  const trimmedInput = rawInput.trim();
  const parsed = parseServicePriceInput(trimmedInput);

  if (parsed.isEmpty) {
    return baselineRaw !== "";
  }

  if ("error" in parsed) {
    return trimmedInput !== baselineRaw;
  }

  if (baselineNum !== null) {
    return parsed.value !== baselineNum;
  }

  return true;
}

/**
 * Validates edit form values and builds a truly minimal PATCH payload:
 * - Starts from `{}` and includes only fields that actually changed vs `service` baseline.
 * - Compares prices by numeric value (ignores leading zeros / whitespace differences).
 * - Sends only the changed price (`basePriceMin` or `basePriceMax`) when baseline already
 *   had a valid pair, or sends both when reconfiguring a legacy/invalid record.
 * - Sets `hasChanges: false` when no field changed so callers skip PATCH entirely.
 */
export function validateAndBuildEditServiceBody(
  input: EditServiceValidationInput,
): EditServiceValidationResult {
  const { service } = input;
  const fieldErrors: ServiceFormFieldErrors = {};
  const trimmedName = input.name.trim();
  const baselineName = service.name.trim();
  const normalizedDescription = input.description.trim() || null;
  const baselineDescription = (service.description ?? "").trim() || null;

  if (!trimmedName) {
    fieldErrors.name = "Vui lòng nhập tên dịch vụ.";
  }
  if (!input.categoryId) {
    fieldErrors.categoryId = "Vui lòng chọn danh mục.";
  }

  const baselineMinRaw = toEditablePriceString(service.basePriceMin);
  const baselineMaxRaw = toEditablePriceString(service.basePriceMax);
  const baselineMinNum = parseStoredPriceNumber(service.basePriceMin);
  const baselineMaxNum = parseStoredPriceNumber(service.basePriceMax);
  const baselineHasValidPair =
    baselineMinNum !== null &&
    baselineMaxNum !== null &&
    baselineMinNum < baselineMaxNum;

  const minChanged = didSinglePriceChange(
    input.basePriceMinInput,
    baselineMinRaw,
    baselineMinNum,
  );
  const maxChanged = didSinglePriceChange(
    input.basePriceMaxInput,
    baselineMaxRaw,
    baselineMaxNum,
  );
  const baselineFee = comparableInspectionFee(service.inspectionFee);
  const feeChanged = input.inspectionFeeInput !== undefined &&
    comparableInspectionFee(input.inspectionFeeInput) !== baselineFee;
  const fee = parseInspectionFeeInput(input.inspectionFeeInput ?? "");
  if (feeChanged) {
    if (fee.isEmpty) fieldErrors.inspectionFee = "Không thể xóa phí đã cấu hình. Nhập 0 nếu khảo sát miễn phí.";
    else if ("error" in fee) fieldErrors.inspectionFee = fee.error;
  }
  const pricesChanged = minChanged || maxChanged;
  const isActiveChanged = input.isActive !== service.isActive;
  const isActivating = !service.isActive && input.isActive;

  let minValue: number | undefined;
  let maxValue: number | undefined;

  if (pricesChanged || isActivating) {
    const priceCheck = validatePricePair({
      minInput: input.basePriceMinInput,
      maxInput: input.basePriceMaxInput,
      requirePair: isActivating || pricesChanged,
      disallowClearingConfigured: {
        hadMin: Boolean(baselineMinRaw),
        hadMax: Boolean(baselineMaxRaw),
      },
    });
    Object.assign(fieldErrors, priceCheck.fieldErrors);
    minValue = priceCheck.minValue;
    maxValue = priceCheck.maxValue;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { success: false, fieldErrors };
  }

  const body: UpdateServiceBodyType = {};

  if (trimmedName !== baselineName) {
    body.name = trimmedName;
  }
  if (input.categoryId !== service.categoryId) {
    body.categoryId = input.categoryId;
  }
  if (normalizedDescription !== baselineDescription) {
    body.description = normalizedDescription;
  }

  const iconChanged =
    input.iconChanged !== undefined
      ? input.iconChanged
      : (input.iconUrl ?? null) !== (service.iconUrl ?? null);
  if (iconChanged) {
    body.iconUrl = input.iconUrl;
  }

  if (isActiveChanged) {
    body.isActive = input.isActive;
  }

  if (pricesChanged && minValue !== undefined && maxValue !== undefined) {
    if (!baselineHasValidPair) {
      // Legacy or corrupted baseline range: send complete valid pair on reconfiguration.
      body.basePriceMin = minValue;
      body.basePriceMax = maxValue;
    } else {
      if (minChanged) {
        body.basePriceMin = minValue;
      }
      if (maxChanged) {
        body.basePriceMax = maxValue;
      }
    }
  }

  if (feeChanged && !fee.isEmpty && "value" in fee) body.inspectionFee = fee.value;

  if (input.suggestionGroups !== undefined) {
    const nextGroups = normalizeStoredSuggestionGroups(input.suggestionGroups);
    const baselineGroups = normalizeStoredSuggestionGroups(
      service.suggestionGroups,
    );
    if (!areSuggestionGroupsEqual(nextGroups, baselineGroups)) {
      body.suggestionGroups = nextGroups;
    }
  }

  return {
    success: true,
    body,
    hasChanges: Object.keys(body).length > 0,
  };
}

export interface ConflictDirtyFields {
  name: boolean;
  categoryId: boolean;
  description: boolean;
  isActive: boolean;
  basePriceMin: boolean;
  basePriceMax: boolean;
  inspectionFee: boolean;
  suggestionGroups: boolean;
}

export interface ConflictMergeFormState {
  name: string;
  categoryId: string;
  description: string;
  isActive: boolean;
  basePriceMinInput: string;
  basePriceMaxInput: string;
  inspectionFeeInput?: string;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
}

/**
 * Merges the latest server record with the user's unsaved form state after a 409 conflict:
 * preserves fields edited by the user relative to `previousBaseline`, and updates untouched
 * fields from `latestService` so unedited server updates are never overwritten.
 */
export function resolveConflictBaselineState(params: {
  previousBaseline: ServiceItem;
  latestService: ServiceItem;
  currentForm: ConflictMergeFormState;
}): {
  dirtyFields: ConflictDirtyFields;
  nextForm: ConflictMergeFormState;
  fieldErrors: ServiceFormFieldErrors;
} {
  const { previousBaseline, latestService, currentForm } = params;

  const dirtyFields: ConflictDirtyFields = {
    name: currentForm.name.trim() !== previousBaseline.name.trim(),
    categoryId: currentForm.categoryId !== previousBaseline.categoryId,
    description:
      (currentForm.description.trim() || null) !==
      ((previousBaseline.description ?? "").trim() || null),
    isActive: currentForm.isActive !== previousBaseline.isActive,
    basePriceMin: didSinglePriceChange(
      currentForm.basePriceMinInput,
      toEditablePriceString(previousBaseline.basePriceMin),
      parseStoredPriceNumber(previousBaseline.basePriceMin),
    ),
    basePriceMax: didSinglePriceChange(
      currentForm.basePriceMaxInput,
      toEditablePriceString(previousBaseline.basePriceMax),
      parseStoredPriceNumber(previousBaseline.basePriceMax),
    ),
    inspectionFee: currentForm.inspectionFeeInput !== undefined &&
      comparableInspectionFee(currentForm.inspectionFeeInput) !== comparableInspectionFee(previousBaseline.inspectionFee),
    suggestionGroups:
      currentForm.suggestionGroups !== undefined &&
      !areSuggestionGroupsEqual(
        currentForm.suggestionGroups,
        previousBaseline.suggestionGroups,
      ),
  };

  const nextForm: ConflictMergeFormState = {
    name: dirtyFields.name ? currentForm.name : latestService.name,
    categoryId: dirtyFields.categoryId
      ? currentForm.categoryId
      : latestService.categoryId,
    description: dirtyFields.description
      ? currentForm.description
      : (latestService.description ?? ""),
    isActive: dirtyFields.isActive ? currentForm.isActive : latestService.isActive,
    basePriceMinInput: dirtyFields.basePriceMin
      ? currentForm.basePriceMinInput
      : toEditablePriceString(latestService.basePriceMin),
    basePriceMaxInput: dirtyFields.basePriceMax
      ? currentForm.basePriceMaxInput
      : toEditablePriceString(latestService.basePriceMax),
    inspectionFeeInput: dirtyFields.inspectionFee
      ? currentForm.inspectionFeeInput
      : toEditablePriceString(latestService.inspectionFee),
    suggestionGroups: dirtyFields.suggestionGroups
      ? currentForm.suggestionGroups
      : normalizeStoredSuggestionGroups(latestService.suggestionGroups),
  };

  const revalidation = validateAndBuildEditServiceBody({
    service: latestService,
    name: nextForm.name,
    categoryId: nextForm.categoryId,
    description: nextForm.description,
    iconUrl: latestService.iconUrl ?? null,
    iconChanged: false,
    isActive: nextForm.isActive,
    basePriceMinInput: nextForm.basePriceMinInput,
    basePriceMaxInput: nextForm.basePriceMaxInput,
    inspectionFeeInput: nextForm.inspectionFeeInput,
    suggestionGroups: nextForm.suggestionGroups,
  });

  return {
    dirtyFields,
    nextForm,
    fieldErrors: revalidation.success ? {} : revalidation.fieldErrors,
  };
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
  "inspectionFee",
  "isActive",
  "suggestionGroups",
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

function isDuplicateServiceName409(
  code: string | undefined,
  message: string,
  fieldErrors: ServiceFormFieldErrors,
): boolean {
  if (
    code === "SERVICE_NAME_ALREADY_EXISTS" ||
    code === "DUPLICATE_SERVICE_NAME" ||
    code === "SERVICE_ALREADY_EXISTS"
  ) {
    return true;
  }

  if (fieldErrors.name && !fieldErrors.basePriceMin && !fieldErrors.basePriceMax) {
    return true;
  }

  return /trùng tên|tên dịch vụ.*tồn tại|service\b.*already exists|service.*name.*exists|name.*already exists/i.test(
    message,
  );
}

export interface CachedImageUpload {
  file: File;
  url: string;
}

/**
 * Reuses a previously uploaded URL when retrying submission with the exact same File,
 * preventing duplicate uploads to storage after failed POST/PATCH attempts.
 */
export async function resolveCachedImageUpload(params: {
  selectedFile: File | null;
  cache: CachedImageUpload | null;
  upload: (file: File) => Promise<{ payload: { data: { url: string } } }>;
}): Promise<{ url: string | null; nextCache: CachedImageUpload | null }> {
  const { selectedFile, cache, upload } = params;

  if (!selectedFile) {
    return { url: null, nextCache: null };
  }

  if (cache && cache.file === selectedFile) {
    return { url: cache.url, nextCache: cache };
  }

  const uploadResponse = await upload(selectedFile);
  const url = uploadResponse.payload.data.url;

  if (!url) {
    throw new Error("Không nhận được URL ảnh từ Backend.");
  }

  return {
    url,
    nextCache: { file: selectedFile, url },
  };
}

export interface ExtractedServiceError {
  formError: string;
  fieldErrors: ServiceFormFieldErrors;
  shouldRefresh: boolean;
  conflictType?: "concurrent_update" | "duplicate_name";
  isPriceRangeError?: boolean;
}

function normalizeBaselineComparablePrice(
  value: string | number | null | undefined,
): number | string | null {
  const num = parseStoredPriceNumber(value);
  if (num !== null) return num;
  const raw = toEditablePriceString(value);
  return raw || null;
}

/**
 * Checks whether key editable fields on the server record differ from the form's baseline.
 */
export function hasServiceBaselineChanged(
  previousBaseline: ServiceItem,
  latestService: ServiceItem,
): boolean {
  const prevDesc = (previousBaseline.description ?? "").trim() || null;
  const nextDesc = (latestService.description ?? "").trim() || null;

  return (
    previousBaseline.name.trim() !== latestService.name.trim() ||
    previousBaseline.categoryId !== latestService.categoryId ||
    prevDesc !== nextDesc ||
    (previousBaseline.iconUrl ?? null) !== (latestService.iconUrl ?? null) ||
    previousBaseline.isActive !== latestService.isActive ||
    normalizeBaselineComparablePrice(previousBaseline.basePriceMin) !==
      normalizeBaselineComparablePrice(latestService.basePriceMin) ||
    normalizeBaselineComparablePrice(previousBaseline.basePriceMax) !==
      normalizeBaselineComparablePrice(latestService.basePriceMax) ||
    comparableInspectionFee(previousBaseline.inspectionFee) !== comparableInspectionFee(latestService.inspectionFee) ||
    !areSuggestionGroupsEqual(
      previousBaseline.suggestionGroups,
      latestService.suggestionGroups,
    )
  );
}

/**
 * Extracts structured inline field errors and user-friendly alert messages
 * from backend HttpError payloads (400 VALIDATION_ERROR / INVALID_CATALOG_PRICE_RANGE,
 * 401, 403, 404, 409 duplicate name vs concurrent update).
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
      if (isDuplicateServiceName409(code, message, fieldErrors)) {
        const duplicateMessage =
          fieldErrors.name ||
          message ||
          "Tên dịch vụ đã tồn tại. Vui lòng chọn tên khác.";
        return {
          formError: duplicateMessage,
          fieldErrors: {
            ...fieldErrors,
            name: duplicateMessage,
          },
          shouldRefresh: false,
          conflictType: "duplicate_name",
        };
      }

      return {
        formError:
          message ||
          "Dữ liệu dịch vụ vừa được cập nhật bởi quản trị viên khác. Vui lòng đối chiếu dữ liệu mới nhất trước khi lưu lại.",
        fieldErrors,
        shouldRefresh: true,
        conflictType: "concurrent_update",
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
        shouldRefresh: true,
        isPriceRangeError: true,
      };
    }

    if (code === "INVALID_INSPECTION_FEE") {
      const feeMessage =
        message ||
        "Phí khảo sát phải là số nguyên từ 0 đến 9.999.999.999 VND.";
      if (!fieldErrors.inspectionFee) {
        fieldErrors.inspectionFee = feeMessage;
      }
      return {
        formError: feeMessage,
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
