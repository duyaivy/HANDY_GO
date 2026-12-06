import { z } from "zod";

export const MAX_SUGGESTION_GROUPS = 6;
export const MAX_SUGGESTION_OPTIONS = 15;
export const MAX_GROUP_KEY_LENGTH = 40;
export const MAX_GROUP_LABEL_LENGTH = 80;
export const MAX_DESCRIPTION_PREFIX_LENGTH = 60;
export const MAX_OPTION_LENGTH = 80;
export const SUGGESTION_KEY_REGEX = /^[a-z0-9_]+$/;

export type SuggestionSelectionMode = "single" | "multiple";

export interface ServiceSuggestionGroup {
  key: string;
  label: string;
  descriptionPrefix?: string;
  selectionMode?: SuggestionSelectionMode;
  options: string[];
}

export const serviceSuggestionGroupSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1, "Mã nhóm (key) không được để trống.")
    .max(
      MAX_GROUP_KEY_LENGTH,
      `Mã nhóm (key) tối đa ${MAX_GROUP_KEY_LENGTH} ký tự.`,
    )
    .regex(
      SUGGESTION_KEY_REGEX,
      "Mã nhóm chỉ gồm chữ thường không dấu, số và dấu gạch dưới (_).",
    ),
  label: z
    .string()
    .trim()
    .min(1, "Tên nhóm (label) không được để trống.")
    .max(
      MAX_GROUP_LABEL_LENGTH,
      `Tên nhóm tối đa ${MAX_GROUP_LABEL_LENGTH} ký tự.`,
    ),
  descriptionPrefix: z
    .string()
    .trim()
    .max(
      MAX_DESCRIPTION_PREFIX_LENGTH,
      `Tiền tố mô tả tối đa ${MAX_DESCRIPTION_PREFIX_LENGTH} ký tự.`,
    )
    .optional(),
  selectionMode: z.enum(["single", "multiple"]).optional(),
  options: z
    .array(
      z
        .string()
        .trim()
        .min(1, "Chip gợi ý không được để trống.")
        .max(
          MAX_OPTION_LENGTH,
          `Mỗi chip gợi ý tối đa ${MAX_OPTION_LENGTH} ký tự.`,
        ),
    )
    .min(1, "Mỗi nhóm cần ít nhất 1 lựa chọn gợi ý.")
    .max(
      MAX_SUGGESTION_OPTIONS,
      `Mỗi nhóm tối đa ${MAX_SUGGESTION_OPTIONS} lựa chọn gợi ý.`,
    ),
});

export interface SuggestionGroupDraft {
  key: string;
  label: string;
  descriptionPrefix: string;
  selectionMode: SuggestionSelectionMode;
  options: string[];
}

export interface SuggestionGroupErrors {
  key?: string;
  label?: string;
  descriptionPrefix?: string;
  options?: string;
}

export type SuggestionGroupsValidationResult =
  | {
      success: true;
      groups: ServiceSuggestionGroup[] | null;
    }
  | {
      success: false;
      error: string;
      groupErrors: Record<number, SuggestionGroupErrors>;
      hasPendingJson?: boolean;
    };

export function toSuggestionGroupDrafts(
  groups: ServiceSuggestionGroup[] | null | undefined,
): SuggestionGroupDraft[] {
  if (!Array.isArray(groups) || groups.length === 0) {
    return [];
  }

  return groups.map((group) => ({
    key: group.key ?? "",
    label: group.label ?? "",
    descriptionPrefix: group.descriptionPrefix ?? "",
    selectionMode: group.selectionMode === "multiple" ? "multiple" : "single",
    options: Array.isArray(group.options) ? [...group.options] : [],
  }));
}

export function createEmptySuggestionGroupDraft(): SuggestionGroupDraft {
  return {
    key: "",
    label: "",
    descriptionPrefix: "",
    selectionMode: "single",
    options: [],
  };
}

export function normalizeSuggestionOptionKey(value: string): string {
  return value.trim().toLocaleLowerCase("vi-VN");
}

export interface PendingChipValidationResult {
  hasPending: boolean;
  error: string;
  groupErrors: Record<number, SuggestionGroupErrors>;
}

