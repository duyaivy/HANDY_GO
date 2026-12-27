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
import InspectionFeeField from "./inspection-fee-field";
import {
  CachedImageUpload,
  ServiceFormFieldErrors,
  ServiceFormFieldName,
  extractServiceApiError,
  formatServicePriceVnd,
  formatInspectionFee,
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
  if (!isOpen || !service) return null;

  return (
    <EditServiceForm
      key={service.id}
      onClose={onClose}
      service={service}
      categories={categories}
      serviceUpdatedAt={serviceUpdatedAt}
      categoriesUpdatedAt={categoriesUpdatedAt}
      onServiceRefreshed={onServiceRefreshed}
    />
  );
}

type EditServiceFormProps = Omit<EditServiceModalProps, "isOpen" | "service"> & {
  service: ServiceItem;
};

function EditServiceForm({
  onClose,
  service,
  categories,
  serviceUpdatedAt,
  categoriesUpdatedAt,
  onServiceRefreshed,
}: EditServiceFormProps) {
  const [baselineService, setBaselineService] = useState<ServiceItem | null>(
    null,
  );
  const [baselineFetchedAt, setBaselineFetchedAt] = useState(0);
  const [isBaselineConfirmed, setIsBaselineConfirmed] = useState(false);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [categoryIdDraft, setCategoryIdDraft] = useState<string | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState<string | null>(null);
  const [basePriceMinDraft, setBasePriceMinDraft] = useState<string | null>(null);
  const [basePriceMaxDraft, setBasePriceMaxDraft] = useState<string | null>(null);
  const [inspectionFeeDraft, setInspectionFeeDraft] = useState<string | null>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isActiveDraft, setIsActiveDraft] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ServiceFormFieldErrors>({});
  const [isInheritingDraft, setIsInheritingDraft] = useState<boolean | null>(
    null,
  );
  const [suggestionDraftsOverride, setSuggestionDraftsOverride] = useState<
    SuggestionGroupDraft[] | null
  >(null);
  const [suggestionError, setSuggestionError] = useState("");
  const [suggestionGroupErrors, setSuggestionGroupErrors] = useState<
    Record<number, SuggestionGroupErrors>
  >({});
  const [pendingSuggestionChips, setPendingSuggestionChips] = useState<
    Record<number, string>
  >({});
  const [pendingJsonText, setPendingJsonText] = useState("");
  const [hasPendingJsonError, setHasPendingJsonError] = useState(false);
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

  const targetServiceId = baselineService?.id ?? service.id;
  const serviceDetailQuery = useServiceDetailQuery(targetServiceId, true, {
    refetchOnMount: "always",
  });
  const matchingServiceDetail =
    serviceDetailQuery?.data && serviceDetailQuery.data.id === targetServiceId
      ? serviceDetailQuery.data
      : undefined;
  const activeBaseline = baselineService ?? matchingServiceDetail ?? service;

  const name = nameDraft ?? activeBaseline?.name ?? "";
  const categoryId = categoryIdDraft ?? activeBaseline?.categoryId ?? "";
  const description = descriptionDraft ?? activeBaseline?.description ?? "";
  const basePriceMin =
    basePriceMinDraft ?? toEditablePriceString(activeBaseline?.basePriceMin);
  const basePriceMax =
    basePriceMaxDraft ?? toEditablePriceString(activeBaseline?.basePriceMax);
  const inspectionFee = inspectionFeeDraft ?? toEditablePriceString(activeBaseline?.inspectionFee);
  const iconUrl = iconPreviewUrl ?? activeBaseline?.iconUrl ?? "";
  const isActive = isActiveDraft ?? activeBaseline?.isActive ?? true;
  const baselineNormalizedGroups = normalizeStoredSuggestionGroups(
    activeBaseline?.suggestionGroups,
  );
  const isInheritingSuggestions =
    isInheritingDraft ?? baselineNormalizedGroups === null;
  const suggestionDrafts =
    suggestionDraftsOverride ?? toSuggestionGroupDrafts(baselineNormalizedGroups);

  const resolvedParentCategory = useResolvedParentCategorySuggestions({
    targetCategoryId: categoryId,
    enabled: Boolean(categoryId),
    serviceDetail: matchingServiceDetail ?? baselineService,
    serviceDetailUpdatedAt: Math.max(
      matchingServiceDetail ? (serviceDetailQuery?.dataUpdatedAt ?? 0) : 0,
      baselineFetchedAt,
    ),
    service,
    serviceUpdatedAt,
    categories,
    categoriesUpdatedAt,
  });

  const syncUneditedFieldsFromLatest = (
    currentBaseline: ServiceItem,
    latest: ServiceItem,
  ) => {
    const currentNormalizedGroups = isInheritingSuggestions
      ? null
      : validateAndNormalizeSuggestionGroups(suggestionDrafts);
    const currentGroupsForMerge = isInheritingSuggestions
      ? null
      : currentNormalizedGroups && currentNormalizedGroups.success
        ? currentNormalizedGroups.groups
        : undefined;

    const baselineIsInheriting =
      normalizeStoredSuggestionGroups(currentBaseline.suggestionGroups) === null;
    const hasPendingChips = Object.values(pendingSuggestionChips).some(
      (value) => value.trim().length > 0,
    );
    const hasUncommittedSuggestionEdits =
      hasPendingChips ||
      Boolean(pendingJsonText.trim()) ||
      isInheritingSuggestions !== baselineIsInheriting ||
      (suggestionDrafts.length > 0 && !currentNormalizedGroups?.success);

    const merged = resolveConflictBaselineState({
      previousBaseline: currentBaseline,
      latestService: latest,
      currentForm: {
        name,
        categoryId,
        description,
        isActive,
        basePriceMinInput: basePriceMin,
        basePriceMaxInput: basePriceMax,
        inspectionFeeInput: inspectionFee,
        suggestionGroups: currentGroupsForMerge,
      },
    });

    setNameDraft(merged.dirtyFields.name ? merged.nextForm.name : null);
    setCategoryIdDraft(
      merged.dirtyFields.categoryId ? merged.nextForm.categoryId : null,
    );
    setDescriptionDraft(
      merged.dirtyFields.description ? merged.nextForm.description : null,
    );
    setIsActiveDraft(
      merged.dirtyFields.isActive ? merged.nextForm.isActive : null,
    );
    setBasePriceMinDraft(
      merged.dirtyFields.basePriceMin ? merged.nextForm.basePriceMinInput : null,
    );
    setBasePriceMaxDraft(
      merged.dirtyFields.basePriceMax ? merged.nextForm.basePriceMaxInput : null,
    );

    setInspectionFeeDraft(merged.dirtyFields.inspectionFee ? merged.nextForm.inspectionFeeInput ?? "" : null);

    if (!merged.dirtyFields.suggestionGroups && !hasUncommittedSuggestionEdits) {
      setIsInheritingDraft(null);
      setSuggestionDraftsOverride(null);
      setPendingSuggestionChips({});
      setPendingJsonText("");
      setHasPendingJsonError(false);
      setSuggestionError("");
      setSuggestionGroupErrors({});
    }

    if (!selectedFile) {
      setIconPreviewUrl(null);
    }

    setBaselineService(latest);
    onServiceRefreshed?.(latest);
    setFieldErrors(merged.fieldErrors);
    return merged;
  };

  const isDetailFetching = Boolean(
    serviceDetailQuery?.isFetching || serviceDetailQuery?.isPending,
  );
  const isDetailError = Boolean(serviceDetailQuery?.isError);
  const hasSettledFreshDetail = Boolean(
    !isDetailFetching && !isDetailError && matchingServiceDetail,
  );

  if (hasSettledFreshDetail && !isBaselineConfirmed) {
    setIsBaselineConfirmed(true);
  }

  const effectiveBaselineConfirmed =
    isBaselineConfirmed || hasSettledFreshDetail || baselineFetchedAt > 0;

  const isInitialDetailLoading = Boolean(
    !effectiveBaselineConfirmed && isDetailFetching,
  );
  const isInitialDetailError = Boolean(
    !effectiveBaselineConfirmed && !isDetailFetching && isDetailError,
  );
  const isDetailSyncBlocked = isInitialDetailLoading || isInitialDetailError;
  const isSubmitting = updateService.isPending || uploadImage.isPending;
  const isConflictLoading = conflictState?.status === "loading";
  const isFormDisabled = isSubmitting || isConflictLoading || isDetailSyncBlocked;
  const isConflictBlocked =
    conflictState !== null &&
    (conflictState.status !== "loaded" || !conflictState.acknowledged);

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

      setBaselineFetchedAt(Date.now());
      setIsBaselineConfirmed(true);
      queryClient.setQueryData(["services", "detail", latest.id], latest);
      syncUneditedFieldsFromLatest(activeBaseline, latest);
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
      setIconPreviewUrl(reader.result as string);
    };

    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (
      !activeBaseline ||
      isSubmitting ||
      isConflictBlocked ||
      isDetailSyncBlocked
    )
      return;

    let normalizedSuggestionGroups: ServiceSuggestionGroup[] | null = null;

    if (!isInheritingSuggestions) {
      const suggestionValidation = validateSuggestionDraftsForSubmit(
        suggestionDrafts,
        pendingSuggestionChips,
        pendingJsonText,
      );
      if (!suggestionValidation.success) {
        setSuggestionError(suggestionValidation.error);
        setSuggestionGroupErrors(suggestionValidation.groupErrors);
        setHasPendingJsonError(Boolean(suggestionValidation.hasPendingJson));
        return;
      }
      normalizedSuggestionGroups = suggestionValidation.groups;
    }

    setSuggestionError("");
    setSuggestionGroupErrors({});
    setHasPendingJsonError(false);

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
      inspectionFeeInput: inspectionFee,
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

  const parentSuggestionGroups = resolvedParentCategory.suggestionGroups;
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
            {/* TRẠNG THÁI ĐỒNG BỘ DỮ LIỆU DETAIL BAN ĐẦU (P2-02) */}
            {isInitialDetailLoading && (
              <div
                role="status"
                className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-600"
              >
                Đang đồng bộ dữ liệu dịch vụ mới nhất từ hệ thống...
              </div>
            )}

            {isInitialDetailError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700"
              >
                <span>
                  Không thể tải dữ liệu dịch vụ mới nhất từ hệ thống. Vui lòng thử lại trước khi chỉnh sửa để tránh ghi đè dữ liệu.
                </span>
                <button
                  type="button"
                  onClick={() => void serviceDetailQuery?.refetch?.()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
                >
                  <RefreshCw size={13} />
                  Thử lại
                </button>
              </div>
            )}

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
                        Phí khảo sát hiện tại: <span className="font-semibold">{formatInspectionFee(conflictState.latestService.inspectionFee)}</span>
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
                  disabled={isFormDisabled}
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
                  disabled={isFormDisabled}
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
                  setNameDraft(event.target.value);
                  clearFieldError("name");
                }}
                disabled={isFormDisabled}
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
                  setCategoryIdDraft(event.target.value);
                  clearFieldError("categoryId");
                }}
                disabled={isFormDisabled}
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
                  setDescriptionDraft(event.target.value);
                  clearFieldError("description");
                }}
                disabled={isFormDisabled}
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
                setBasePriceMinDraft(value);
                clearFieldError("basePriceMin");
                clearFieldError("basePriceMax");
              }}
              onBasePriceMaxChange={(value) => {
                setBasePriceMaxDraft(value);
                clearFieldError("basePriceMax");
              }}
              minError={fieldErrors.basePriceMin}
              maxError={fieldErrors.basePriceMax}
              required={requirePricePair}
              disabled={isFormDisabled}
              showEditScopeNote
            />

            <InspectionFeeField
              idPrefix="edit"
              value={inspectionFee}
              onChange={(value) => { setInspectionFeeDraft(value); clearFieldError("inspectionFee"); }}
              error={fieldErrors.inspectionFee}
              disabled={isFormDisabled}
              configured={activeBaseline.inspectionFee != null}
            />

            {/* BỘ GỢI Ý TÌNH TRẠNG DỊCH VỤ */}
            <SuggestionGroupsEditor
              idPrefix="edit-service"
              drafts={suggestionDrafts}
              onChange={(next) => {
                setSuggestionDraftsOverride(next);
                if (isInheritingDraft === null) {
                  setIsInheritingDraft(isInheritingSuggestions);
                }
                setHasPendingJsonError(false);
                if (suggestionError) setSuggestionError("");
                if (Object.keys(suggestionGroupErrors).length > 0) {
                  setSuggestionGroupErrors({});
                }
                clearFieldError("suggestionGroups");
              }}
              pendingChipInputs={pendingSuggestionChips}
              onPendingChipInputsChange={(next) => {
                setPendingSuggestionChips(next);
                if (
                  suggestionDraftsOverride === null &&
                  Object.values(next).some((val) => val.trim().length > 0)
                ) {
                  setSuggestionDraftsOverride(suggestionDrafts);
                }
                if (
                  isInheritingDraft === null &&
                  Object.values(next).some((val) => val.trim().length > 0)
                ) {
                  setIsInheritingDraft(isInheritingSuggestions);
                }
                setHasPendingJsonError(false);
                if (suggestionError) setSuggestionError("");
                if (Object.keys(suggestionGroupErrors).length > 0) {
                  setSuggestionGroupErrors({});
                }
                clearFieldError("suggestionGroups");
              }}
              pendingJsonText={pendingJsonText}
              onPendingJsonTextChange={(next) => {
                setPendingJsonText(next);
                if (suggestionDraftsOverride === null && next.trim().length > 0) {
                  setSuggestionDraftsOverride(suggestionDrafts);
                }
                if (isInheritingDraft === null && next.trim().length > 0) {
                  setIsInheritingDraft(isInheritingSuggestions);
                }
                setHasPendingJsonError(false);
                if (suggestionError) setSuggestionError("");
                if (Object.keys(suggestionGroupErrors).length > 0) {
                  setSuggestionGroupErrors({});
                }
                clearFieldError("suggestionGroups");
              }}
              pendingJsonError={
                hasPendingJsonError ? suggestionError : undefined
              }
              groupErrors={suggestionGroupErrors}
              error={suggestionError || fieldErrors.suggestionGroups}
              disabled={isFormDisabled}
              inheritance={{
                isInheriting: isInheritingSuggestions,
                parentGroups: parentSuggestionGroups,
                parentCategoryName,
                hasSelectedCategory: Boolean(categoryId),
                isParentLoading: resolvedParentCategory.isLoading,
                isParentError: resolvedParentCategory.isError,
                onRetryParent: resolvedParentCategory.refetch,
                onUseDefaultCategory: () => {
                  setIsInheritingDraft(true);
                  setSuggestionDraftsOverride([]);
                  setPendingSuggestionChips({});
                  setPendingJsonText("");
                  setHasPendingJsonError(false);
                  setSuggestionError("");
                  setSuggestionGroupErrors({});
                  clearFieldError("suggestionGroups");
                },
                onEnableOverride: () => {
                  setIsInheritingDraft(false);
                  if (suggestionDraftsOverride === null) {
                    setSuggestionDraftsOverride(suggestionDrafts);
                  }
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
                      setIsActiveDraft(true);
                      clearFieldError("isActive");
                    }}
                    disabled={isFormDisabled}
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
                      setIsActiveDraft(false);
                      clearFieldError("basePriceMin");
                      clearFieldError("basePriceMax");
                      clearFieldError("isActive");
                    }}
                    disabled={isFormDisabled}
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
                disabled={
                  isSubmitting || isConflictBlocked || isDetailSyncBlocked
                }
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
