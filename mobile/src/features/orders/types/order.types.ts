export type RequestStatus
  = 'draft'
    | 'open_for_bidding'
    | 'bidding_closed'
    | 'converted_to_order'
    | 'cancelled'
    | 'expired';

export type BookingProposalStatus
  = 'proposed'
    | 'changes_requested'
    | 'worker_rejected'
    | 'withdrawn'
    | 'expired'
    | 'finalized'
    | 'superseded';

export type WorkerSelectionSource = 'bid' | 'recommendation';

export type OrderStatus
  = 'created'
    | 'confirmed'
    | 'in_progress'
    | 'awaiting_customer_confirmation'
    | 'completed'
    | 'cancelled'
    | 'disputed';

export type PaymentState
  = 'unpaid'
    | 'pending'
    | 'paid'
    | 'partially_refunded'
    | 'refunded'
    | 'failed';

export type OrderPaymentFlow = 'legacy_postpaid' | 'upfront_escrow';

export type DisputeCategory
  = 'service_quality'
    | 'incomplete_work'
    | 'property_damage'
    | 'price_fraud'
    | 'attitude'
    | 'other';

export type OpenDisputePayload = {
  reason: string;
  category?: DisputeCategory;
  evidenceUrls?: string[];
};

export type ServiceRequestMedia = {
  id?: string;
  serviceRequestId?: string;
  mediaType: string;
  mediaUrl: string;
  createdAt?: string;
};

export type ServiceRequest = {
  id: string;
  requestCode: string;
  customerUserId: string;
  serviceId?: string | null;
  service?: { name?: string | null } | null;
  serviceName?: string | null;
  description?: string | null;
  scheduledAt?: string | null;
  aiRefPriceMin?: number | string | null;
  aiRefPriceMax?: number | string | null;
  minimumBidPriceSnapshot?: number | string | null;
  inspectionPolicyVersion?: string | null;
  inspectionFee?: string | null;
  minimumAllowedPrice?: string | null;
  addressText?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  status: RequestStatus;
  publishedAt?: string | null;
  biddingClosesAt?: string | null;
  selectionExpiresAt?: string | null;
  cancelledAt?: string | null;
  media?: ServiceRequestMedia[];
  createdAt: string;
  updatedAt?: string;
};

export type BookingProposal = {
  id: string;
  serviceRequestId: string;
  supersedesProposalId?: string | null;
  revisionNo: number;
  customerUserId: string;
  workerUserId: string;
  selectionSource: WorkerSelectionSource;
  sourceBidId?: string | null;
  sourceMatchResultId?: string | null;
  agreedPrice: number | string;
  agreedScope: string;
  scheduledAt?: string | null;
  status: BookingProposalStatus;
  expiresAt: string;
  workerRespondedAt?: string | null;
  finalizedAt?: string | null;
  responseNote?: string | null;
  createdAt: string;
  updatedAt?: string;
  serviceRequest?: ServiceRequest;
};

export type OrderEvidence = {
  id: string;
  orderId: string;
  clientEvidenceId?: string | null;
  mediaType: string;
  mediaUrl: string;
  evidenceType?: string | null;
  submittedByUserId?: string | null;
  description?: string | null;
  createdAt: string;
};

export type OrderStatusHistoryItem = {
  id: string;
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  changedByUserId?: string | null;
  reason?: string | null;
  createdAt: string;
};

export type InspectionDecision = 'accept_original' | 'accept_extra_cost' | 'reject_repair';
export type InspectionPhoto = { publicId: string; uploadReceipt: string };
export type InspectionBreakdown = {
  paidAmount: string;
  priorRefundAmount: string;
  refundAmount: string;
  inspectionGross: string;
  platformFee: string;
  workerEarning: string;
};
export type InspectionReport = {
  reportId: string;
  submittedAt: string;
  decisionDeadlineAt: string;
  actualCondition: string;
  recommendation: 'retain_price' | 'additional_cost';
  extraCostId: string | null;
  photos: { id: string; mediaUrl: string }[];
  decision: InspectionDecision | null;
  decisionId: string | null;
  decidedAt: string | null;
  decisionResumedAt?: string | null;
};
export type InspectionTerms = {
  inspectionFeeSnapshot: string;
  policyVersion: string;
};
export type SubmitInspectionPayload = {
  clientReportId: string;
  actualCondition: string;
  arrivalConfirmed: true;
  photos: InspectionPhoto[];
  recommendation: InspectionReport['recommendation'];
  extraCost?: { itemName: string; amount: number; reason: string };
};
export type DecideInspectionPayload = {
  reportId: string;
  requestId: string;
  decision: InspectionDecision;
  inspectionPerformed?: true;
};

