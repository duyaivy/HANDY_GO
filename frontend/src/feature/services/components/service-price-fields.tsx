"use client";

import React from "react";
import {
  formatServicePriceVnd,
  parseServicePriceInput,
} from "../utils/service-price";

interface ServicePriceFieldsProps {
  idPrefix: string;
  basePriceMin: string;
  basePriceMax: string;
  onBasePriceMinChange: (value: string) => void;
  onBasePriceMaxChange: (value: string) => void;
  minError?: string;
  maxError?: string;
  required?: boolean;
  disabled?: boolean;
}

export default function ServicePriceFields({
  idPrefix,
  basePriceMin,
  basePriceMax,
  onBasePriceMinChange,
  onBasePriceMaxChange,
  minError,
  maxError,
  required = false,
  disabled = false,
}: ServicePriceFieldsProps) {
  const fields = [
    {
      key: "basePriceMin" as const,
      id: `${idPrefix}-base-price-min`,
      errorId: `${idPrefix}-base-price-min-error`,
      label: "Giá báo tối thiểu",
      placeholder: "Ví dụ: 150000",
      helperText: "Mức thấp nhất cho báo giá và giá thỏa thuận (VND).",
      value: basePriceMin,
      onChange: onBasePriceMinChange,
      error: minError,
    },
    {
      key: "basePriceMax" as const,
      id: `${idPrefix}-base-price-max`,
      errorId: `${idPrefix}-base-price-max-error`,
      label: "Giá tham khảo tối đa",
      placeholder: "Ví dụ: 450000",
      helperText: "Cận trên dùng để ước tính giá (VND).",
      value: basePriceMax,
      onChange: onBasePriceMaxChange,
      error: maxError,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {fields.map((field) => {
        const parsed = parseServicePriceInput(field.value);
        const formattedPreview =
          !parsed.isEmpty && !("error" in parsed)
            ? formatServicePriceVnd(parsed.value)
            : null;

        return (
          <div key={field.key}>
            <label
              htmlFor={field.id}
              className="mb-1.5 block text-xs font-bold text-slate-700"
            >
              {field.label} (VND){" "}
              {required && <span className="text-rose-500">*</span>}
            </label>

            <input
              id={field.id}
              name={field.key}
              type="text"
              inputMode="numeric"
              value={field.value}
              onChange={(event) => field.onChange(event.target.value)}
              disabled={disabled}
              placeholder={field.placeholder}
              aria-invalid={Boolean(field.error)}
              aria-describedby={field.error ? field.errorId : undefined}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition disabled:opacity-50 ${
                field.error
                  ? "border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                  : "border-slate-200 focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
              }`}
            />

            {field.error ? (
              <p
                id={field.errorId}
                role="alert"
                className="mt-1 text-xs font-medium text-rose-600"
              >
                {field.error}
              </p>
            ) : formattedPreview ? (
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                Hiển thị: {formattedPreview}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-slate-400">
                {field.helperText}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
