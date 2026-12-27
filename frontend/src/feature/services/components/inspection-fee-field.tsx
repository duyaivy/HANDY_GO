"use client";

import { formatInspectionFee, parseInspectionFeeInput } from "../utils/service-price";

interface Props {
  idPrefix: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
  configured?: boolean;
}

export default function InspectionFeeField({ idPrefix, value, onChange, error, disabled, configured }: Props) {
  const id = `${idPrefix}-inspection-fee`;
  const parsed = parseInspectionFeeInput(value);
  return (
    <div className="space-y-1.5 rounded-xl border border-slate-200 p-3">
      <label htmlFor={id} className="block text-xs font-bold text-slate-700">
        Phí khảo sát (VND)
      </label>
      <input
        id={id}
        name="inspectionFee"
        type="text"
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        placeholder="Ví dụ: 50000 hoặc 0"
        aria-invalid={Boolean(error)}
        aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 disabled:opacity-50 aria-invalid:border-rose-400"
      />
      <p id={`${id}-help`} className="text-xs leading-5 text-slate-600">
        {configured ? "Không thể bỏ phí đã cấu hình bằng cách để trống. " : "Để trống nếu chưa áp dụng khảo sát. "}
        Nhập 0 để khảo sát miễn phí. Phí nằm trong giá đã thỏa thuận, không cộng thêm; thay đổi không ảnh hưởng đơn đã chốt.
      </p>
      {!parsed.isEmpty && "value" in parsed && <p className="text-xs font-semibold text-slate-600">Hiển thị: {formatInspectionFee(parsed.value)}</p>}
      {error && <p id={`${id}-error`} role="alert" className="text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
}
