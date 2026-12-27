export function hasInspectionAcknowledgement(order: {
  customerUserId: string;
  inspectionPolicyVersion: string | null;
  inspectionAcknowledgedAt: Date | null;
  inspectionAcknowledgedBy: string | null;
  inspectionAcknowledgedVersion: string | null;
}): boolean {
  return Boolean(order.inspectionAcknowledgedAt && order.inspectionPolicyVersion &&
    order.inspectionAcknowledgedBy === order.customerUserId &&
    order.inspectionAcknowledgedVersion === order.inspectionPolicyVersion);
}
