"use client";

import React, { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUp, RefreshCw, X, Wrench } from "lucide-react";
import { ServiceCategory, ServiceItem } from "../types";
import serviceApiRequest from "../api/service.api";
import {
  useServiceDetailQuery,
  useUpdateServiceMutation,
} from "../hooks/use-services";
import { useResolvedParentCategorySuggestions } from "../hooks/use-resolved-category-suggestions";
import { useUploadImage } from "@/feature/uploads/hooks/use-upload";
import ServicePriceFields from "./service-price-fields";
import {
  CachedImageUpload,
  ServiceFormFieldErrors,
  ServiceFormFieldName,
  extractServiceApiError,
  formatServicePriceVnd,
  hasServiceBaselineChanged,
  parseStoredPriceNumber,
  resolveCachedImageUpload,
  resolveConflictBaselineState,
  toEditablePriceString,
  validateAndBuildEditServiceBody,
} from "../utils/service-price";
import { SuggestionGroupsEditor } from "@/components/catalog/suggestion-groups-editor";
import {
  ServiceSuggestionGroup,
  SuggestionGroupDraft,
  SuggestionGroupErrors,
  normalizeStoredSuggestionGroups,
  toSuggestionGroupDrafts,
  validateAndNormalizeSuggestionGroups,
  validateSuggestionDraftsForSubmit,
} from "@/shared/validators/suggestion-groups.schema";

interface EditServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  service: ServiceItem | null;
  categories: ServiceCategory[];
  serviceUpdatedAt?: number;
  categoriesUpdatedAt?: number;
  onServiceRefreshed?: (service: ServiceItem) => void;
}

type BaselineRefreshOptions = {
  isPriceRangeError?: boolean;
  rangeFieldErrors?: ServiceFormFieldErrors;
};

type ConflictResolutionState =
  | { status: "loading"; message: string }
  | {
    status: "loaded";
    message: string;
    latestService: ServiceItem;
    acknowledged: boolean;
  }
  | {
    status: "fetch_failed";
    message: string;
    fetchError: string;
    refreshOptions?: BaselineRefreshOptions;
  };

