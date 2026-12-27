import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import InspectionSummary from "../components/inspection-summary";
import type { InspectionOrderFields } from "../types";

const data: InspectionOrderFields = {
  inspectionPolicyVersion: "inspection-v1", inspectionFeeSnapshot: "50000",
  inspectionResolutionId: "res-1", inspectionFinancialStatus: "pending",
  inspectionFinancialBreakdown: { paidAmount: "300000", priorRefundAmount: "0", refundAmount: "250000", inspectionGross: "50000", platformFee: "0", workerEarning: "50000" },
};

describe("HG-111 financial presentation", () => {
  it("does not present pending values as verified transfers, renders final exact breakdown after completion", () => {
    const { rerender } = render(<InspectionSummary data={data} />);
    expect(screen.getByText(/Đang chờ xác nhận tài chính/)).toBeInTheDocument();
    expect(screen.queryByText("Tiền hoàn khảo sát đã xác minh")).not.toBeInTheDocument();
    rerender(<InspectionSummary data={{ ...data, inspectionFinancialStatus: "completed" }} />);
    expect(screen.getByText("Đã xác minh hoàn tiền và giải ngân")).toBeInTheDocument();
    expect(screen.getByText(/250\.000\s₫/)).toBeInTheDocument();
  });
  it("does not infer a fee on legacy records or malformed snapshots", () => {
    const { rerender } = render(<InspectionSummary data={{ inspectionFeeSnapshot: null }} />);
    expect(screen.queryByText("Khảo sát trước sửa chữa")).not.toBeInTheDocument();
    rerender(<InspectionSummary data={{ ...data, inspectionFeeSnapshot: "invalid" }} />);
    expect(screen.getByText("Chưa có dữ liệu hợp lệ")).toBeInTheDocument();
  });
});
