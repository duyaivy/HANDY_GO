"use client";

import { useRef, useState } from "react";
import { ChevronDown, Code2, Plus, Trash2, X } from "lucide-react";
import {
  MAX_OPTION_LENGTH,
  MAX_SUGGESTION_GROUPS,
  MAX_SUGGESTION_OPTIONS,
  ServiceSuggestionGroup,
  SuggestionGroupDraft,
  SuggestionGroupErrors,
  createEmptySuggestionGroupDraft,
  normalizeSuggestionOptionKey,
  parseSuggestionGroupsJson,
  toSuggestionGroupDrafts,
} from "@/shared/validators/suggestion-groups.schema";

interface SuggestionGroupsPreviewProps {
  groups?: ServiceSuggestionGroup[] | null;
  emptyText?: string;
  unknownText?: string;
  isLoading?: boolean;
  isError?: boolean;
  errorText?: string;
  onRetry?: () => void;
}

/**
 * Read-only chip preview of suggestionGroups (used in detail modals and inherited state).
 */
export function SuggestionGroupsPreview({
  groups,
  emptyText = "Chưa có nhóm gợi ý.",
  unknownText,
  isLoading = false,
  isError = false,
  errorText = "Không thể tải bộ gợi ý mặc định từ danh mục cha.",
  onRetry,
}: SuggestionGroupsPreviewProps) {
  if (isLoading) {
    return (
      <p className="py-2 text-sm text-slate-500">
        Đang tải bộ gợi ý mặc định từ danh mục cha...
      </p>
    );
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
      >
        <span>{errorText}</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-md border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100"
          >
            Thử lại
          </button>
        )}
      </div>
    );
  }

  if (groups === undefined && unknownText) {
    return <p className="py-2 text-sm text-slate-500">{unknownText}</p>;
  }

  if (!Array.isArray(groups) || groups.length === 0) {
    return <p className="py-2 text-sm text-slate-500">{emptyText}</p>;
  }

  return (
    <div className="divide-y divide-slate-200">
      {groups.map((group, index) => {
        const modeLabel =
          group.selectionMode === "multiple" ? "Chọn nhiều" : "Chọn một";

        return (
          <div
            key={group.key}
            className="space-y-2 py-3.5 first:pt-0 last:pb-0"
          >
            <div className="flex items-start justify-between gap-3">
              <h5 className="min-w-0 break-words text-sm font-semibold text-slate-800">
                {index + 1}. {group.label}
              </h5>
              <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                {modeLabel}
              </span>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              <span>
                Key: <span className="break-all text-slate-700">{group.key}</span>
              </span>
              <span className="min-w-0 break-words">
                Tiền tố:{" "}
                <span className="text-slate-700">
                  {group.descriptionPrefix || "—"}
                </span>
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {group.options.map((option) => (
                <span
                  key={option}
                  className="max-w-full break-words rounded-md bg-slate-100 px-2.5 py-1 text-xs leading-relaxed text-slate-700"
                >
                  {option}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface SuggestionGroupsEditorProps {
  idPrefix: string;
  drafts: SuggestionGroupDraft[];
  onChange: (nextDrafts: SuggestionGroupDraft[]) => void;
  groupErrors?: Record<number, SuggestionGroupErrors>;
  error?: string;
  disabled?: boolean;
  /** Optional controlled map of uncommitted chip input text per group index. */
  pendingChipInputs?: Record<number, string>;
  onPendingChipInputsChange?: (nextPendingChipInputs: Record<number, string>) => void;
  /** Optional controlled unapplied JSON quick-paste text. */
  pendingJsonText?: string;
  onPendingJsonTextChange?: (nextJsonText: string) => void;
  pendingJsonError?: string;
  /** Enables inherit vs custom override controls when used in Service modals. */
  inheritance?: {
    isInheriting: boolean;
    parentGroups?: ServiceSuggestionGroup[] | null;
    parentCategoryName?: string;
    hasSelectedCategory?: boolean;
    isParentLoading?: boolean;
    isParentError?: boolean;
    onRetryParent?: () => void;
    onUseDefaultCategory: () => void;
    onEnableOverride: () => void;
  };
}

/**
 * Shared suggestionGroups editor supporting manual group/chip entry and JSON quick-paste.
 */
export function SuggestionGroupsEditor({
  idPrefix,
  drafts,
  onChange,
  groupErrors = {},
  error,
  disabled = false,
  pendingChipInputs,
  onPendingChipInputsChange,
  pendingJsonText,
  onPendingJsonTextChange,
  pendingJsonError,
  inheritance,
}: SuggestionGroupsEditorProps) {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(0);
  const [uncontrolledChipInputs, setUncontrolledChipInputs] = useState<
    Record<number, string>
  >({});
  const chipInputs = pendingChipInputs ?? uncontrolledChipInputs;
  const setChipInputs = (
    updater:
      | Record<number, string>
      | ((prev: Record<number, string>) => Record<number, string>),
  ) => {
    const next = typeof updater === "function" ? updater(chipInputs) : updater;
    if (pendingChipInputs === undefined) {
      setUncontrolledChipInputs(next);
    }
    onPendingChipInputsChange?.(next);
  };
  const [chipErrors, setChipErrors] = useState<Record<number, string>>({});
  const [showJsonPanel, setShowJsonPanel] = useState(false);
  const [uncontrolledJsonText, setUncontrolledJsonText] = useState("");
  const jsonText = pendingJsonText ?? uncontrolledJsonText;
  const setJsonText = (next: string) => {
    if (pendingJsonText === undefined) {
      setUncontrolledJsonText(next);
    }
    onPendingJsonTextChange?.(next);
  };
  const [jsonError, setJsonError] = useState("");

  const isInheriting = Boolean(inheritance?.isInheriting);
  // Keep unsaved custom groups and pending inputs only for the lifetime of this editor.
  const customDraftRef = useRef<SuggestionGroupDraft[] | null>(null);
  const customPendingChipsRef = useRef<Record<number, string> | null>(null);
  const customPendingJsonRef = useRef<string | null>(null);

  const handleChangeSource = (useDefault: boolean) => {
    if (disabled || !inheritance || useDefault === isInheriting) return;
    setShowJsonPanel(false);
    setJsonError("");
    setExpandedIndex(0);
    if (useDefault) {
      customDraftRef.current = drafts.map((group) => ({
        ...group,
        options: [...group.options],
      }));
      customPendingChipsRef.current = { ...chipInputs };
      customPendingJsonRef.current = jsonText;
      setChipInputs({});
      setChipErrors({});
      setJsonText("");
      inheritance.onUseDefaultCategory();
    } else {
      inheritance.onEnableOverride();
      if (customDraftRef.current !== null) {
        onChange(customDraftRef.current);
        customDraftRef.current = null;
      }
      if (customPendingChipsRef.current !== null) {
        setChipInputs(customPendingChipsRef.current);
        customPendingChipsRef.current = null;
      }
      if (customPendingJsonRef.current !== null) {
        if (customPendingJsonRef.current.trim()) {
          setShowJsonPanel(true);
        }
        setJsonText(customPendingJsonRef.current);
        customPendingJsonRef.current = null;
      }
    }
  };

  const handleAddGroup = () => {
    if (disabled || drafts.length >= MAX_SUGGESTION_GROUPS) return;
    setExpandedIndex(drafts.length);
    onChange([...drafts, createEmptySuggestionGroupDraft()]);
  };

  const handleRemoveGroup = (index: number) => {
    if (disabled) return;
    const next = drafts.filter((_, idx) => idx !== index);
    setExpandedIndex((current) =>
      current === null ? null : current === index ? null : current > index ? current - 1 : current,
    );
    setChipInputs((prev) => {
      const updated: Record<number, string> = {};
      Object.entries(prev).forEach(([k, val]) => {
        const num = Number(k);
        if (num < index) updated[num] = val;
        else if (num > index) updated[num - 1] = val;
      });
      return updated;
    });
    setChipErrors({});
    onChange(next);
  };

  const updateGroupField = <K extends keyof SuggestionGroupDraft>(
    index: number,
    field: K,
    value: SuggestionGroupDraft[K],
  ) => {
    const next = drafts.map((group, idx) =>
      idx === index ? { ...group, [field]: value } : group,
    );
    onChange(next);
  };

  const handleAddOption = (groupIndex: number) => {
    if (disabled) return;
    const raw = (chipInputs[groupIndex] ?? "").trim();
    const currentGroup = drafts[groupIndex];
    if (!currentGroup) return;

    if (!raw) {
      setChipErrors((prev) => ({
        ...prev,
        [groupIndex]: "Vui lòng nhập nội dung chip trước khi thêm.",
      }));
      return;
    }
    if (raw.length > MAX_OPTION_LENGTH) {
      setChipErrors((prev) => ({
        ...prev,
        [groupIndex]: `Mỗi chip tối đa ${MAX_OPTION_LENGTH} ký tự.`,
      }));
      return;
    }
    if (currentGroup.options.length >= MAX_SUGGESTION_OPTIONS) {
      setChipErrors((prev) => ({
        ...prev,
        [groupIndex]: `Tối đa ${MAX_SUGGESTION_OPTIONS} chip mỗi nhóm.`,
      }));
      return;
    }
    const rawKey = normalizeSuggestionOptionKey(raw);
    if (
      currentGroup.options.some(
        (opt) => normalizeSuggestionOptionKey(opt) === rawKey,
      )
    ) {
      setChipErrors((prev) => ({
        ...prev,
        [groupIndex]: `Chip "${raw}" đã tồn tại trong nhóm.`,
      }));
      return;
    }

    setChipErrors((prev) => {
      const next = { ...prev };
      delete next[groupIndex];
      return next;
    });
    setChipInputs((prev) => ({ ...prev, [groupIndex]: "" }));
    updateGroupField(groupIndex, "options", [...currentGroup.options, raw]);
  };

  const handleRemoveOption = (groupIndex: number, optionIndex: number) => {
    if (disabled) return;
    const currentGroup = drafts[groupIndex];
    if (!currentGroup) return;
    updateGroupField(
      groupIndex,
      "options",
      currentGroup.options.filter((_, idx) => idx !== optionIndex),
    );
  };

  const handleApplyJson = () => {
    if (disabled) return;
    const parsed = parseSuggestionGroupsJson(jsonText);
    if (!parsed.success) {
      setJsonError(parsed.error);
      return;
    }
    const nextDrafts = toSuggestionGroupDrafts(parsed.groups);
    if (nextDrafts.length > MAX_SUGGESTION_GROUPS) {
      setJsonError(`Tối đa ${MAX_SUGGESTION_GROUPS} nhóm gợi ý.`);
      return;
    }
    setJsonError("");
    setChipErrors({});
    setChipInputs({});
    setExpandedIndex(0);
    onChange(nextDrafts);
    setJsonText("");
    setShowJsonPanel(false);
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-slate-800">
            {inheritance ? "Bộ gợi ý tình trạng dịch vụ" : "Bộ gợi ý mặc định"}
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {inheritance
              ? "Gợi ý cho khách hàng khi đặt dịch vụ."
              : "Không bắt buộc. Áp dụng cho dịch vụ chưa có cấu hình riêng."}
          </p>
        </div>
        {!isInheriting && (
          <button type="button" disabled={disabled}
            aria-expanded={showJsonPanel}
            onClick={() => { setJsonError(""); setShowJsonPanel((prev) => !prev); }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <Code2 size={14} /> Dán JSON
          </button>
        )}
      </div>

      {inheritance && (
        <fieldset disabled={disabled} className="flex flex-wrap items-center gap-x-6 gap-y-2" aria-label="Nguồn bộ gợi ý">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input type="radio" name={`${idPrefix}-suggestion-source`}
              value="inherit" checked={isInheriting}
              onChange={() => handleChangeSource(true)}
              className="h-4 w-4 accent-[#FF5E14]" />
            Mặc định danh mục
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input type="radio" name={`${idPrefix}-suggestion-source`}
              value="custom" checked={!isInheriting}
              onChange={() => handleChangeSource(false)}
              className="h-4 w-4 accent-[#FF5E14]" />
            Cấu hình riêng
          </label>
        </fieldset>
      )}

      {inheritance && <div className="border-t border-slate-100" />}

      {isInheriting && inheritance ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-slate-700">
              Đang kế thừa từ danh mục
              {inheritance.parentCategoryName
                ? `: ${inheritance.parentCategoryName}`
                : ""}
            </span>
          </div>
          <SuggestionGroupsPreview
            groups={inheritance.parentGroups}
            isLoading={inheritance.isParentLoading}
            isError={inheritance.isParentError}
            onRetry={inheritance.onRetryParent}
            unknownText={
              inheritance.hasSelectedCategory
                ? "Chưa có dữ liệu bộ gợi ý của danh mục cha."
                : "Chọn danh mục cha để xem bộ gợi ý được kế thừa."
            }
            emptyText={
              inheritance.hasSelectedCategory || inheritance.parentCategoryName
                ? "Danh mục cha chưa cấu hình bộ gợi ý mặc định."
                : "Chọn danh mục cha để xem bộ gợi ý được kế thừa."
            }
          />
        </div>
      ) : (
        <>
          {(showJsonPanel || Boolean(pendingJsonError && jsonText.trim())) && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
              <label
                htmlFor={`${idPrefix}-suggestion-json`}
                className="block text-xs font-semibold text-slate-700"
              >
                Dán mảng JSON suggestionGroups
              </label>
              <textarea
                id={`${idPrefix}-suggestion-json`}
                rows={4}
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  if (jsonError) setJsonError("");
                }}
                disabled={disabled}
                placeholder='[{"key":"issue","label":"Tình trạng thiết bị","selectionMode":"single","options":["Không lạnh","Chưa rõ"]}]'
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-orange-500 disabled:opacity-50"
              />
              {(jsonError || pendingJsonError) && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {jsonError || pendingJsonError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setJsonText("");
                    setJsonError("");
                    setShowJsonPanel(false);
                  }}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleApplyJson}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                >
                  Áp dụng JSON
                </button>
              </div>
            </div>
          )}

          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-4 text-center">
              <p className="text-xs text-slate-500">
                {inheritance
                  ? "Chưa có nhóm gợi ý riêng (khi lưu sẽ quay về kế thừa mặc định danh mục)."
                  : "Chưa cấu hình nhóm gợi ý mặc định."}
              </p>
              <button
                type="button"
                disabled={disabled}
                onClick={handleAddGroup}
                className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[#FF5E14] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#E9510D] disabled:opacity-50"
              >
                <Plus size={13} />
                Thêm nhóm gợi ý ({drafts.length}/{MAX_SUGGESTION_GROUPS})
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {drafts.map((group, groupIndex) => {
                const errs = groupErrors[groupIndex] ?? {};
                const chipError = chipErrors[groupIndex] ?? errs.options;
                const keyInputId = `${idPrefix}-group-${groupIndex}-key`;
                const labelInputId = `${idPrefix}-group-${groupIndex}-label`;
                const prefixInputId = `${idPrefix}-group-${groupIndex}-prefix`;
                const modeSelectId = `${idPrefix}-group-${groupIndex}-mode`;
                const panelId = `${idPrefix}-group-${groupIndex}-panel`;
                const isExpanded = expandedIndex === groupIndex || Object.values(errs).some(Boolean);
                const chipInputId = `${idPrefix}-group-${groupIndex}-chip`;

                return (
                  <div
                    key={groupIndex}
                    className="overflow-hidden rounded-lg border border-slate-200 bg-white"
                  >
                    <div className="flex items-center gap-2 bg-slate-50 p-3">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={panelId}
                        onClick={() => setExpandedIndex(isExpanded ? null : groupIndex)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span className="shrink-0 text-sm font-medium text-slate-600">
                          {groupIndex + 1}.
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-sm font-semibold text-slate-800">
                            {group.label.trim() || `Nhóm ${groupIndex + 1}`}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {group.selectionMode === "multiple" ? "Chọn nhiều" : "Chọn một"} · {group.options.length} lựa chọn
                          </span>
                        </span>
                        <ChevronDown size={16} className={`shrink-0 text-slate-500 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                      </button>
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={`Xóa nhóm ${groupIndex + 1}`}
                        title="Xóa nhóm"
                        onClick={() => handleRemoveGroup(groupIndex)}
                        className="shrink-0 rounded-lg p-2 text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <div id={panelId} hidden={!isExpanded} className="space-y-4 border-t border-slate-200 p-3">
                      <div className="space-y-4">
                        <div>
                          <label
                            htmlFor={labelInputId}
                            className="mb-1 block text-xs font-semibold text-slate-700"
                          >
                            Tên nhóm *
                          </label>
                          <input
                            id={labelInputId}
                            type="text"
                            value={group.label}
                            onChange={(e) =>
                              updateGroupField(groupIndex, "label", e.target.value)
                            }
                            disabled={disabled}
                            placeholder="Ví dụ: Tình trạng thiết bị"
                            aria-invalid={Boolean(errs.label)}
                            className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 disabled:opacity-50"
                          />
                          {errs.label && (
                            <p
                              role="alert"
                              className="mt-1 text-xs font-medium text-rose-600"
                            >
                              {errs.label}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor={keyInputId}
                            className="mb-1 block text-xs font-semibold text-slate-700"
                          >
                            Mã nhóm (Key) *
                          </label>
                          <input
                            id={keyInputId}
                            type="text"
                            value={group.key}
                            onChange={(e) =>
                              updateGroupField(groupIndex, "key", e.target.value)
                            }
                            disabled={disabled}
                            placeholder="Ví dụ: issue"
                            aria-invalid={Boolean(errs.key)}
                            className="w-full rounded-xl border border-slate-200 px-4 py-2.5 font-mono text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 disabled:opacity-50"
                          />
                          <p className="mt-1 text-xs text-slate-500">Chỉ chứa chữ thường, số và dấu gạch dưới. Tối đa 40 ký tự.</p>
                          {errs.key && (
                            <p
                              role="alert"
                              className="mt-1 text-xs font-medium text-rose-600"
                            >
                              {errs.key}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor={prefixInputId}
                            className="mb-1 block text-xs font-semibold text-slate-700"
                          >
                            Tiền tố mô tả
                          </label>
                          <input
                            id={prefixInputId}
                            type="text"
                            value={group.descriptionPrefix}
                            onChange={(e) =>
                              updateGroupField(
                                groupIndex,
                                "descriptionPrefix",
                                e.target.value,
                              )
                            }
                            disabled={disabled}
                            placeholder="Mặc định theo tên nhóm"
                            aria-invalid={Boolean(errs.descriptionPrefix)}
                            className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 disabled:opacity-50"
                          />
                          <p className="mt-1 text-xs text-slate-500">Ví dụ: Tình trạng: Không lạnh.</p>
                          {errs.descriptionPrefix && (
                            <p
                              role="alert"
                              className="mt-1 text-xs font-medium text-rose-600"
                            >
                              {errs.descriptionPrefix}
                            </p>
                          )}
                        </div>

                        <div>
                          <fieldset>
                            <legend className="mb-2 text-xs font-semibold text-slate-700">Chế độ lựa chọn</legend>
                            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                              {(["single", "multiple"] as const).map((mode) => (
                                <label key={mode} className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                                  <input
                                    type="radio"
                                    name={modeSelectId}
                                    value={mode}
                                    checked={group.selectionMode === mode}
                                    disabled={disabled}
                                    onChange={() => updateGroupField(groupIndex, "selectionMode", mode)}
                                    className="h-4 w-4 accent-[#FF5E14]"
                                  />
                                  {mode === "single" ? "Chọn một" : "Chọn nhiều"}
                                </label>
                              ))}
                            </div>
                          </fieldset>
                        </div>
                      </div>

                      {/* Chips (options) */}
                      <div>
                        <label
                          htmlFor={chipInputId}
                          className="mb-1 block text-xs font-semibold text-slate-700"
                        >
                          Danh sách lựa chọn ({group.options.length}/
                          {MAX_SUGGESTION_OPTIONS}) *
                        </label>

                        {group.options.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-1.5">
                            {group.options.map((option, optIdx) => (
                              <span
                                key={`${option}-${optIdx}`}
                                className="inline-flex max-w-full items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-medium text-orange-800"
                              >
                                <span className="min-w-0 break-words">{option}</span>
                                <button
                                  type="button"
                                  disabled={disabled}
                                  aria-label={`Xóa chip ${option}`}
                                  onClick={() =>
                                    handleRemoveOption(groupIndex, optIdx)
                                  }
                                  className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-orange-500 transition-colors hover:bg-orange-100 hover:text-red-600 disabled:opacity-50"
                                >
                                  <X size={14} />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex gap-2">
                          <input
                            id={chipInputId}
                            type="text"
                            value={chipInputs[groupIndex] ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setChipInputs((prev) => ({
                                ...prev,
                                [groupIndex]: val,
                              }));
                              if (chipErrors[groupIndex]) {
                                setChipErrors((prev) => {
                                  const next = { ...prev };
                                  delete next[groupIndex];
                                  return next;
                                });
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                handleAddOption(groupIndex);
                              }
                            }}
                            disabled={
                              disabled ||
                              group.options.length >= MAX_SUGGESTION_OPTIONS
                            }
                            placeholder="Nhập lựa chọn mới..."
                            className="min-w-0 flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 disabled:opacity-50"
                          />
                          <button
                            type="button"
                            disabled={
                              disabled ||
                              group.options.length >= MAX_SUGGESTION_OPTIONS
                            }
                            onClick={() => handleAddOption(groupIndex)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#FF5E14] px-3 py-2.5 text-sm font-semibold text-white hover:bg-[#E9510D] disabled:opacity-50"
                          >
                            <Plus size={14} /> Thêm
                          </button>
                        </div>

                        {chipError && (
                          <p
                            role="alert"
                            className="mt-1 text-xs font-medium text-rose-600"
                          >
                            {chipError}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                disabled={disabled || drafts.length >= MAX_SUGGESTION_GROUPS}
                onClick={handleAddGroup}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-orange-300 bg-white px-3 py-2 text-sm font-semibold text-[#FF5E14] transition hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus size={14} />
                Thêm nhóm gợi ý ({drafts.length}/{MAX_SUGGESTION_GROUPS})
              </button>
            </div>
          )}
        </>
      )}

      {error && (
        <p role="alert" className="text-xs font-medium text-rose-600">
          {error}
        </p>
      )}
    </div>
  );
}
