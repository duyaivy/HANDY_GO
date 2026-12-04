import type { PriceErrors } from "../utils/service-price";

interface Props {
  min: string;
  max: string;
  onMinChange: (value: string) => void;
  onMaxChange: (value: string) => void;
  errors: PriceErrors;
  disabled: boolean;
  required: boolean;
}

export default function ServicePriceFields({ min, max, onMinChange, onMaxChange, errors, disabled, required }: Props) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
      <legend className="px-1 text-xs font-bold text-slate-700">Cấu hình giá (VNĐ)</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs font-semibold text-slate-700">
          <span>Giá báo tối thiểu {required && "*"}</span>
          <input type="text" inputMode="numeric" value={min} onChange={e => onMinChange(e.target.value)} disabled={disabled} aria-invalid={!!errors.basePriceMin} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-orange-500" placeholder="150000" />
          {errors.basePriceMin && <span role="alert" className="block text-rose-600">{errors.basePriceMin}</span>}
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-700">
          <span>Giá tham khảo tối đa {required && "*"}</span>
          <input type="text" inputMode="numeric" value={max} onChange={e => onMaxChange(e.target.value)} disabled={disabled} aria-invalid={!!errors.basePriceMax} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-orange-500" placeholder="450000" />
          {errors.basePriceMax && <span role="alert" className="block text-rose-600">{errors.basePriceMax}</span>}
        </label>
      </div>
      <p className="text-xs text-slate-500">Giá tối thiểu là mức bắt buộc khi báo giá. Giá tối đa chỉ dùng để tham khảo, không phải giá trần.</p>
    </fieldset>
  );
}
