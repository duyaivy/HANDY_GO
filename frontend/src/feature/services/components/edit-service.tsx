
  "use client";

  import React, { useRef, useState } from "react";
  import { useQueryClient } from "@tanstack/react-query";
  import { ArrowUp, X, Wrench } from "lucide-react";
  import { ServiceCategory, ServiceItem } from "../types";
  import { useUpdateServiceMutation } from "../hooks/use-services";
  import { useUploadImage } from "@/feature/uploads/hooks/use-upload";
  import ServicePriceFields from "./service-price-fields";
  import {
    ServiceFormFieldErrors,
    ServiceFormFieldName,
    extractServiceApiError,
    toEditablePriceString,
    validateAndBuildEditServiceBody,
  } from "../utils/service-price";

  interface EditServiceModalProps {
    isOpen: boolean;
    onClose: () => void;
    service: ServiceItem | null;
    categories: ServiceCategory[];
  }

  export default function EditServiceModal({
    isOpen,
    onClose,
    service,
    categories,
  }: EditServiceModalProps) {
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

    const fileInputRef = useRef<HTMLInputElement>(null);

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

    const isSubmitting = updateService.isPending || uploadImage.isPending;

    if (!isOpen || !service) return null;

    const handleFileChange = (
      event: React.ChangeEvent<HTMLInputElement>,
    ) => {
      const file = event.target.files?.[0];

      if (!file) return;

      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        setError("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.");
        event.target.value = "";
        return;
      }

      setSelectedFile(file);
      setError("");

      const reader = new FileReader();

      reader.onloadend = () => {
        setIconUrl(reader.result as string);
      };

      reader.readAsDataURL(file);
    };

    const handleSubmit = async (
      event: React.FormEvent<HTMLFormElement>,
    ) => {
      event.preventDefault();

      if (!service || isSubmitting) return;

      const validation = validateAndBuildEditServiceBody({
        service,
        name,
        categoryId,
        description,
        iconUrl: service.iconUrl ?? null,
        isActive,
        basePriceMinInput: basePriceMin,
        basePriceMaxInput: basePriceMax,
      });

      if (!validation.success) {
        setFieldErrors(validation.fieldErrors);
        setError(validation.formError ?? "");
        return;
      }

      setError("");
      setFieldErrors({});

      try {
        // Giữ URL ảnh cũ nếu không chọn ảnh mới
        let uploadedIconUrl: string | null = service.iconUrl ?? null;

        // Upload ảnh mới nếu người dùng thay ảnh
        if (selectedFile) {
          const uploadResponse = await uploadImage.mutateAsync(selectedFile);

          uploadedIconUrl = uploadResponse.payload.data.url;

          if (!uploadedIconUrl) {
            throw new Error("Không nhận được URL ảnh từ Backend.");
          }
        }

        // PATCH cập nhật Service
        await updateService.mutateAsync({
          id: service.id,
          body: {
            ...validation.body,
            iconUrl: uploadedIconUrl,
          },
        });

        onClose();
      } catch (err) {
        console.error("Lỗi cập nhật dịch vụ:", err);
        const parsed = extractServiceApiError(
          err,
          "Cập nhật dịch vụ thất bại. Vui lòng thử lại.",
        );
        setFieldErrors(parsed.fieldErrors);
        setError(parsed.formError);
        if (parsed.shouldRefresh) {
          await queryClient.invalidateQueries({ queryKey: ["services"] });
        }
      }
    };

    const requirePricePair =
      (!service.isActive && isActive) ||
      basePriceMin.trim() !== toEditablePriceString(service.basePriceMin) ||
      basePriceMax.trim() !== toEditablePriceString(service.basePriceMax);

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4 sm:p-6">
        <button
          type="button"
          aria-label="Đóng modal"
          onClick={onClose}
          disabled={isSubmitting}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
        />

        <div className="relative z-10 my-auto max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-7">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-lg font-bold text-slate-900">
              Chỉnh sửa dịch vụ
            </h2>

            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-full p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
            >
              <X size={20} />
            </button>
          </div>

          <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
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
                  disabled={isSubmitting}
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
                  disabled={isSubmitting}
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
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.name)}
                className={`w-full rounded-xl border px-4 py-2.5 text-sm outline-none disabled:opacity-50 ${
                  fieldErrors.name
                    ? "border-rose-400 focus:border-rose-500"
                    : "border-slate-200 focus:border-orange-500"
                }`}
              />

              {fieldErrors.name && (
                <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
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
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.categoryId)}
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
                <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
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
                disabled={isSubmitting}
                className="w-full resize-none rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-orange-500 disabled:opacity-50"
              />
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
              disabled={isSubmitting}
            />

            {/* TRẠNG THÁI */}
            <div>
              <label className="mb-2 block text-xs font-bold text-slate-700">
                Trạng thái
              </label>

              <div className="flex gap-6">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="edit-service-status"
                    checked={isActive}
                    onChange={() => {
                      setIsActive(true);
                      clearFieldError("isActive");
                    }}
                    disabled={isSubmitting}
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
                    disabled={isSubmitting}
                    className="accent-[#FF5E14]"
                  />
                  <span className="text-sm">Disabled</span>
                </label>
              </div>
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
                onClick={onClose}
                disabled={isSubmitting}
                className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Hủy
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-xl bg-[#FF5E14] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#E9510D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Lưu thay đổi
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }
