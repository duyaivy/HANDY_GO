import { describe, expect, it } from "vitest";
import {
  compareDecimalAmounts,
  createIdempotencyKey,
  formatVndAmount,
  getAllowedDisputeActions,
  getDefaultDisputeAction,
  getDisputeCategoryLabel,
  getOrderStatusLabel,
  getVisiblePages,
  isAllowedDisputeAction,
  isCompletedOrderDispute,
  isPositiveDecimalAmount,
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

  it("compares and formats 19-digit VND amounts without Number precision loss", () => {
    // 2^53 = 9007199254740992; JS Number collapses 9007199254740992 and 9007199254740993.
    expect(
      compareDecimalAmounts("9007199254740993", "9007199254740992"),
    ).toBe(1);
    expect(
      compareDecimalAmounts("9007199254740993", "9007199254740993.00"),
    ).toBe(0);
    expect(
      compareDecimalAmounts("9007199254740993", "9007199254740994"),
    ).toBe(-1);
    expect(isPositiveDecimalAmount("9007199254740993")).toBe(true);
    expect(isPositiveDecimalAmount("0.00")).toBe(false);

    expect(formatVndAmount("9007199254740993")).toBe(
      "9.007.199.254.740.993\u00a0₫",
    );
    expect(formatVndAmount("1234567890123456789")).toBe(
      "1.234.567.890.123.456.789\u00a0₫",
    );
    expect(formatVndAmount("350000.00")).toBe("350.000\u00a0₫");
  });

  it("computes allowed actions by previousStatus and warranty cycle", () => {
    expect(getDefaultDisputeAction("completed")).toBe("dismiss");
    expect(getDefaultDisputeAction("in_progress")).toBe(
      "resume_previous_state",
    );
    expect(
      getAllowedDisputeActions({
        previousStatus: "completed",
        isWarrantyCycle: true,
      }),
    ).toEqual(["dismiss", "rework", "refund"]);
    expect(
      getAllowedDisputeActions({
        previousStatus: "in_progress",
        isWarrantyCycle: false,
      }),
    ).toEqual(["resume_previous_state", "cancel", "complete"]);
    expect(
      getAllowedDisputeActions({
        previousStatus: "in_progress",
        isWarrantyCycle: true,
      }),
    ).toEqual(["resume_previous_state", "complete"]);
    expect(
      isAllowedDisputeAction("cancel", {
        previousStatus: "in_progress",
        isWarrantyCycle: true,
      }),
    ).toBe(false);
    expect(
      isAllowedDisputeAction("dismiss", {
        previousStatus: "in_progress",
        isWarrantyCycle: false,
      }),
    ).toBe(false);
    expect(
      isAllowedDisputeAction("resume_previous_state", {
        previousStatus: null,
        isWarrantyCycle: false,
      }),
    ).toBe(false);
  });
});

describe("HG-111 dispute actions", () => {
  it("restricts a pre-repair inspection dispute and a cancelled inspection appeal", () => {
    expect(getAllowedDisputeActions({ previousStatus: "confirmed", isInspectionDispute: true })).toEqual(["resume_previous_state", "cancel"]);
    expect(getAllowedDisputeActions({ previousStatus: "cancelled", isInspectionDispute: true })).toEqual(["cancel"]);
    expect(getDefaultDisputeAction("cancelled", true)).toBe("cancel");
  });
});
