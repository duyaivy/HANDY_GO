type InspectionOrder = {
  id: string;
  customerUserId: string;
  status: string;
  paymentState: string;
  inspectionPolicyVersion?: string | null;
};
type LinkedExtra = {
  id: string;
  orderId: string;
  status: string;
  paymentState: string;
  activePaymentAttemptId?: string | null;
};
type InspectionDecision = {
  orderId: string;
  decision?: string | null;
  decisionId?: string | null;
  decidedByUserId?: string | null;
  recommendation: string;
  extraCostId: string | null;
  extraCost?: LinkedExtra | null;
};

/** T05: a confirmed, paid inspection order can reserve only its approved, linked extra cost. */
export function inspectionExtraDecisionId(
  order: InspectionOrder,
  report: InspectionDecision | null | undefined,
  extra: LinkedExtra,
): string | null {
  if (
    !order.inspectionPolicyVersion ||
    order.status !== 'confirmed' ||
    order.paymentState !== 'paid' ||
    !report?.decisionId ||
    report.orderId !== order.id ||
    report.decidedByUserId !== order.customerUserId ||
    report.decision !== 'accept_extra_cost' ||
    report.recommendation !== 'additional_cost' ||
    report.extraCostId !== extra.id ||
    extra.orderId !== order.id ||
    extra.status !== 'approved'
  )
    return null;
  return report.decisionId;
}

/** Repair requires a committed decision and, for B, the specific linked charge paid. */
export function inspectionCanStart(
  order: InspectionOrder,
  report: InspectionDecision | null | undefined,
): boolean {
  if (
    !order.inspectionPolicyVersion ||
    order.status !== 'confirmed' ||
    order.paymentState !== 'paid' ||
    !report?.decisionId ||
    report.orderId !== order.id ||
    report.decidedByUserId !== order.customerUserId
  )
    return false;
  if (report.decision === 'accept_original')
    return (
      report.recommendation === 'retain_price' && report.extraCostId === null
    );
  return Boolean(
    report.extraCost &&
    inspectionExtraDecisionId(order, report, report.extraCost) &&
    report.extraCost.paymentState === 'paid' &&
    !report.extraCost.activePaymentAttemptId,
  );
}
