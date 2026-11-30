import type { ReactNode } from "react";
import { MapPin } from "lucide-react";

import {
  DISPUTE_PAYMENT_LABELS,
  formatCurrency,
  formatDisputeDateTime,
  getDisputeCategoryLabel,
  getOrderStatusColor,
  getOrderStatusLabel,
} from "../dispute-utils";
import type {
  AdminDisputeItem,
  DisputeOrderDetail,
  OrderPaymentState,
} from "../types";

interface Props {
  dispute: AdminDisputeItem;
  detail: DisputeOrderDetail | null;
  onViewUser: (id: string, role: "customer" | "worker") => void;
}

export default function DisputeOverviewTab({
  dispute,
  detail,
  onViewUser,
}: Props) {
  const paymentState = detail?.paymentState;
  const previousStatus =
    detail?.disputePreviousStatus ?? dispute.disputePreviousStatus;
  const agreedPrice = Number(detail?.agreedPrice ?? dispute.agreedPrice);

  const field = (label: string, value: ReactNode, full = false) => (
    <div
      className={`min-w-0 border-t border-slate-100 pt-3.5 sm:pt-4 ${
        full ? "sm:col-span-2" : ""
      }`}
    >
      <dt className="text-[12px] text-slate-500">{label}</dt>
      <dd className="mt-1 min-w-0 break-words text-[12.5px] font-medium leading-5 text-slate-900 sm:text-[13px]">
        {value}
      </dd>
    </div>
  );

  const mono = (value?: string | null) => (
    <span className="break-all font-mono text-[12px] font-normal text-slate-600 sm:text-[12.5px]">
      {value || "Chưa cập nhật"}
    </span>
  );

  const renderUser = (
    id: string,
    name: string | undefined,
    phone: string | undefined,
    role: "customer" | "worker",
  ) => {
    if (!id) return "Chưa cập nhật";

    const displayName = name?.trim() || phone?.trim() || id;

    return (
      <div className="min-w-0 space-y-0.5">
        <button
          type="button"
          onClick={() => onViewUser(id, role)}
          className="max-w-full break-words text-left font-medium text-[#FF5E14] hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]"
          title={id}
        >
          {displayName}
        </button>
        {phone && name && (
          <p className="text-[11.5px] font-normal text-slate-500">{phone}</p>
        )}
      </div>
    );
  };

  return (
    <div className="min-w-0">
      <div>
        <p className="text-[12px] text-slate-500">Giá trị đơn hàng</p>

        <p className="mt-1 break-words text-[clamp(1.5rem,6vw,1.875rem)] font-semibold leading-tight tracking-tight tabular-nums text-slate-900">
          {formatCurrency(Number.isFinite(agreedPrice) ? agreedPrice : 0)}
        </p>
      </div>

      <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 sm:mt-7 sm:grid-cols-2 sm:gap-x-8 sm:gap-y-5">
        {field(
          "Khách hàng",
          renderUser(
            detail?.customerUserId ?? dispute.customerUserId,
            dispute.customer?.fullName,
            dispute.customer?.phone,
            "customer",
          ),
        )}

        {field(
          "Thợ thực hiện",
          renderUser(
            detail?.workerUserId ?? dispute.workerUserId,
            dispute.worker?.fullName,
            dispute.worker?.phone,
            "worker",
          ),
        )}

        {field(
          "Thanh toán",
          paymentState
            ? (DISPUTE_PAYMENT_LABELS[paymentState as OrderPaymentState] ??
                paymentState)
            : "Đang tải...",
        )}

        {field(
          "Trạng thái trước tranh chấp",
          previousStatus ? (
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${getOrderStatusColor(
                previousStatus,
              )}`}
            >
              {getOrderStatusLabel(previousStatus)}
            </span>
          ) : (
            "Chưa xác định"
          ),
        )}

        {field(
          "Phân loại khiếu nại",
          getDisputeCategoryLabel(
            detail?.disputeCategory ?? dispute.disputeCategory,
          ),
        )}

        {field(
          "Thời điểm khiếu nại",
          formatDisputeDateTime(detail?.disputedAt ?? dispute.disputedAt),
        )}

        {field(
          "Thời điểm hoàn thành",
          formatDisputeDateTime(detail?.completedAt ?? dispute.completedAt),
        )}

        {field(
          "Ngày tạo đơn",
          formatDisputeDateTime(detail?.createdAt ?? dispute.createdAt),
        )}

        {field(
          "Địa chỉ thực hiện",
          <span className="flex min-w-0 items-start gap-2">
            <MapPin size={15} className="mt-0.5 shrink-0 text-slate-400" />
            <span className="min-w-0 break-words">
              {detail?.addressText || "Đang tải hoặc chưa cập nhật"}
            </span>
          </span>,
          true,
        )}

        {field(
          "Nội dung công việc",
          detail?.agreedScope || "Đang tải hoặc chưa cập nhật",
          true,
        )}

        {field("Mã định danh đơn hàng", mono(dispute.orderId), true)}
      </dl>
    </div>
  );
}
