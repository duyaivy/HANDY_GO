import type { ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  RefreshCw,
} from "lucide-react";

import {
  DISPUTE_ACTION_LABELS,
  DISPUTE_RESOLUTION_STATE_COLORS,
  DISPUTE_RESOLUTION_STATE_LABELS,
  formatDisputeDateTime,
  formatVndAmount,
  getAllowedDisputeActions,
  getDisputeCategoryColor,
  getDisputeCategoryLabel,
  getOrderStatusColor,
  getOrderStatusLabel,
  isAllowedDisputeAction,
  isCompletedOrderDispute,
  REFUND_AMOUNT_VND_PATTERN,
} from "../dispute-utils";
import type {
  DisputeAction,
  DisputeResolutionState,
  DisputeResolutionSummary,
  OrderStatus,
} from "../types";

const LEGACY_DISPUTE_OPTIONS: {
  value: DisputeAction;
  title: string;
  description: string;
}[] = [
    {
      value: "resume_previous_state",
      title: "Khôi phục trạng thái trước tranh chấp",
      description:
        "Đưa đơn hàng trở về trạng thái trước khi phát sinh tranh chấp.",
    },
    {
      value: "cancel",
      title: "Hủy đơn hàng",
      description: "Kết thúc đơn hàng bằng quyết định hủy.",
    },
    {
      value: "complete",
      title: "Hoàn thành đơn hàng",
      description: "Đánh dấu đơn hàng đã hoàn thành sau khi xem xét.",
    },
  ];

const COMPLETED_DISPUTE_OPTIONS: {
  value: DisputeAction;
  title: string;
  description: string;
}[] = [
    {
      value: "dismiss",
      title: "Bác bỏ khiếu nại",
      description:
        "Giữ nguyên trạng thái hoàn thành của đơn hàng và không hoàn tiền.",
    },
    {
      value: "rework",
      title: "Yêu cầu thợ làm lại",
      description:
        "Đưa đơn hàng trở lại trạng thái Đang thực hiện để thợ khắc phục hoặc bảo hành.",
    },
    {
      value: "refund",
      title: "Hoàn tiền cho khách hàng",
      description:
        "Ghi nhận quyết định hoàn tiền (toàn phần hoặc một phần) và chờ hệ thống Thanh toán xác nhận.",
    },
  ];

interface Props {
  disputeReason?: string | null;
  disputeCategory?: string | null;
  disputedAt?: string | null;
  completedAt?: string | null;
  previousStatus?: OrderStatus | string | null;
  isWarrantyCycle?: boolean;
  isInspectionDispute?: boolean;
  agreedPrice?: string | number;
  resolutionNote?: string | null;
  resolution?: DisputeResolutionSummary | null;
  isResolutionRefreshing?: boolean;
  onRefreshResolution?: () => void;
  isDisputed: boolean;
  canResolve: boolean;
  action: DisputeAction;
  refundAmountVnd: string;
  refundAmountError?: string | null;
  onRefundAmountChange: (value: string) => void;
  onActionChange: (value: DisputeAction) => void;
  onResetConfirmation: () => void;
  actionForm: ReactNode;
}