/**
 * Checks whether any active suggestion group has uncommitted text in its chip input.
 */
export function validatePendingSuggestionChips(
  drafts: Array<SuggestionGroupDraft | ServiceSuggestionGroup>,
  pendingChipInputs: Record<number, string>,
): PendingChipValidationResult {
  const groupErrors: Record<number, SuggestionGroupErrors> = {};
  let firstPendingNumber: number | null = null;

  drafts.forEach((_, index) => {
    const pending = pendingChipInputs[index];
    if (typeof pending === "string" && pending.trim().length > 0) {
      if (firstPendingNumber === null) {
        firstPendingNumber = index + 1;
      }
      groupErrors[index] = {
        options:
          'Bạn đang nhập dở chip gợi ý. Hãy bấm "Thêm" (hoặc nhấn Enter) hoặc xóa nội dung trong ô nhập trước khi lưu.',
      };
    }
  });

  if (firstPendingNumber === null) {
    return { hasPending: false, error: "", groupErrors: {} };
  }

  return {
    hasPending: true,
    error: `Nhóm thứ ${firstPendingNumber} còn chip gợi ý chưa được thêm vào danh sách.`,
    groupErrors,
  };
}

/**
 * Checks whether there is unapplied JSON pasted in the quick-paste editor.
 */
export function hasUnappliedSuggestionJson(pendingJsonText?: string): boolean {
  return typeof pendingJsonText === "string" && pendingJsonText.trim().length > 0;
}

/**
 * Validates uncommitted JSON/chip inputs together with draft group validation.
 */
export function validateSuggestionDraftsForSubmit(
  drafts: Array<SuggestionGroupDraft | ServiceSuggestionGroup>,
  pendingChipInputs: Record<number, string>,
  pendingJsonText = "",
): SuggestionGroupsValidationResult {
  if (hasUnappliedSuggestionJson(pendingJsonText)) {
    return {
      success: false,
      error:
        'Bạn đã dán JSON nhưng chưa bấm "Áp dụng JSON". Hãy bấm "Áp dụng JSON" để nạp dữ liệu hoặc xóa/đóng khung JSON trước khi lưu.',
      groupErrors: {},
      hasPendingJson: true,
    };
  }

  const pendingValidation = validatePendingSuggestionChips(
    drafts,
    pendingChipInputs,
  );
  const groupValidation = validateAndNormalizeSuggestionGroups(drafts);

  if (!pendingValidation.hasPending) {
    return groupValidation;
  }

  const mergedErrors: Record<number, SuggestionGroupErrors> = groupValidation.success
    ? {}
    : { ...groupValidation.groupErrors };

  Object.entries(pendingValidation.groupErrors).forEach(([idxKey, errs]) => {
    const idx = Number(idxKey);
    mergedErrors[idx] = {
      ...(mergedErrors[idx] ?? {}),
      ...errs,
    };
  });

  return {
    success: false,
    error: pendingValidation.error,
    groupErrors: mergedErrors,
  };
}

/**
 * Validates and normalizes suggestion group drafts according to backend DTO rules.
 * Empty draft arrays normalize to `null` (never `[]`).
 */
