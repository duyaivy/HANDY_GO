"use client";

import React, { useRef, useState } from "react";
import { ArrowUp, X, Wrench } from "lucide-react";
import { ServiceCategory } from "../types";
import { useCreateServiceMutation } from "../hooks/use-services";
import { useResolvedParentCategorySuggestions } from "../hooks/use-resolved-category-suggestions";
import { useUploadImage } from "@/feature/uploads/hooks/use-upload";
import ServicePriceFields from "./service-price-fields";
import InspectionFeeField from "./inspection-fee-field";
import {
  CachedImageUpload,
  ServiceFormFieldErrors,
  ServiceFormFieldName,
  extractServiceApiError,
  resolveCachedImageUpload,
  validateAndBuildCreateServiceBody,
} from "../utils/service-price";
import { SuggestionGroupsEditor } from "@/components/catalog/suggestion-groups-editor";
import {
  ServiceSuggestionGroup,
  SuggestionGroupDraft,
  SuggestionGroupErrors,
  validateSuggestionDraftsForSubmit,
} from "@/shared/validators/suggestion-groups.schema";

interface AddServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: ServiceCategory[];
  categoriesUpdatedAt?: number;
}

export default function AddServiceModal({
  isOpen,
  onClose,
  categories,
  categoriesUpdatedAt,
}: AddServiceModalProps) {
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [basePriceMin, setBasePriceMin] = useState("");
  const [basePriceMax, setBasePriceMax] = useState("");
  const [inspectionFee, setInspectionFee] = useState("");
  const [previewImage, setPreviewImage] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isActive, setIsActive] = useState(true);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ServiceFormFieldErrors>({});
  const [isInheritingSuggestions, setIsInheritingSuggestions] = useState(true);
  const [suggestionDrafts, setSuggestionDrafts] = useState<
    SuggestionGroupDraft[]
  >([]);
  const [suggestionError, setSuggestionError] = useState("");
  const [suggestionGroupErrors, setSuggestionGroupErrors] = useState<
    Record<number, SuggestionGroupErrors>
  >({});
  const [pendingSuggestionChips, setPendingSuggestionChips] = useState<
    Record<number, string>
  >({});
  const [pendingJsonText, setPendingJsonText] = useState("");
  const [hasPendingJsonError, setHasPendingJsonError] = useState(false);

  const clearFieldError = (field: ServiceFormFieldName) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadedImageCacheRef = useRef<CachedImageUpload | null>(null);

  const createService = useCreateServiceMutation();
  const uploadImage = useUploadImage();
  const resolvedParentCategory = useResolvedParentCategorySuggestions({
    targetCategoryId: categoryId,
    enabled: isOpen && Boolean(categoryId),
    categories,
    categoriesUpdatedAt,
  });

  const isSubmitting = createService.isPending || uploadImage.isPending;

  if (!isOpen) return null;

  const handleClose = () => {
    uploadedImageCacheRef.current = null;
    setSelectedFile(null);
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
      setPreviewImage(reader.result as string);
    };

    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isSubmitting) return;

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

    const validation = validateAndBuildCreateServiceBody({
      name,
      categoryId,
      description,
      iconUrl: null,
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

    try {
      // 1. Upload ảnh trước nếu người dùng chọn ảnh (tái sử dụng URL đã cache khi retry)
      const resolvedImage = await resolveCachedImageUpload({
        selectedFile,
        cache: uploadedImageCacheRef.current,
        upload: uploadImage.mutateAsync,
      });
      uploadedImageCacheRef.current = resolvedImage.nextCache;
      const iconUrl = resolvedImage.url;

      // 2. Gọi API POST tạo Service
      await createService.mutateAsync({
        ...validation.body,
        iconUrl,
      });

      // 3. Reset form sau khi thành công
      setName("");
      setCategoryId("");
      setDescription("");
      setBasePriceMin("");
      setBasePriceMax("");
      setInspectionFee("");
      setPreviewImage("");
      setSelectedFile(null);
      uploadedImageCacheRef.current = null;
      setIsActive(true);
      setIsInheritingSuggestions(true);
      setSuggestionDrafts([]);
      setSuggestionError("");
      setSuggestionGroupErrors({});
      setPendingSuggestionChips({});
      setPendingJsonText("");
      setHasPendingJsonError(false);
      setError("");
      setFieldErrors({});

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      // 4. Đóng modal
      onClose();
    } catch (err) {
      console.error("Lỗi thêm dịch vụ:", err);
      const parsed = extractServiceApiError(
        err,
        "Thêm dịch vụ thất bại. Vui lòng thử lại.",
      );
      setFieldErrors(parsed.fieldErrors);
      setError(parsed.formError);
    }
  };

  const parentCategoryName = resolvedParentCategory.categoryName;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4 sm:p-6">
      <button
        type="button"
        aria-label="Đóng modal"
        onClick={handleClose}
        disabled={isSubmitting}
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
      />

      <div className="relative z-10 my-auto w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="max-h-[90vh] overflow-y-auto p-6 sm:p-7">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <h2 className="text-lg font-bold text-slate-900">Thêm dịch vụ</h2>

          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* HÌNH ẢNH */}
          <div>
            <label className="mb-2 block text-xs font-bold text-slate-700">
              Hình ảnh
            </label>

            <div className="flex items-center gap-3">
              <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-orange-200 bg-[#FFF9F5] p-1">
                {previewImage ? (
                  <img
                    src={previewImage}
                    alt="Ảnh dịch vụ"
                    className="h-full w-full rounded-xl object-cover"
                  />
                ) : (
                  <Wrench size={30} className="text-[#FF5E14]" />
                )}
              </div>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => fileInputRef.current?.click()}
                className="flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-orange-300 transition hover:bg-orange-50/40 disabled:opacity-50"
              >
                <ArrowUp className="h-4 w-4" />
                <span className="text-xs font-semibold text-slate-700">
                  Chọn ảnh
                </span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                disabled={isSubmitting}
                className="hidden"
              />
            </div>
          </div>

          {/* TÊN DỊCH VỤ */}
          <div>
            <label
              htmlFor="add-service-name"
              className="mb-1.5 block text-xs font-bold text-slate-700"
            >
              Tên dịch vụ <span className="text-rose-500">*</span>
            </label>

            <input
              id="add-service-name"
              type="text"
              required
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clearFieldError("name");
              }}
              disabled={isSubmitting}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={
                fieldErrors.name ? "add-service-name-error" : undefined
              }
              placeholder="Nhập tên dịch vụ..."
              className={`w-full rounded-xl border px-4 py-2.5 text-sm outline-none focus:ring-2 disabled:opacity-50 ${
                fieldErrors.name
                  ? "border-rose-400 focus:border-rose-500 focus:ring-rose-100"
                  : "border-slate-200 focus:border-orange-500 focus:ring-orange-100"
              }`}
            />

            {fieldErrors.name && (
              <p
                id="add-service-name-error"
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
              htmlFor="add-service-category"
              className="mb-1.5 block text-xs font-bold text-slate-700"
            >
              Danh mục <span className="text-rose-500">*</span>
            </label>

            <select
              id="add-service-category"
              required
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
                clearFieldError("categoryId");
              }}
              disabled={isSubmitting}
              aria-invalid={Boolean(fieldErrors.categoryId)}
              aria-describedby={
                fieldErrors.categoryId
                  ? "add-service-category-error"
                  : undefined
              }
              className={`w-full rounded-xl border bg-white px-4 py-2.5 text-sm outline-none disabled:opacity-50 ${
                fieldErrors.categoryId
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
                id="add-service-category-error"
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
              htmlFor="add-service-description"
              className="mb-1.5 block text-xs font-bold text-slate-700"
            >
              Mô tả
            </label>

            <textarea
              id="add-service-description"
              rows={3}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                clearFieldError("description");
              }}
              disabled={isSubmitting}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={
                fieldErrors.description
                  ? "add-service-description-error"
                  : undefined
              }
              placeholder="Nhập mô tả dịch vụ..."
              className={`w-full resize-none rounded-xl border px-4 py-2.5 text-sm outline-none disabled:opacity-50 ${
                fieldErrors.description
                  ? "border-rose-400 focus:border-rose-500"
                  : "border-slate-200 focus:border-orange-500"
              }`}
            />

            {fieldErrors.description && (
              <p
                id="add-service-description-error"
                role="alert"
                className="mt-1 text-xs font-medium text-rose-600"
              >
                {fieldErrors.description}
              </p>
            )}
          </div>

          {/* KHOẢNG GIÁ CƠ SỞ */}
          <ServicePriceFields
            idPrefix="add"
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
            required={isActive}
            disabled={isSubmitting}
          />

          <InspectionFeeField
            idPrefix="add"
            value={inspectionFee}
            onChange={(value) => { setInspectionFee(value); clearFieldError("inspectionFee"); }}
            error={fieldErrors.inspectionFee}
            disabled={isSubmitting}
          />

          {/* BỘ GỢI Ý TÌNH TRẠNG DỊCH VỤ */}
          <SuggestionGroupsEditor
            idPrefix="add-service"
            drafts={suggestionDrafts}
            onChange={(next) => {
              setSuggestionDrafts(next);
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
              setHasPendingJsonError(false);
              if (suggestionError) setSuggestionError("");
              if (Object.keys(suggestionGroupErrors).length > 0) {
                setSuggestionGroupErrors({});
              }
              clearFieldError("suggestionGroups");
            }}
            pendingJsonError={hasPendingJsonError ? suggestionError : undefined}
            groupErrors={suggestionGroupErrors}
            error={suggestionError || fieldErrors.suggestionGroups}
            disabled={isSubmitting}
            inheritance={{
              isInheriting: isInheritingSuggestions,
              parentGroups: resolvedParentCategory.suggestionGroups,
              parentCategoryName,
              hasSelectedCategory: Boolean(categoryId),
              isParentLoading: resolvedParentCategory.isLoading,
              isParentError: resolvedParentCategory.isError,
              onRetryParent: resolvedParentCategory.refetch,
              onUseDefaultCategory: () => {
                setIsInheritingSuggestions(true);
                setSuggestionDrafts([]);
                setPendingSuggestionChips({});
                setPendingJsonText("");
                setHasPendingJsonError(false);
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
              id="add-service-status-label"
              className="mb-2 block text-xs font-bold text-slate-700"
            >
              Trạng thái
            </span>

            <div
              role="radiogroup"
              aria-labelledby="add-service-status-label"
              aria-invalid={Boolean(fieldErrors.isActive)}
              aria-describedby={
                fieldErrors.isActive ? "add-service-status-error" : undefined
              }
              className="flex items-center gap-6"
            >
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="add-service-status"
                  checked={isActive}
                  onChange={() => {
                    setIsActive(true);
                    clearFieldError("isActive");
                  }}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(fieldErrors.isActive)}
                  className="accent-[#FF5E14]"
                />
                <span className="text-sm">Active</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="add-service-status"
                  checked={!isActive}
                  onChange={() => {
                    setIsActive(false);
                    clearFieldError("basePriceMin");
                    clearFieldError("basePriceMax");
                    clearFieldError("isActive");
                  }}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(fieldErrors.isActive)}
                  className="accent-[#FF5E14]"
                />
                <span className="text-sm">Disabled</span>
              </label>
            </div>

            {fieldErrors.isActive && (
              <p
                id="add-service-status-error"
                role="alert"
                className="mt-1 text-xs font-medium text-rose-600"
              >
                {fieldErrors.isActive}
              </p>
            )}
          </div>

          {/* THÔNG BÁO LỖI */}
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
              disabled={isSubmitting}
              className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Hủy
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-[#FF5E14] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#E9510D] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Thêm dịch vụ
            </button>
          </div>
        </form>
        </div>
      </div>
    </div>
  );
}