export default function EditServiceModal({
  isOpen,
  onClose,
  service,
  categories,
  serviceUpdatedAt,
  categoriesUpdatedAt,
  onServiceRefreshed,
}: EditServiceModalProps) {
  const [baselineService, setBaselineService] = useState<ServiceItem | null>(
    service,
  );
  const [baselineFetchedAt, setBaselineFetchedAt] = useState(0);
  const [name, setName] = useState(service?.name ?? "");
  const [categoryId, setCategoryId] = useState(service?.categoryId ?? "");
  const [description, setDescription] = useState(service?.description ?? "");
  const [basePriceMin, setBasePriceMin] = useState(
    toEditablePriceString(service?.basePriceMin),
  );
  const [basePriceMax, setBasePriceMax] = useState(
    toEditablePriceString(service?.basePriceMax),
  );
  const [iconUrl, setIconUrl] = useState(service?.iconUrl ?? "");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isActive, setIsActive] = useState(service?.isActive ?? true);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ServiceFormFieldErrors>({});
  const initialNormalizedGroups = normalizeStoredSuggestionGroups(
    service?.suggestionGroups,
  );
  const [isInheritingSuggestions, setIsInheritingSuggestions] = useState(
    initialNormalizedGroups === null,
  );
  const [suggestionDrafts, setSuggestionDrafts] = useState<
    SuggestionGroupDraft[]
  >(toSuggestionGroupDrafts(initialNormalizedGroups));
  const [suggestionError, setSuggestionError] = useState("");
  const [suggestionGroupErrors, setSuggestionGroupErrors] = useState<
    Record<number, SuggestionGroupErrors>
  >({});
  const [pendingSuggestionChips, setPendingSuggestionChips] = useState<
    Record<number, string>
  >({});
  const [conflictState, setConflictState] =
    useState<ConflictResolutionState | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadedImageCacheRef = useRef<CachedImageUpload | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const queryClient = useQueryClient();
  const updateService = useUpdateServiceMutation();
  const uploadImage = useUploadImage();

  const clearFieldError = (field: ServiceFormFieldName) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const activeBaseline = baselineService ?? service;
  const serviceDetailQuery = useServiceDetailQuery(
    activeBaseline?.id ?? "",
    isOpen && Boolean(activeBaseline),
  );
  const resolvedParentCategory = useResolvedParentCategorySuggestions({
    targetCategoryId: categoryId,
    enabled: isOpen && Boolean(categoryId),
    serviceDetail: serviceDetailQuery?.data ?? baselineService,
    serviceDetailUpdatedAt: Math.max(
      serviceDetailQuery?.dataUpdatedAt ?? 0,
      baselineFetchedAt,
    ),
    service,
    serviceUpdatedAt,
    categories,
    categoriesUpdatedAt,
  });

  const isSubmitting = updateService.isPending || uploadImage.isPending;
  const isConflictLoading = conflictState?.status === "loading";
  const isConflictBlocked =
    conflictState !== null &&
    (conflictState.status !== "loaded" || !conflictState.acknowledged);

  if (!isOpen || !activeBaseline) return null;

  const fetchLatestBaseline = async (
    conflictMessage: string,
    options?: BaselineRefreshOptions,
  ) => {
    setConflictState({ status: "loading", message: conflictMessage });
    void queryClient.invalidateQueries({ queryKey: ["services"] });

    try {
      const response = await serviceApiRequest.detail(activeBaseline.id);
      if (!isMountedRef.current) return;

      const latest = response.payload?.data;
      if (!latest) {
        throw new Error("Không nhận được dữ liệu dịch vụ mới nhất.");
      }

      if (
        options?.isPriceRangeError &&
        !hasServiceBaselineChanged(activeBaseline, latest)
      ) {
        setConflictState(null);
        setFieldErrors(options.rangeFieldErrors ?? {});
        setError(conflictMessage);
        return;
      }

      const currentNormalizedGroups = isInheritingSuggestions
        ? null
        : validateAndNormalizeSuggestionGroups(suggestionDrafts);
      const currentGroupsForMerge =
        isInheritingSuggestions
          ? null
          : currentNormalizedGroups && currentNormalizedGroups.success
            ? currentNormalizedGroups.groups
            : undefined;

      const merged = resolveConflictBaselineState({
        previousBaseline: activeBaseline,
        latestService: latest,
        currentForm: {
          name,
          categoryId,
          description,
          isActive,
          basePriceMinInput: basePriceMin,
          basePriceMaxInput: basePriceMax,
          suggestionGroups: currentGroupsForMerge,
        },
      });

      setName(merged.nextForm.name);
      setCategoryId(merged.nextForm.categoryId);
      setDescription(merged.nextForm.description);
      setIsActive(merged.nextForm.isActive);
      setBasePriceMin(merged.nextForm.basePriceMinInput);
      setBasePriceMax(merged.nextForm.basePriceMaxInput);
      if (!merged.dirtyFields.suggestionGroups) {
        const latestNorm = normalizeStoredSuggestionGroups(
          latest.suggestionGroups,
        );
        setIsInheritingSuggestions(latestNorm === null);
        setSuggestionDrafts(toSuggestionGroupDrafts(latestNorm));
        setPendingSuggestionChips({});
      }

      if (!selectedFile) {
        setIconUrl(latest.iconUrl ?? "");
      }

      setBaselineService(latest);
      setBaselineFetchedAt(Date.now());
      queryClient.setQueryData(["services", "detail", latest.id], latest);
      onServiceRefreshed?.(latest);
      setFieldErrors(merged.fieldErrors);
      setError("");
      setConflictState({
        status: "loaded",
        message: conflictMessage,
        latestService: latest,
        acknowledged: false,
      });
    } catch (fetchErr) {
      if (!isMountedRef.current) return;
      const parsedFetch = extractServiceApiError(
        fetchErr,
        "Không thể tải dữ liệu mới nhất từ hệ thống. Vui lòng thử tải lại.",
      );
      setConflictState({
        status: "fetch_failed",
        message: conflictMessage,
        fetchError: parsedFetch.formError,
        refreshOptions: options,
      });
    }
  };

  const handleClose = () => {
    uploadedImageCacheRef.current = null;
    setSelectedFile(null);
    setConflictState(null);
    onClose();
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.");
      event.target.value = "";
      return;
    }

    uploadedImageCacheRef.current = null;
    setSelectedFile(file);
    setError("");

    const reader = new FileReader();

    reader.onloadend = () => {
      setIconUrl(reader.result as string);
    };

    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!activeBaseline || isSubmitting || isConflictBlocked) return;

    let normalizedSuggestionGroups: ServiceSuggestionGroup[] | null = null;

    if (!isInheritingSuggestions) {
      const suggestionValidation = validateSuggestionDraftsForSubmit(
        suggestionDrafts,
        pendingSuggestionChips,
      );
      if (!suggestionValidation.success) {
        setSuggestionError(suggestionValidation.error);
        setSuggestionGroupErrors(suggestionValidation.groupErrors);
        return;
      }
      normalizedSuggestionGroups = suggestionValidation.groups;
    }

    setSuggestionError("");
    setSuggestionGroupErrors({});

    const validation = validateAndBuildEditServiceBody({
      service: activeBaseline,
      name,
      categoryId,
      description,
      iconUrl: activeBaseline.iconUrl ?? null,
      iconChanged: Boolean(selectedFile),
      isActive,
      basePriceMinInput: basePriceMin,
      basePriceMaxInput: basePriceMax,
      suggestionGroups: normalizedSuggestionGroups,
    });

    if (!validation.success) {
      setFieldErrors(validation.fieldErrors);
      setError(validation.formError ?? "");
      return;
    }

    setError("");
    setFieldErrors({});

    // Không gọi PATCH nếu người dùng chưa thay đổi bất kỳ trường nào
    if (!validation.hasChanges && !selectedFile) {
      setConflictState(null);
      onClose();
      return;
    }

    try {
      const patchBody = { ...validation.body };

      // Chỉ upload và gửi iconUrl khi người dùng thay ảnh mới; tái sử dụng URL đã cache khi retry
      if (selectedFile) {
        const resolved = await resolveCachedImageUpload({
          selectedFile,
          cache: uploadedImageCacheRef.current,
          upload: uploadImage.mutateAsync,
        });
        uploadedImageCacheRef.current = resolved.nextCache;
        patchBody.iconUrl = resolved.url;
      }

      // PATCH cập nhật Service (không auto-retry khi 409)
      await updateService.mutateAsync({
        id: activeBaseline.id,
        body: patchBody,
      });

      uploadedImageCacheRef.current = null;
      setSelectedFile(null);
      setConflictState(null);
      onClose();
    } catch (err) {
      console.error("Lỗi cập nhật dịch vụ:", err);
      const parsed = extractServiceApiError(
        err,
        "Cập nhật dịch vụ thất bại. Vui lòng thử lại.",
      );

      if (parsed.conflictType === "concurrent_update" || parsed.isPriceRangeError) {
        await fetchLatestBaseline(parsed.formError, {
          isPriceRangeError: parsed.isPriceRangeError,
          rangeFieldErrors: parsed.fieldErrors,
        });
        return;
      }

      setFieldErrors(parsed.fieldErrors);
      setError(parsed.formError);
      if (parsed.shouldRefresh) {
        void queryClient.invalidateQueries({ queryKey: ["services"] });
      }
    }
  };

  const baselineMinNum = parseStoredPriceNumber(activeBaseline.basePriceMin);
  const baselineMaxNum = parseStoredPriceNumber(activeBaseline.basePriceMax);
  const currentMinNum = parseStoredPriceNumber(basePriceMin);
  const currentMaxNum = parseStoredPriceNumber(basePriceMax);

  const requirePricePair =
    (!activeBaseline.isActive && isActive) ||
    currentMinNum !== baselineMinNum ||
    currentMaxNum !== baselineMaxNum ||
    Boolean(basePriceMin.trim()) !== Boolean(toEditablePriceString(activeBaseline.basePriceMin)) ||
    Boolean(basePriceMax.trim()) !== Boolean(toEditablePriceString(activeBaseline.basePriceMax));

  const parentSuggestionGroups =
    resolvedParentCategory.suggestionGroups ?? null;
  const parentCategoryName = resolvedParentCategory.categoryName;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4 sm:p-6">
      <button
        type="button"
        aria-label="Đóng modal"
        onClick={handleClose}
        disabled={isSubmitting || isConflictLoading}
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
      />

      <div className="relative z-10 my-auto w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="max-h-[90vh] overflow-y-auto p-6 sm:p-7 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb:hover]:bg-slate-400">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-lg font-bold text-slate-900">
              Chỉnh sửa dịch vụ
            </h2>

            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting || isConflictLoading}
              className="rounded-full p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
            >
              <X size={20} />
            </button>
          </div>

          <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
            {/* CẢNH BÁO XUNG ĐỘT CẬP NHẬT (409) */}
            {conflictState && (
              <div
                role="alert"
                className="space-y-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950"
              >
                <p className="font-bold text-amber-900">
                  Xung đột dữ liệu cập nhật
                </p>
                <p className="leading-5">{conflictState.message}</p>

                {conflictState.status === "loading" && (
                  <p className="font-medium text-amber-800">
                    Đang tải dữ liệu mới nhất từ hệ thống...
                  </p>
                )}

                {conflictState.status === "fetch_failed" && (
                  <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-rose-700">
                    <p>{conflictState.fetchError}</p>
                    <button
                      type="button"
                      onClick={() =>
                        void fetchLatestBaseline(
                          conflictState.message,
                          conflictState.refreshOptions,
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      <RefreshCw size={13} />
                      Tải lại dữ liệu mới nhất
                    </button>
                  </div>
                )}

                {conflictState.status === "loaded" && (
                  <div className="space-y-2 rounded-xl border border-amber-200 bg-white p-2.5 text-slate-700">
                    <p className="font-semibold text-slate-900">
                      Dữ liệu hiện tại trên hệ thống:
                    </p>
                    <div className="grid grid-cols-1 gap-1 text-[11px]">
                      <p>
                        Tên dịch vụ:{" "}
                        <span className="font-semibold text-slate-900">
                          {conflictState.latestService.name}
                        </span>
                      </p>
                      <p>
                        Giá báo tối thiểu hiện tại:{" "}
                        <span className="font-semibold tabular-nums text-slate-900">
                          {formatServicePriceVnd(
                            conflictState.latestService.basePriceMin,
                          )}
                        </span>
                      </p>
                      <p>
                        Giá tham khảo tối đa hiện tại:{" "}
                        <span className="font-semibold tabular-nums text-slate-900">
                          {formatServicePriceVnd(
                            conflictState.latestService.basePriceMax,
                          )}
                        </span>
                      </p>
                      <p>
                        Trạng thái hiện tại:{" "}
                        <span className="font-semibold text-slate-900">
                          {conflictState.latestService.isActive
                            ? "Active"
                            : "Disabled"}
                        </span>
                      </p>
                    </div>

                    <label className="flex cursor-pointer items-start gap-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={conflictState.acknowledged}
                        onChange={(event) =>
                          setConflictState((prev) =>
                            prev && prev.status === "loaded"
                              ? { ...prev, acknowledged: event.target.checked }
                              : prev,
                          )
                        }
                        className="mt-0.5 accent-[#FF5E14]"
                      />
                      <span>
                        Tôi đã xem dữ liệu mới nhất trên hệ thống và xác nhận lưu
                        thay đổi của mình.
                      </span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* HÌNH ẢNH */}
            <div>
              <label className="mb-2 block text-xs font-bold text-slate-700">
                Hình ảnh
              </label>

              <div className="flex items-center gap-3">
                <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-orange-200 bg-[#FFF9F5]">
                  {iconUrl ? (
                    <img
                      src={iconUrl}
                      alt={name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Wrench size={30} className="text-[#FF5E14]" />
                  )}
                </div>

                <button
                  type="button"
                  disabled={isSubmitting || isConflictLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex h-24 w-24 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-orange-300 hover:bg-orange-50 disabled:opacity-50"
                >
                  <ArrowUp size={18} />
                  <span className="text-xs font-semibold">Thay ảnh</span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  disabled={isSubmitting || isConflictLoading}
                  className="hidden"
                />
              </div>
            </div>

            {/* TÊN DỊCH VỤ */}
            <div>
              <label
                htmlFor="edit-service-name"
                className="mb-1.5 block text-xs font-bold text-slate-700"
              >
                Tên dịch vụ <span className="text-rose-500">*</span>
              </label>

              <input
                id="edit-service-name"
                required
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  clearFieldError("name");
                }}
                disabled={isSubmitting || isConflictLoading}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={
                  fieldErrors.name ? "edit-service-name-error" : undefined
                }
                className={`w-full rounded-xl border px-4 py-2.5 text-sm outline-none disabled:opacity-50 ${fieldErrors.name
                    ? "border-rose-400 focus:border-rose-500"
                    : "border-slate-200 focus:border-orange-500"
                  }`}
              />

              {fieldErrors.name && (
                <p
                  id="edit-service-name-error"
                  role="alert"
                  className="mt-1 text-xs font-medium text-rose-600"
                >
                  {fieldErrors.name}
                </p>
              )}
            </div>

            {/* DANH MỤC */}
            <div>
              <label
                htmlFor="edit-service-category"
                className="mb-1.5 block text-xs font-bold text-slate-700"
              >
                Danh mục <span className="text-rose-500">*</span>
              </label>

              <select
                id="edit-service-category"
                required
                value={categoryId}
                onChange={(event) => {
                  setCategoryId(event.target.value);
                  clearFieldError("categoryId");
                }}
                disabled={isSubmitting || isConflictLoading}
                aria-invalid={Boolean(fieldErrors.categoryId)}
                aria-describedby={
                  fieldErrors.categoryId ? "edit-service-category-error" : undefined
                }
                className={`w-full rounded-xl border bg-white px-4 py-2.5 text-sm outline-none disabled:opacity-50 ${fieldErrors.categoryId
                    ? "border-rose-400 focus:border-rose-500"
                    : "border-slate-200 focus:border-orange-500"
                  }`}
              >
                <option value="">Chọn danh mục</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>

              {fieldErrors.categoryId && (
                <p
                  id="edit-service-category-error"
                  role="alert"
                  className="mt-1 text-xs font-medium text-rose-600"
                >
                  {fieldErrors.categoryId}
                </p>
              )}
            </div>

            {/* MÔ TẢ */}
            <div>
              <label
                htmlFor="edit-service-description"
                className="mb-1.5 block text-xs font-bold text-slate-700"
              >
                Mô tả
              </label>

              <textarea
                id="edit-service-description"
                rows={3}
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  clearFieldError("description");
                }}
                disabled={isSubmitting || isConflictLoading}
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={
                  fieldErrors.description
                    ? "edit-service-description-error"
                    : undefined
                }
                className={`w-full resize-none rounded-xl border px-4 py-2.5 text-sm outline-none disabled:opacity-50 ${fieldErrors.description
                    ? "border-rose-400 focus:border-rose-500"
                    : "border-slate-200 focus:border-orange-500"
                  }`}
              />

              {fieldErrors.description && (
                <p
                  id="edit-service-description-error"
                  role="alert"
                  className="mt-1 text-xs font-medium text-rose-600"
                >
                  {fieldErrors.description}
                </p>
              )}
            </div>

            {/* KHOẢNG GIÁ CƠ SỞ */}
            <ServicePriceFields
              idPrefix="edit"
              basePriceMin={basePriceMin}
              basePriceMax={basePriceMax}
              onBasePriceMinChange={(value) => {
                setBasePriceMin(value);
                clearFieldError("basePriceMin");
                clearFieldError("basePriceMax");
              }}
              onBasePriceMaxChange={(value) => {
                setBasePriceMax(value);
                clearFieldError("basePriceMax");
              }}
              minError={fieldErrors.basePriceMin}
              maxError={fieldErrors.basePriceMax}
              required={requirePricePair}
              disabled={isSubmitting || isConflictLoading}
              showEditScopeNote
            />

            {/* BỘ GỢI Ý TÌNH TRẠNG DỊCH VỤ */}
            <SuggestionGroupsEditor
              idPrefix="edit-service"
              drafts={suggestionDrafts}
              onChange={(next) => {
                setSuggestionDrafts(next);
                if (suggestionError) setSuggestionError("");
                if (Object.keys(suggestionGroupErrors).length > 0) {
                  setSuggestionGroupErrors({});
                }
                clearFieldError("suggestionGroups");
              }}
              pendingChipInputs={pendingSuggestionChips}
              onPendingChipInputsChange={(next) => {
                setPendingSuggestionChips(next);
                if (suggestionError) setSuggestionError("");
                if (Object.keys(suggestionGroupErrors).length > 0) {
                  setSuggestionGroupErrors({});
                }
                clearFieldError("suggestionGroups");
              }}
              groupErrors={suggestionGroupErrors}
              error={suggestionError || fieldErrors.suggestionGroups}
              disabled={isSubmitting || isConflictLoading}
              inheritance={{
                isInheriting: isInheritingSuggestions,
                parentGroups: parentSuggestionGroups,
                parentCategoryName,
                onUseDefaultCategory: () => {
                  setIsInheritingSuggestions(true);
                  setSuggestionDrafts([]);
                  setPendingSuggestionChips({});
                  setSuggestionError("");
                  setSuggestionGroupErrors({});
                  clearFieldError("suggestionGroups");
                },
                onEnableOverride: () => {
                  setIsInheritingSuggestions(false);
                  setSuggestionError("");
                  setSuggestionGroupErrors({});
                },
              }}
            />

            {/* TRẠNG THÁI */}
            <div>
              <span
                id="edit-service-status-label"
                className="mb-2 block text-xs font-bold text-slate-700"
              >
                Trạng thái
              </span>

              <div
                role="radiogroup"
                aria-labelledby="edit-service-status-label"
                aria-invalid={Boolean(fieldErrors.isActive)}
                aria-describedby={
                  fieldErrors.isActive ? "edit-service-status-error" : undefined
                }
                className="flex gap-6"
              >
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="edit-service-status"
                    checked={isActive}
                    onChange={() => {
                      setIsActive(true);
                      clearFieldError("isActive");
                    }}
                    disabled={isSubmitting || isConflictLoading}
                    aria-invalid={Boolean(fieldErrors.isActive)}
                    className="accent-[#FF5E14]"
                  />
                  <span className="text-sm">Active</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="edit-service-status"
                    checked={!isActive}
                    onChange={() => {
                      setIsActive(false);
                      clearFieldError("basePriceMin");
                      clearFieldError("basePriceMax");
                      clearFieldError("isActive");
                    }}
                    disabled={isSubmitting || isConflictLoading}
                    aria-invalid={Boolean(fieldErrors.isActive)}
                    className="accent-[#FF5E14]"
                  />
                  <span className="text-sm">Disabled</span>
                </label>
              </div>

              {fieldErrors.isActive && (
                <p
                  id="edit-service-status-error"
                  role="alert"
                  className="mt-1 text-xs font-medium text-rose-600"
                >
                  {fieldErrors.isActive}
                </p>
              )}
            </div>

            {/* LỖI */}
            {error && (
              <p
                role="alert"
                className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-600"
              >
                {error}
              </p>
            )}

            {/* FOOTER */}
            <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={handleClose}
                disabled={isSubmitting || isConflictLoading}
                className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Hủy
              </button>

              <button
                type="submit"
                disabled={isSubmitting || isConflictBlocked}
                className="rounded-xl bg-[#FF5E14] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#E9510D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Lưu thay đổi
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