export default function DisputeActionTab({
  disputeReason,
  disputeCategory,
  disputedAt,
  completedAt,
  previousStatus,
  isWarrantyCycle = false,
  isInspectionDispute = false,
  resolutionNote,
  resolution,
  isResolutionRefreshing = false,
  onRefreshResolution,
  isDisputed,
  canResolve,
  action,
  refundAmountVnd,
  refundAmountError,
  onRefundAmountChange,
  onActionChange,
  onResetConfirmation,
  actionForm,
}: Props) {
  const isCompletedDispute = isCompletedOrderDispute(previousStatus);
  const allowedActions = new Set(
    getAllowedDisputeActions({ previousStatus, isWarrantyCycle, isInspectionDispute }),
  );
  const options = isCompletedDispute
    ? COMPLETED_DISPUTE_OPTIONS
    : isInspectionDispute
      ? LEGACY_DISPUTE_OPTIONS.filter((option) => allowedActions.has(option.value)).map((option) =>
          option.value === "cancel" && previousStatus === "cancelled"
            ? { ...option, title: "Kết luận khiếu nại sau hủy", description: "Giữ đơn đã hủy; xác định phí khảo sát theo bằng chứng." }
            : option)
      : LEGACY_DISPUTE_OPTIONS;

  const resolutionId = resolution?.resolutionId;
  const resolutionState = resolution?.state as
    | DisputeResolutionState
    | undefined;
  const resolutionStateLabel = resolutionState
    ? (DISPUTE_RESOLUTION_STATE_LABELS[resolutionState] ?? resolutionState)
    : null;
  const resolutionStateColor = resolutionState
    ? (DISPUTE_RESOLUTION_STATE_COLORS[resolutionState] ??
      "bg-slate-100 text-slate-700")
    : "bg-slate-100 text-slate-700";

  const trimmedRefundInput = refundAmountVnd.trim();
  const hasPositiveRefund = REFUND_AMOUNT_VND_PATTERN.test(trimmedRefundInput);


  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      {disputeReason ? (
        <div className="min-w-0 rounded-xl border border-rose-100 bg-rose-50/60 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-rose-900">
              <AlertTriangle size={16} className="shrink-0" />
              Nội dung khiếu nại
            </div>

            {disputeCategory && (
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${getDisputeCategoryColor(
                  disputeCategory,
                )}`}
              >
                {getDisputeCategoryLabel(disputeCategory)}
              </span>
            )}
          </div>

          <p className="mt-2 break-words text-[13px] leading-6 text-rose-900/90">
            {disputeReason}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-rose-100 pt-3 text-xs leading-5 text-rose-700/80">
            {previousStatus && (
              <span>
                Trạng thái trước tranh chấp:{" "}
                <span className="font-medium">
                  {getOrderStatusLabel(previousStatus)}
                </span>
              </span>
            )}
            {disputedAt && (
              <span>Mở lúc: {formatDisputeDateTime(disputedAt)}</span>
            )}
            {completedAt && (
              <span>Hoàn thành lúc: {formatDisputeDateTime(completedAt)}</span>
            )}
          </div>
        </div>
      ) : (
        <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-[13px] text-slate-500">
          Đơn hàng không có nội dung khiếu nại chi tiết.
        </p>
      )}

      {resolution && (
        <div className="min-w-0 rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
              <Clock3 size={16} className="shrink-0 text-amber-600" />
              <span>Quyết định xử lý hiện tại</span>
            </div>

            {resolutionStateLabel && (
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${resolutionStateColor}`}
              >
                {resolutionStateLabel}
              </span>
            )}
          </div>

          <dl className="mt-3 grid grid-cols-1 gap-2.5 text-[12.5px] sm:grid-cols-2">
            {resolution.action && (
              <div>
                <dt className="text-[11.5px] text-slate-500">Phương án</dt>
                <dd className="font-medium text-slate-900">
                  {DISPUTE_ACTION_LABELS[
                    resolution.action as DisputeAction
                  ] ?? resolution.action}
                </dd>
              </div>
            )}

            {resolution.refundAmountVnd !== null &&
              resolution.refundAmountVnd !== undefined && (
                <div>
                  <dt className="text-[11.5px] text-slate-500">
                    Số tiền hoàn
                  </dt>
                  <dd className="font-semibold tabular-nums text-slate-900">
                    {formatVndAmount(resolution.refundAmountVnd)}
                  </dd>
                </div>
              )}

            {resolution.decidedAt && (
              <div>
                <dt className="text-[11.5px] text-slate-500">
                  Thời điểm quyết định
                </dt>
                <dd className="tabular-nums text-slate-800">
                  {formatDisputeDateTime(resolution.decidedAt)}
                </dd>
              </div>
            )}

            {resolution.resolvedAt && (
              <div>
                <dt className="text-[11.5px] text-slate-500">
                  Hoàn tất lúc
                </dt>
                <dd className="tabular-nums text-slate-800">
                  {formatDisputeDateTime(resolution.resolvedAt)}
                </dd>
              </div>
            )}

            {resolution.failureCode && (
              <div className="sm:col-span-2">
                <dt className="text-[11.5px] text-slate-500">Mã lỗi hoàn tiền</dt>
                <dd className="break-all font-mono text-[12px] text-rose-700">
                  {resolution.failureCode}
                </dd>
              </div>
            )}

            {resolution.refundId && (
              <div className="sm:col-span-2">
                <dt className="text-[11.5px] text-slate-500">Mã giao dịch hoàn tiền</dt>
                <dd className="break-all font-mono text-[12px] text-slate-700">
                  {resolution.refundId}
                </dd>
              </div>
            )}

            {resolutionId && (
              <div className="sm:col-span-2">
                <dt className="text-[11.5px] text-slate-500">Mã quyết định</dt>
                <dd className="break-all font-mono text-[12px] text-slate-700">
                  {resolutionId}
                </dd>
              </div>
            )}
          </dl>

          {resolutionState === "refund_pending" && (
            <p className="mt-2.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] leading-5 text-blue-800">
              Quyết định hoàn tiền đang chờ dịch vụ Thanh toán xác nhận. Hệ thống tạm khóa gửi quyết định mới trong lúc chờ kết quả.
            </p>
          )}

          {resolutionState === "needs_review" && (
            <p className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] leading-5 text-rose-700">
              Giao dịch hoàn tiền trước đó cần kiểm tra lại. Bạn có thể chọn
              phương án xử lý mới bên dưới để thay thế quyết định này.
            </p>
          )}

          {resolutionState === "completed" && (
            <p className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] leading-5 text-emerald-800">
              Quyết định xử lý khiếu nại đã hoàn tất.
            </p>
          )}

          {resolutionState === ("superseded" as string) && (
            <p className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-5 text-amber-800">
              Quyết định này đã bị thay thế bởi quyết định mới hơn. Vui lòng kiểm tra trạng thái hiện hành.
            </p>
          )}

          {resolution.resolutionNote && (
            <p className="mt-2.5 border-t border-amber-200/60 pt-2.5 text-[12.5px] leading-5 text-slate-700">
              {resolution.resolutionNote}
            </p>
          )}

          {resolutionId && onRefreshResolution && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={onRefreshResolution}
                disabled={isResolutionRefreshing}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-[12px] font-medium text-slate-700 transition-colors hover:border-orange-200 hover:text-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  size={13}
                  className={isResolutionRefreshing ? "animate-spin" : ""}
                />
                {isResolutionRefreshing
                  ? "Đang kiểm tra..."
                  : "Kiểm tra tiến trình"}
              </button>
            </div>
          )}
        </div>
      )}

      {isDisputed && canResolve && (
        <fieldset className="min-w-0">
          <legend className="mb-1 text-[14px] font-semibold text-slate-900">
            Giải quyết khiếu nại
          </legend>
          <p className="mb-3 text-[12px] text-slate-500">
            {isCompletedDispute
              ? "Đơn hàng phát sinh khiếu nại sau khi hoàn thành: chọn Bác bỏ, Yêu cầu làm lại hoặc Hoàn tiền."
              : "Đơn hàng phát sinh tranh chấp trước khi hoàn thành: chọn phương án xử lý phù hợp."}
          </p>

          <div className="space-y-2 sm:space-y-2.5">
            {options.map((option) => {
              const selected = action === option.value;
              const isCancelBlocked =
                option.value === "cancel" && isWarrantyCycle;
              const isOptionDisabled =
                !allowedActions.has(option.value) ||
                !isAllowedDisputeAction(option.value, {
                  previousStatus,
                  isWarrantyCycle,
                  isInspectionDispute,
                });

              return (
                <label
                  key={option.value}
                  className={`flex min-w-0 items-start gap-3 rounded-xl border p-3.5 transition-[border-color,background-color,box-shadow] duration-150 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-orange-100 sm:p-4 ${isOptionDisabled
                    ? "cursor-not-allowed border-slate-200 bg-slate-50/70 opacity-65"
                    : selected
                      ? "cursor-pointer border-[#FF5E14] bg-orange-50/40"
                      : "cursor-pointer border-slate-200 bg-white hover:border-orange-200"
                    }`}
                >
                  <input
                    type="radio"
                    name="dispute-action"
                    value={option.value}
                    checked={selected}
                    disabled={isOptionDisabled}
                    onChange={() => {
                      if (isOptionDisabled) return;
                      onActionChange(option.value);
                      onResetConfirmation();
                    }}
                    className="mt-1 shrink-0 accent-[#FF5E14]"
                  />

                  <div className="min-w-0 flex-1">
                    <p className="break-words text-[13px] font-medium text-slate-900">
                      {option.title}
                    </p>

                    <p className="mt-0.5 break-words text-xs leading-5 text-slate-500">
                      {isCancelBlocked
                        ? "Không thể hủy đơn bảo hành đã từng hoàn thành và đối soát trước đó."
                        : option.description}
                    </p>

                    {option.value === "resume_previous_state" && selected && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <span className="text-[12px] text-slate-500">
                          Trạng thái khôi phục:
                        </span>

                        {previousStatus ? (
                          <span
                            className={`inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-[12px] font-medium ${getOrderStatusColor(
                              previousStatus,
                            )}`}
                          >
                            {getOrderStatusLabel(previousStatus)}
                          </span>
                        ) : (
                          <span className="text-[12px] text-amber-600">
                            Không xác định được trạng thái trước tranh chấp.
                          </span>
                        )}
                      </div>
                    )}

                    {option.value === "refund" && selected && (
                      <div
                        className="mt-3 space-y-2 rounded-xl border border-orange-100 bg-white p-3"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="dispute-refund-amount"
                            className="text-[12.5px] font-medium text-slate-900"
                          >
                            Số tiền hoàn (VND){" "}
                            <span className="text-rose-500">*</span>
                          </label>


                        </div>

                        <input
                          id="dispute-refund-amount"
                          type="text"
                          inputMode="numeric"
                          value={refundAmountVnd}
                          onChange={(event) => {
                            onRefundAmountChange(event.target.value);
                          }}
                          placeholder="Nhập số tiền VND nguyên (ví dụ: 150000)"
                          className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[14px] tabular-nums text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#FF5E14] focus:ring-2 focus:ring-orange-100"
                        />

                        {hasPositiveRefund && (
                          <p className="text-[11.5px] text-slate-500">
                            Số tiền dự kiến hoàn:{" "}
                            <span className="font-semibold text-slate-900">
                              {formatVndAmount(trimmedRefundInput)}
                            </span>

                          </p>
                        )}
                        <p className="text-[11.5px] leading-5 text-slate-500">
                          Hệ thống sẽ kiểm tra số tiền còn đủ điều kiện hoàn
                          khi gửi quyết định.
                        </p>

                        {refundAmountError && (
                          <p role="alert" className="text-xs text-rose-600">
                            {refundAmountError}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </label>
              );
            })}
          </div>

          {actionForm}
        </fieldset>
      )}

      {resolutionNote && (
        <div className="min-w-0 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3.5 sm:p-4">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-900">
            <CheckCircle2 size={16} className="shrink-0" />
            Ghi chú xử lý của Admin
          </p>

          <p className="mt-2 break-words text-[13px] leading-6 text-emerald-800">
            {resolutionNote}
          </p>
        </div>
      )}
    </div>
  );
}
