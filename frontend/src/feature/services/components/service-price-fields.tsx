import { useId } from "react";
import type { ServicePriceErrors, ServicePriceInput } from "../schema/service.schema";

const fields = [
  { name: "basePriceMin", label: "Giá báo tối thiểu (VNĐ)" },
  { name: "basePriceMax", label: "Giá tham khảo tối đa (VNĐ)" },
] as const;

export function ServicePriceFields({
  prices,
  errors,
  disabled,
  onChange,
}: {
  prices: ServicePriceInput;
  errors: ServicePriceErrors;
  disabled: boolean;
  onChange: (name: keyof ServicePriceInput, value: string) => void;
}) {
  const id = useId();

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map(({ name, label }) => {
        const inputId = `${id}-${name}`;
        const error = errors[name];
        return (
          <div key={name}>
            <label htmlFor={inputId} className="mb-1.5 block text-xs font-bold text-slate-700">
              {label}
            </label>
            <input
              id={inputId}
              type="text"
              inputMode="numeric"
              value={prices[name]}
              disabled={disabled}
              onChange={(event) => onChange(name, event.target.value)}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${inputId}-error` : undefined}
              className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-orange-500 disabled:opacity-50"
            />
            {error && (
              <p id={`${inputId}-error`} role="alert" className="mt-1 text-xs text-rose-600">
                {error}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
