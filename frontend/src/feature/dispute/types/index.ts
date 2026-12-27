export type OrderStatus =
  | "created"
  | "confirmed"
  | "in_progress"
  | "awaiting_customer_confirmation"
  | "completed"
  | "cancelled"
  | "disputed";

export type DisputePreviousStatus =
  | "confirmed"
  | "cancelled"
  | "in_progress"
  | "awaiting_customer_confirmation"
  | "completed";

export type OrderPaymentState =
  | "unpaid"
  | "pending"
  | "paid"
  | "partially_refunded"
  | "refunded"
  | "failed";

export type DisputeCategory =
  | "service_quality"
  | "incomplete_work"
  | "property_damage"
  | "price_fraud"
  | "attitude"
  | "other";

export type LegacyDisputeAction =
  | "resume_previous_state"
  | "cancel"
  | "complete";

export type CompletedDisputeAction = "dismiss" | "rework" | "refund";

export type DisputeAction = LegacyDisputeAction | CompletedDisputeAction;

export type DisputeResolutionState =
  | "refund_pending"
  | "needs_review"
  | "completed";

export type DisputeSortBy =
  | "disputedAt"
  | "completedAt"
  | "createdAt"
  | "agreedPrice";

export type SortOrder = "asc" | "desc";

export interface DisputePartyInfo {
  id: string;
  fullName?: string;
  phone?: string;
}

export interface AdminDisputeEvidence {
  id: string;
  mediaUrl: string;
  mediaType: "image" | "video";
  submittedByUserId?: string | null;
  description?: string | null;
  createdAt: string;
}

export interface DisputeResolutionSummary {
  resolutionId: string;
  orderId?: string;
  disputedAt?: string | null;
  action?: DisputeAction | string;
  state?: DisputeResolutionState | string;
  resolutionNote?: string | null;
  refundAmountVnd?: string | null;
  paymentId?: string | null;
  refundId?: string | null;
  failureCode?: string | null;
  decidedAt?: string | null;
  resolvedAt?: string | null;
}

export type InspectionDisposition = "valid_inspection_fee" | "no_inspection_fee";

export interface InspectionView {
  reportId: string;
  submittedAt: string;
  decisionDeadlineAt: string;
  actualCondition: string;
  photos: { id: string; mediaUrl: string }[];
  recommendation: string;
  extraCostId: string | null;
  decision: string | null;
  decisionId: string | null;
  decidedAt: string | null;
  decisionResumedAt: string | null;
  financialStatus?: string | null;
  breakdown?: Record<string, string> | null;
}

export interface InspectionOrderFields {
  inspectionFeeSnapshot?: string | null;
  inspectionPolicyVersion?: string | null;
  inspection?: InspectionView | null;
  inspectionDisposition?: InspectionDisposition | null;
  inspectionResolutionId?: string | null;
  inspectionAppealDeadlineAt?: string | null;
  inspectionAppealResolvedAt?: string | null;
  inspectionFinancialStatus?: string | null;
  inspectionFinancialBreakdown?: Record<string, string> | null;
}

export interface AdminDisputeItem extends InspectionOrderFields {
  orderId: string;
  orderCode: string;
  status: "disputed";
  disputePreviousStatus?: DisputePreviousStatus | OrderStatus | null;
  customerUserId: string;
  workerUserId: string;
  customer: DisputePartyInfo;
  worker: DisputePartyInfo;
  customerNameLoading?: boolean;
  workerNameLoading?: boolean;
  serviceId: string;
  agreedPrice: string;
  currency: string;
  disputeReason?: string | null;
  disputeCategory?: DisputeCategory | string | null;
  disputedAt?: string | null;
  completedAt?: string | null;
  resolution?: DisputeResolutionSummary | null;
  evidences: AdminDisputeEvidence[];
  createdAt: string;
}

export interface AdminDisputePagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminDisputeListResponse {
  items: AdminDisputeItem[];
  pagination: AdminDisputePagination;
}

export interface DisputeQuery {
  page: number;
  limit: number;
  search?: string;
  previousStatus?: DisputePreviousStatus[];
  disputedFrom?: string;
  disputedTo?: string;
  sortBy?: DisputeSortBy;
  sortOrder?: SortOrder;
}

export interface DisputeStatusHistoryItem {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  changedByUserId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface DisputeOrderEvidence {
  id: string;
  orderId: string;
  clientEvidenceId?: string | null;
  mediaType: "image" | "video";
  mediaUrl: string;
  description?: string | null;
  submittedByUserId?: string | null;
  createdAt: string;
}

export interface DisputeOrderDetail extends InspectionOrderFields {
  id: string;
  orderCode: string;
  serviceRequestId: string;
  bookingProposalId: string;
  customerUserId: string;
  workerUserId: string;
  serviceId: string;
  selectionSource: "bid" | "recommendation" | string;
  selectedBidId?: string | null;
  selectedMatchResultId?: string | null;
  agreedPrice: string;
  agreedScope: string;
  scheduledAt?: string | null;
  addressText: string;
  latitude: number;
  longitude: number;
  status: OrderStatus;
  paymentState: OrderPaymentState;
  confirmedAt?: string | null;
  startedAt?: string | null;
  workerFinishedAt?: string | null;
  completedAt?: string | null;
  firstCompletedAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  disputedAt?: string | null;
  disputeReason?: string | null;
  disputeCategory?: DisputeCategory | string | null;
  disputePreviousStatus?: OrderStatus | null;
  disputeResolvedAt?: string | null;
  disputeResolutionNote?: string | null;
  statusHistory?: DisputeStatusHistoryItem[];
  evidences?: DisputeOrderEvidence[];
  createdAt: string;
  updatedAt: string;
}

export interface ResolveDisputePayload {
  action: DisputeAction;
  resolutionNote: string;
  refundAmountVnd?: string;
  inspectionDisposition?: InspectionDisposition;
  idempotencyKey?: string;
}

export interface AdminDisputeDecisionResponse extends DisputeOrderDetail {
  resolutionId?: string;
  state?: DisputeResolutionState;
  refundAmountVnd?: string | null;
}

export type DisputeReconciliationStatus =
  | "pending_reconciliation"
  | "quarantined"
  | "replayed"
  | "reconciled_late";

export type DisputeReconciliationClassification =
  | "recoverable"
  | "unrecoverable";

export interface DisputeReconciliationItem {
  eventId: string;
  eventType: string;
  orderId?: string | null;
  resolutionId?: string | null;
  classification: DisputeReconciliationClassification | string;
  reasonCode: string;
  reasonDetail: string;
  safePayload?: Record<string, unknown> | null;
  status: DisputeReconciliationStatus | string;
  attempts: number;
  lastSeenAt?: string | null;
  replayedAt?: string | null;
  replayedByUserId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DisputeReconciliationQuery {
  page: number;
  limit: number;
  status?: DisputeReconciliationStatus[];
  orderId?: string;
}

export interface DisputeReconciliationListResponse {
  items: DisputeReconciliationItem[];
  pagination: AdminDisputePagination;
}