export type Order = {
  id: string;
  orderCode: string;
  serviceRequestId: string;
  bookingProposalId: string;
  customerUserId: string;
  workerUserId: string;
  serviceId?: string | null;
  agreedPrice: number | string;
  inspectionFeeSnapshot?: string | null;
  inspectionPolicyVersion?: string | null;
  inspectionAcknowledgedAt?: string | null;
  inspection?: InspectionReport | null;
  extraCosts?: { id: string; itemName: string; reason: string; amount: string; status: string; paymentState: PaymentState }[];
  canStartRepair?: boolean;
  inspectionResolutionId?: string | null;
  inspectionDisposition?: 'valid_inspection_fee' | 'no_inspection_fee' | null;
  inspectionAppealDeadlineAt?: string | null;
  inspectionAppealResolvedAt?: string | null;
  inspectionFinancialStatus?: 'pending' | 'completed' | null;
  inspectionFinancialBreakdown?: InspectionBreakdown | null;
  agreedScope: string;
  addressText: string;
  latitude?: number | null;
  longitude?: number | null;
  scheduledAt?: string | null;
  status: OrderStatus;
  paymentState: PaymentState;
  paymentFlow?: OrderPaymentFlow;
  confirmedAt?: string | null;
  startedAt?: string | null;
  workerFinishedAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  disputedAt?: string | null;
  disputeReason?: string | null;
  disputeCategory?: DisputeCategory | string | null;
  disputePreviousStatus?: OrderStatus | string | null;
  disputeResolvedAt?: string | null;
  disputeResolutionNote?: string | null;
  evidences?: OrderEvidence[];
  statusHistory?: OrderStatusHistoryItem[];
  createdAt: string;
  updatedAt?: string;
};

export type CreateServiceRequestPayload = {
  serviceId?: string;
  description?: string;
  scheduledAt?: string;
  addressText?: string;
  latitude?: number;
  longitude?: number;
  aiRefPriceMin?: number;
  aiRefPriceMax?: number;
  media?: Array<{
    mediaUrl: string;
    mediaType: string;
  }>;
};

export type UpdateServiceRequestPayload = {
  serviceId?: string;
  description?: string;
  scheduledAt?: string | null;
  addressText?: string;
  latitude?: number;
  longitude?: number;
  media?: Array<{
    mediaUrl: string;
    mediaType: string;
  }>;
};

export type CreateBookingProposalPayload = {
  serviceRequestId: string;
  workerUserId: string;
  selectionSource: WorkerSelectionSource;
  agreedPrice: number;
  agreedScope: string;
  scheduledAt?: string;
  sourceBidId?: string;
  sourceMatchResultId?: string;
  expiresAt?: string;
  supersedesProposalId?: string;
};

export type UploadEvidencePayload = {
  clientEvidenceId?: string;
  mediaUrl: string;
  mediaType: string;
  description?: string;
};

export type EvidenceImageItem = {
  id: string;
  localUri: string;
  remoteUrl?: string;
  status: 'pending' | 'uploading' | 'completed' | 'error';
  progress: number;
  errorMessage?: string;
  persisted?: boolean;
  evidenceId?: string;
};

export type PaginatedList<T> = {
  items: T[];
  total: number;
  page: number;
  limit?: number;
  totalPages: number;
};

export type ReviewRatingCriteria = 'good' | 'neutral' | 'bad';

export type ReviewMediaItem = {
  id?: string;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  thumbnailUrl?: string;
  createdAt?: string;
};

export type OrderReview = {
  id: string;
  orderId: string;
  rating: number;
  attitudeRating?: ReviewRatingCriteria | null;
  qualityRating?: ReviewRatingCriteria | null;
  speedRating?: ReviewRatingCriteria | null;
  comment?: string | null;
  status: string;
  isEdited?: boolean;
  editedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  customer?: {
    id: string;
    fullName?: string;
    avatarUrl?: string | null;
  };
  worker?: {
    id: string;
    fullName?: string;
    avatarUrl?: string | null;
  };
  media?: ReviewMediaItem[];
};

export type CreateReviewPayload = {
  orderId?: string;
  workerUserId?: string;
  rating: number;
  comment?: string;
  attitudeRating?: ReviewRatingCriteria;
  qualityRating?: ReviewRatingCriteria;
  speedRating?: ReviewRatingCriteria;
  media?: Array<{
    mediaType: 'image' | 'video';
    mediaUrl: string;
    thumbnailUrl?: string;
    uploadReceipt?: string;
  }>;
};

export type UpdateReviewPayload = {
  rating?: number;
  comment?: string;
  attitudeRating?: ReviewRatingCriteria;
  qualityRating?: ReviewRatingCriteria;
  speedRating?: ReviewRatingCriteria;
  media?: Array<{
    mediaType: 'image' | 'video';
    mediaUrl: string;
    thumbnailUrl?: string;
    uploadReceipt?: string;
  }>;
};

export type EstimatePricePayload = {
  serviceId: string;
  description?: string;
};

export type EstimatePriceResponse = {
  aiRefPriceMin: number;
  aiRefPriceMax: number;
  matchedReason?: string;
  isFallback: boolean;
};