export function validateAndNormalizeSuggestionGroups(
  drafts: Array<SuggestionGroupDraft | ServiceSuggestionGroup>,
): SuggestionGroupsValidationResult {
  if (!Array.isArray(drafts) || drafts.length === 0) {
    return { success: true, groups: null };
  }

  if (drafts.length > MAX_SUGGESTION_GROUPS) {
    return {
      success: false,
      error: `Tối đa ${MAX_SUGGESTION_GROUPS} nhóm gợi ý.`,
      groupErrors: {},
    };
  }

  const groupErrors: Record<number, SuggestionGroupErrors> = {};
  const seenKeys = new Set<string>();
  const normalizedGroups: ServiceSuggestionGroup[] = [];

  drafts.forEach((draft, index) => {
    const errors: SuggestionGroupErrors = {};
    const key = typeof draft.key === "string" ? draft.key.trim() : "";
    const label = typeof draft.label === "string" ? draft.label.trim() : "";
    const descriptionPrefix =
      typeof draft.descriptionPrefix === "string"
        ? draft.descriptionPrefix.trim()
        : "";
    const selectionMode: SuggestionSelectionMode =
      draft.selectionMode === "multiple" ? "multiple" : "single";

    if (!key) {
      errors.key = "Vui lòng nhập mã nhóm (key).";
    } else if (key.length > MAX_GROUP_KEY_LENGTH) {
      errors.key = `Mã nhóm tối đa ${MAX_GROUP_KEY_LENGTH} ký tự.`;
    } else if (!SUGGESTION_KEY_REGEX.test(key)) {
      errors.key =
        "Mã nhóm chỉ được chứa chữ thường (a-z), số (0-9) và dấu gạch dưới (_).";
    } else if (seenKeys.has(key)) {
      errors.key = `Mã nhóm "${key}" bị trùng lặp.`;
    } else {
      seenKeys.add(key);
    }

    if (!label) {
      errors.label = "Vui lòng nhập tên nhóm (label).";
    } else if (label.length > MAX_GROUP_LABEL_LENGTH) {
      errors.label = `Tên nhóm tối đa ${MAX_GROUP_LABEL_LENGTH} ký tự.`;
    }

    if (descriptionPrefix.length > MAX_DESCRIPTION_PREFIX_LENGTH) {
      errors.descriptionPrefix = `Tiền tố mô tả tối đa ${MAX_DESCRIPTION_PREFIX_LENGTH} ký tự.`;
    }

    const rawOptions = Array.isArray(draft.options) ? draft.options : [];
    const normalizedOptions: string[] = [];
    const seenOptions = new Set<string>();

    if (rawOptions.length === 0) {
      errors.options = "Mỗi nhóm cần ít nhất 1 chip gợi ý.";
    } else if (rawOptions.length > MAX_SUGGESTION_OPTIONS) {
      errors.options = `Mỗi nhóm tối đa ${MAX_SUGGESTION_OPTIONS} chip gợi ý.`;
    } else {
      for (const rawOption of rawOptions) {
        if (typeof rawOption !== "string") {
          errors.options = "Chip gợi ý phải là chuỗi văn bản hợp lệ.";
          break;
        }
        const trimmedOption = rawOption.trim();
        if (!trimmedOption) {
          errors.options = "Chip gợi ý không được để trống.";
          break;
        }
        if (trimmedOption.length > MAX_OPTION_LENGTH) {
          errors.options = `Mỗi chip gợi ý tối đa ${MAX_OPTION_LENGTH} ký tự.`;
          break;
        }
        const optionKey = normalizeSuggestionOptionKey(trimmedOption);
        if (seenOptions.has(optionKey)) {
          errors.options = `Chip "${trimmedOption}" bị trùng lặp trong nhóm.`;
          break;
        }
        seenOptions.add(optionKey);
        normalizedOptions.push(trimmedOption);
      }
    }

    if (Object.keys(errors).length > 0) {
      groupErrors[index] = errors;
      return;
    }

    const normalizedGroup: ServiceSuggestionGroup = {
      key,
      label,
      selectionMode,
      options: normalizedOptions,
    };

    if (descriptionPrefix) {
      normalizedGroup.descriptionPrefix = descriptionPrefix;
    }

    normalizedGroups.push(normalizedGroup);
  });

  if (Object.keys(groupErrors).length > 0) {
    return {
      success: false,
      error: "Bộ gợi ý chưa hợp lệ. Vui lòng kiểm tra lại các trường bên dưới.",
      groupErrors,
    };
  }

  return {
    success: true,
    groups: normalizedGroups,
  };
}

/**
 * Parses a pasted JSON array of suggestion groups and runs full group/option validation.
 */
