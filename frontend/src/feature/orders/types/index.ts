import type {
  AdminDisputeDecisionResponse,
  DisputeAction,
  InspectionOrderFields,
  OrderPaymentState,
  OrderStatus,
  ResolveDisputePayload,
} from "@/feature/dispute/types";

export type {
  AdminDisputeDecisionResponse,
  DisputeAction,
  OrderStatus,
  ResolveDisputePayload,
};

export type PaymentState = OrderPaymentState;

export interface Order {
  id: string;
  orderCode: string;
  service: string;
  customer: string;
  worker: string;
  customerName?: string;
  workerName?: string;
  customerUserId?: string;
  workerUserId?: string;

  // Trạng thái tải thông tin người dùng
  customerNameLoading?: boolean;
  workerNameLoading?: boolean;
  price: number;
  status: OrderStatus;
  paymentState: PaymentState;
  createdAt: string;
  address: string;
  disputeReason?: string;
  disputeCategory?: string;
  disputedAt?: string;
  completedAt?: string;
  firstCompletedAt?: string;
  previousStatus?: OrderStatus;
  evidenceCount: number;
  resolutionNote?: string;
}

export interface OrderQuery {
  page: number;
  limit: number;
  status?: string;
  paymentState?: PaymentState[];
  customerUserId?: string;
  workerUserId?: string;
}

export interface OrderListResponse {
  items: OrderResponse[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface OrderResponse extends InspectionOrderFields {
  id: string;
  orderCode: string;
  customerUserId: string;
  workerUserId: string;
  serviceId: string;
  agreedPrice: string;
  agreedScope: string;
  scheduledAt?: string | null;
  addressText: string;
  status: OrderStatus;
  paymentState: PaymentState;
  disputeReason?: string | null;
  disputeCategory?: string | null;
  disputedAt?: string | null;
  completedAt?: string | null;
  firstCompletedAt?: string | null;
  disputePreviousStatus?: OrderStatus | null;
  disputeResolutionNote?: string | null;
  createdAt: string;
  evidences?: OrderEvidence[];
  statusHistory?: OrderStatusHistoryItem[];
}

export interface OrderDetail extends OrderResponse {
  serviceRequestId: string;
  bookingProposalId: string;
  selectionSource: string;
  selectedBidId?: string | null;
  selectedMatchResultId?: string | null;
  latitude: number;
  longitude: number;
  confirmedAt?: string | null;
  startedAt?: string | null;
  workerFinishedAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  disputeResolvedAt?: string | null;
  updatedAt: string;
}

export interface OrderEvidence {
  id: string;
  orderId: string;
  mediaType: "image" | "video";
  isInspection?: boolean;
  mediaUrl: string;
  description?: string | null;
  createdAt: string;
}

export interface OrderStatusHistoryItem {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  changedByUserId: string | null;
  reason: string | null;
  createdAt: string;
}
