import { formatDisputeDateTime, formatVndAmount } from "../dispute-utils";
import type { InspectionOrderFields } from "../types";

const recommendationLabels: Record<string, string> = {
  retain_price: "Giữ giá đã thỏa thuận",
  additional_cost: "Đề xuất tăng giá",
};

function inspectionAmount(value: string | null | undefined): string {
  return typeof value === "string" && /^\d+$/.test(value) ? formatVndAmount(value) : "Chưa có dữ liệu hợp lệ";
}

const decisionLabels: Record<string, string> = {
  accept_original: "Giữ giá",
  accept_extra_cost: "Duyệt phụ phí",
  reject_repair: "Từ chối sửa",
};

export default function InspectionSummary({ data }: { data?: InspectionOrderFields | null }) {
  if (!data?.inspectionPolicyVersion) return null;
  const report = data.inspection;
  const status = data.inspectionFinancialStatus ?? report?.financialStatus;
  const breakdown = data.inspectionFinancialBreakdown ?? report?.breakdown;

  return (
    <section className="my-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
      <h3 className="text-sm font-semibold text-slate-900">Khảo sát trước sửa chữa</h3>
      <p>Phí khảo sát đã chốt: <strong>{inspectionAmount(data.inspectionFeeSnapshot)}</strong> (đã bao gồm trong giá).</p>
      {report ? (
        <>
          <p>Biên bản: {formatDisputeDateTime(report.submittedAt)}</p>
          <p className="whitespace-pre-wrap break-words">Tình trạng thực tế: {report.actualCondition}</p>
          <p>Đề xuất: {recommendationLabels[report.recommendation] ?? report.recommendation}</p>
          {report.decision ? <p>Quyết định: {decisionLabels[report.decision] ?? report.decision}</p> :
            <p>{report.decisionResumedAt ? "Đã mở lại quyết định qua khiếu nại" : `Hạn phản hồi: ${formatDisputeDateTime(report.decisionDeadlineAt)}`}</p>}
          <p>Ảnh khảo sát: {report.photos?.length ?? 0}</p>
        </>
      ) : <p>Chưa có biên bản khảo sát.</p>}
      {data.inspectionDisposition && <p>Kết luận: {data.inspectionDisposition === "valid_inspection_fee" ? "Khảo sát hợp lệ, giữ phí đã chốt" : "Không thu phí khảo sát"}</p>}
      {data.inspectionAppealDeadlineAt && <p>Hạn khiếu nại: {formatDisputeDateTime(data.inspectionAppealDeadlineAt)}</p>}
      {(status || data.inspectionResolutionId) && (
        <div className="space-y-1 border-t border-slate-200 pt-2">
          <p role="status" className="font-semibold">{status === "completed" ? "Đã xác minh hoàn tiền và giải ngân" : status === "needs_review" ? "Cần đối soát tài chính" : "Đang chờ xác nhận tài chính; chưa phải kết quả giải ngân"}</p>
          {breakdown && status === "completed" && (
            <dl className="grid grid-cols-2 gap-2">
              {([
                ["paidAmount", "Tiền đã thanh toán"],
                ["priorRefundAmount", "Tiền đã hoàn trước đó"],
                ["refundAmount", "Tiền hoàn khảo sát đã xác minh"],
                ["workerEarning", "Tiền thợ đã xác minh"],
                ["platformFee", "Phí nền tảng"],
              ] as const).map(([key, label]) => (
                breakdown[key] != null && <div key={key}><dt>{label}</dt><dd className="font-semibold">{inspectionAmount(breakdown[key])}</dd></div>
              ))}
            </dl>
          )}
        </div>
      )}
    </section>
  );
}
