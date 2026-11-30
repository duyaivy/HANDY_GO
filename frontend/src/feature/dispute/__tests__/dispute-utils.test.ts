import { describe, expect, it } from "vitest";
import {
  createIdempotencyKey,
  getDisputeCategoryLabel,
  getOrderStatusLabel,
  getVisiblePages,
  isCompletedOrderDispute,
  isReconciliationReplayable,
} from "../dispute-utils";

describe("dispute-utils", () => {
  it("identifies completed-order disputes", () => {
    expect(isCompletedOrderDispute("completed")).toBe(true);
    expect(isCompletedOrderDispute("in_progress")).toBe(false);
    expect(isCompletedOrderDispute("awaiting_customer_confirmation")).toBe(
      false,
    );
    expect(isCompletedOrderDispute(null)).toBe(false);
  });

  it("maps dispute category and order status labels in Vietnamese", () => {
    expect(getDisputeCategoryLabel("service_quality")).toBe(
      "Chất lượng dịch vụ",
    );
    expect(getDisputeCategoryLabel("property_damage")).toBe("Hư hỏng tài sản");
    expect(getDisputeCategoryLabel(null)).toBe("Chưa phân loại");
    expect(getOrderStatusLabel("awaiting_customer_confirmation")).toBe(
      "Chờ khách xác nhận",
    );
  });

  it("computes pagination pages with ellipses", () => {
    expect(getVisiblePages(1, 1)).toEqual([1]);
    expect(getVisiblePages(6, 11)).toEqual([
      1,
      "ellipsis-left",
      4,
      5,
      6,
      7,
      8,
      "ellipsis-right",
      11,
    ]);
  });

  it("checks reconciliation replay eligibility matching backend rule", () => {
    expect(
      isReconciliationReplayable({
        eventId: "evt-1",
        status: "pending_reconciliation",
        classification: "recoverable",
      }),
    ).toBe(true);
    expect(
      isReconciliationReplayable({
        eventId: "evt-2",
        status: "quarantined",
        classification: "unrecoverable",
      }),
    ).toBe(false);
    expect(
      isReconciliationReplayable({
        eventId: "evt-3",
        status: "pending_reconciliation",
        classification: "unrecoverable",
      }),
    ).toBe(false);
  });

  it("generates unique idempotency keys", () => {
    const first = createIdempotencyKey();
    const second = createIdempotencyKey();
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
  });
});