export function parseSuggestionGroupsJson(
  rawJson: string,
):
  | { success: true; groups: ServiceSuggestionGroup[] }
  | { success: false; error: string } {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return {
      success: false,
      error: "Vui lòng dán mảng JSON suggestionGroups trước khi áp dụng.",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      success: false,
      error: "JSON không hợp lệ. Vui lòng kiểm tra cú pháp dấu ngoặc và dấu phẩy.",
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      success: false,
      error: "Dữ liệu JSON phải là một mảng ([...]) gồm từ 1 đến 6 nhóm gợi ý.",
    };
  }

  if (parsed.length === 0) {
    return {
      success: false,
      error:
        "Mảng JSON không được rỗng ([]). Để xóa cấu hình, hãy xóa hết nhóm hoặc chọn Dùng mặc định danh mục.",
    };
  }

  for (let i = 0; i < parsed.length; i += 1) {
    const item = parsed[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return {
        success: false,
        error: `Phần tử thứ ${i + 1} phải là object hợp lệ.`,
      };
    }
    const candidate = item as Record<string, unknown>;
    if (
      candidate.selectionMode !== undefined &&
      candidate.selectionMode !== null &&
      candidate.selectionMode !== "single" &&
      candidate.selectionMode !== "multiple"
    ) {
      return {
        success: false,
        error: `Nhóm thứ ${i + 1}: selectionMode chỉ nhận "single" hoặc "multiple".`,
      };
    }
    if (
      candidate.descriptionPrefix !== undefined &&
      candidate.descriptionPrefix !== null
    ) {
      if (typeof candidate.descriptionPrefix !== "string") {
        return {
          success: false,
          error: `Nhóm thứ ${i + 1}: Tiền tố mô tả (descriptionPrefix) phải là chuỗi.`,
        };
      }
      if (!candidate.descriptionPrefix.trim()) {
        return {
          success: false,
          error: `Nhóm thứ ${i + 1}: Tiền tố mô tả (descriptionPrefix) không được để trống.`,
        };
      }
    }
  }

  const validation = validateAndNormalizeSuggestionGroups(
    parsed as ServiceSuggestionGroup[],
  );

  if (!validation.success) {
    const firstIndex = Object.keys(validation.groupErrors)
      .map(Number)
      .sort((a, b) => a - b)[0];
    if (firstIndex !== undefined) {
      const firstErr = validation.groupErrors[firstIndex];
      const detail =
        firstErr.key ||
        firstErr.label ||
        firstErr.descriptionPrefix ||
        firstErr.options;
      if (detail) {
        return {
          success: false,
          error: `Nhóm thứ ${firstIndex + 1}: ${detail}`,
        };
      }
    }
    return { success: false, error: validation.error };
  }

  if (!validation.groups || validation.groups.length === 0) {
    return {
      success: false,
      error: "Mảng JSON cần ít nhất 1 nhóm gợi ý hợp lệ.",
    };
  }

  return {
    success: true,
    groups: validation.groups,
  };
}

/**
 * Normalizes stored API `suggestionGroups` (treating `[]` as `null`).
 */
export function normalizeStoredSuggestionGroups(
  groups: ServiceSuggestionGroup[] | null | undefined,
): ServiceSuggestionGroup[] | null {
  if (!Array.isArray(groups) || groups.length === 0) {
    return null;
  }

  return groups.map((group) => {
    const normalized: ServiceSuggestionGroup = {
      key: (group.key ?? "").trim(),
      label: (group.label ?? "").trim(),
      selectionMode: group.selectionMode === "multiple" ? "multiple" : "single",
      options: Array.isArray(group.options)
        ? group.options.map((opt) => opt.trim()).filter(Boolean)
        : [],
    };
    const prefix = group.descriptionPrefix?.trim();
    if (prefix) {
      normalized.descriptionPrefix = prefix;
    }
    return normalized;
  });
}

export function areSuggestionGroupsEqual(
  a: ServiceSuggestionGroup[] | null | undefined,
  b: ServiceSuggestionGroup[] | null | undefined,
): boolean {
  const normA = normalizeStoredSuggestionGroups(a);
  const normB = normalizeStoredSuggestionGroups(b);

  if (normA === null && normB === null) return true;
  if (normA === null || normB === null) return false;
  if (normA.length !== normB.length) return false;

  return normA.every((groupA, index) => {
    const groupB = normB[index];
    return (
      groupA.key === groupB.key &&
      groupA.label === groupB.label &&
      (groupA.descriptionPrefix ?? "") === (groupB.descriptionPrefix ?? "") &&
      (groupA.selectionMode ?? "single") === (groupB.selectionMode ?? "single") &&
      groupA.options.length === groupB.options.length &&
      groupA.options.every((opt, optIdx) => opt === groupB.options[optIdx])
    );
  });
}
