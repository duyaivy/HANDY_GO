import type {
  BookingProposal,
  CreateBookingProposalPayload,
  CreateServiceRequestPayload,
  DecideInspectionPayload,
  EstimatePricePayload,
  EstimatePriceResponse,
  InspectionReport,
  InspectionTerms,
  OpenDisputePayload,
  Order,
  OrderEvidence,
  OrderStatusHistoryItem,
  PaginatedList,
  ServiceRequest,
  SubmitInspectionPayload,
  UpdateServiceRequestPayload,
  UploadEvidencePayload,
} from '../types/order.types';
import { ApiClient } from '@/services/api/api-client';

function createFormImageFile(uri: string, name: string): Blob {
  const extension = uri.match(/\.([a-z0-9]+)(?:[?#]|$)/i)?.[1]?.toLowerCase();
  const format = extension === 'png' || extension === 'webp' ? extension : 'jpeg';
  return {
    uri,
    name: `${name}.${format === 'jpeg' ? 'jpg' : format}`,
    type: `image/${format}`,
  } as unknown as Blob;
}

export type UploadImageOptions = {
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
};

export const OrdersApi = {
  // --- Service Requests ---
  estimatePrice: async (payload: EstimatePricePayload, options?: { signal?: AbortSignal }) => {
    return ApiClient.post<{ statusCode: number; message: string; data: EstimatePriceResponse }>(
      '/service-requests/estimate-price',
      payload,
      options?.signal ? { signal: options.signal } : undefined,
    );
  },

  createRequest: async (payload: CreateServiceRequestPayload, signal?: AbortSignal) => {
    return ApiClient.post<{ statusCode: number; message: string; data: ServiceRequest }>(
      '/service-requests',
      payload,
      signal ? { signal } : undefined,
    );
  },

  updateRequest: async (id: string, payload: UpdateServiceRequestPayload, signal?: AbortSignal) => {
    return ApiClient.patch<{ statusCode: number; message: string; data: ServiceRequest }>(
      `/service-requests/${id}`,
      payload,
      signal ? { signal } : undefined,
    );
  },

  publishRequest: async (id: string, signal?: AbortSignal) => {
    return ApiClient.post<{ statusCode: number; message: string; data: ServiceRequest }>(
      `/service-requests/${id}/publish`,
      undefined,
      signal ? { signal } : undefined,
    );
  },

  cancelRequest: async (id: string, reason?: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: ServiceRequest }>(
      `/service-requests/${id}/cancel`,
      reason ? { reason } : undefined,
    );
  },

  getMyRequests: async (params?: Record<string, unknown>) => {
    return ApiClient.get<{ statusCode: number; message: string; data: PaginatedList<ServiceRequest> | ServiceRequest[] }>(
      '/service-requests',
      { params },
    );
  },

  getRequestDetail: async (id: string, signal?: AbortSignal) => {
    return ApiClient.get<{ statusCode: number; message: string; data: ServiceRequest }>(
      `/service-requests/${encodeURIComponent(id)}`,
      { signal },
    );
  },

  getRequestById: async (id: string) => {
    return OrdersApi.getRequestDetail(id);
  },

  getCandidates: async (requestId: string) => {
    return ApiClient.get<{
      statusCode: number;
      message: string;
      data: {
        requestId: string;
        requestStatus: string;
        bidding?: {
          status: string;
          total: number;
          items: Array<{
            selectionSource?: string;
            sourceBidId?: string;
            workerUserId: string;
            id: string;
            workerId: string;
            amount: number;
            message?: string;
            status: string;
            workerProfile?: {
              fullName?: string;
              avatarUrl?: string;
              averageRating?: number;
              ratingCount?: number;
              completedOrderCount?: number;
              distanceKm?: number;
            };
          }>;
        };
        matching?: {
          recommendations: Array<{
            selectionSource?: string;
            workerUserId: string;
            workerId: string;
            estimatedPrice?: number;
            workerProfile?: {
              fullName?: string;
              avatarUrl?: string;
              averageRating?: number;
              ratingCount?: number;
              completedOrderCount?: number;
              distanceKm?: number;
            };
          }>;
        };
      };
    }>(`/requests/${requestId}/candidates?_t=${Date.now()}`, {
      headers: {
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache',
      },
    });
  },

  // --- Booking Proposals ---
  createProposal: async (payload: CreateBookingProposalPayload) => {
    return ApiClient.post<{ statusCode: number; message: string; data: BookingProposal }>(
      '/booking-proposals',
      payload,
    );
  },

  getMyWorkerProposals: async (params?: Record<string, unknown>) => {
    return ApiClient.get<{ statusCode: number; message: string; data: PaginatedList<BookingProposal> | BookingProposal[] }>(
      '/booking-proposals/me',
      { params },
    );
  },

  getProposalsForRequest: async (requestId: string) => {
    return ApiClient.get<{ statusCode: number; message: string; data: BookingProposal[] }>(
      `/service-requests/${requestId}/booking-proposals`,
    );
  },

  getProposalDetail: async (id: string) => {
    return ApiClient.get<{ statusCode: number; message: string; data: BookingProposal }>(
      `/booking-proposals/${encodeURIComponent(id)}`,
    );
  },

  acceptProposal: async (id: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: Order }>(
      `/booking-proposals/${id}/accept`,
    );
  },

  requestChanges: async (id: string, responseNote: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: BookingProposal }>(
      `/booking-proposals/${id}/request-changes`,
      { responseNote },
    );
  },

  // --- Bids ---
  getBidDetail: async (bidId: string) => {
    return ApiClient.get<{ statusCode: number; message: string; data: any }>(
      `/bids/${bidId}`,
    );
  },

  getRequestBids: async (requestId: string) => {
    return ApiClient.get<{ statusCode: number; message: string; data: { items?: any[] } | any[] }>(
      `/requests/${requestId}/bids`,
    );
  },

  // --- Orders ---
  getOrderSummary: async (params?: { role?: 'customer' | 'worker' }) => {
    return ApiClient.get<{
      statusCode: number;
      message: string;
      data: {
        completedCount: number;
        cancelledCount: number;
        totalCompletedAmount: number;
        totalServiceRevenue?: number;
        byService?: Array<{
          serviceId: string;
          orderCount: number;
          revenue: number;
        }>;
      };
    }>('/orders/summary', { params });
  },

  getMyOrders: async (params?: Record<string, unknown>) => {
    return ApiClient.get<{ statusCode: number; message: string; data: PaginatedList<Order> | Order[] }>(
      '/orders',
      { params },
    );
  },

  getOrderDetail: async (id: string) => {
    return ApiClient.get<{ statusCode: number; message: string; data: Order }>(
      `/orders/${id}`,
    );
  },

  getStatusHistory: async (id: string) => {
    return ApiClient.get<{ statusCode: number; message: string; data: OrderStatusHistoryItem[] }>(
      `/orders/${id}/status-history`,
    );
  },

  acknowledgeInspection: async (id: string, payload: InspectionTerms) => {
    return ApiClient.post<{ statusCode: number; message: string; data: InspectionTerms & { acknowledgedAt: string } }>(
      `/orders/${id}/inspection-acknowledgement`,
      payload,
    );
  },

  submitInspection: async (id: string, payload: SubmitInspectionPayload) => {
    return ApiClient.post<{ statusCode: number; message: string; data: InspectionReport }>(
      `/orders/${id}/inspection`,
      payload,
    );
  },

  decideInspection: async (id: string, payload: DecideInspectionPayload) => {
    return ApiClient.post<{ statusCode: number; message: string; data: InspectionReport }>(
      `/orders/${id}/inspection/decision`,
      payload,
    );
  },

  confirmReadiness: async (id: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: Order }>(
      `/orders/${id}/confirm-readiness`,
    );
  },

  startOrder: async (id: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: Order }>(
      `/orders/${id}/start`,
    );
  },

  uploadEvidence: async (id: string, payload: UploadEvidencePayload) => {
    return ApiClient.post<{ statusCode: number; message: string; data: OrderEvidence }>(
      `/orders/${id}/evidence`,
      payload,
    );
  },

  deleteEvidence: async (id: string, evidenceId: string) => {
    return ApiClient.delete<{ statusCode: number; message: string; data: null }>(
      `/orders/${id}/evidence/${evidenceId}`,
    );
  },

  finishOrder: async (id: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: Order }>(
      `/orders/${id}/finish`,
    );
  },

  confirmCompletion: async (id: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: Order }>(
      `/orders/${id}/confirm-completion`,
    );
  },

  requestRework: async (id: string, reason: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: Order }>(
      `/orders/${id}/request-rework`,
      { reason },
    );
  },

  cancelOrder: async (id: string, reason?: string, inspectionReportId?: string) => {
    return ApiClient.post<{ statusCode: number; message: string; data: Order }>(
      `/orders/${id}/cancel`,
      { reason, ...(inspectionReportId ? { inspectionReportId } : {}) },
    );
  },

  openDispute: async (id: string, payload: string | OpenDisputePayload) => {
    const body: OpenDisputePayload = typeof payload === 'string'
      ? { reason: payload }
      : {
          reason: payload.reason,
          ...(payload.category ? { category: payload.category } : {}),
          ...(payload.evidenceUrls && payload.evidenceUrls.length > 0
            ? { evidenceUrls: payload.evidenceUrls }
            : {}),
        };
    return ApiClient.post<{ statusCode: number; message: string; data: Order }>(
      `/orders/${id}/dispute`,
      body,
    );
  },

  // --- Worker Profile ---
  getWorkerProfile: async (workerUserId: string) => {
    return ApiClient.get<{
      statusCode: number;
      message: string;
      data: {
        workerUserId: string;
        fullName: string;
        avatarUrl?: string | null;
        averageRating?: number | null;
        ratingCount?: number;
        completedOrderCount?: number;
        orderCountTotal?: number;
        headline?: string | null;
        phoneNumber?: string | null;
        phone?: string | null;
      };
    }>(`/users/${workerUserId}/worker-profile`);
  },

  // --- Media Upload Helper ---
  uploadImageDetailed: async (
    uri: string,
    nameOrOptions: string | UploadImageOptions = 'order_media',
    maybeOptions?: UploadImageOptions,
  ): Promise<{ url: string; uploadReceipt?: string; publicId?: string; assetId?: string }> => {
    const name = typeof nameOrOptions === 'string' ? nameOrOptions : 'order_media';
    const options = typeof nameOrOptions === 'object' ? nameOrOptions : maybeOptions;

    const formData = new FormData();
    formData.append('file', createFormImageFile(uri, name));

    const response = await ApiClient.post<{
      statusCode: number;
      message: string;
      data: { url: string; uploadReceipt?: string; publicId?: string; assetId?: string };
    }>('/uploads/image', formData, {
      signal: options?.signal,
      onUploadProgress: (event) => {
        if (event.total && event.total > 0) {
          const percent = Math.min(
            100,
            Math.max(0, Math.round((event.loaded * 100) / event.total)),
          );
          options?.onProgress?.(percent);
        }
      },
    });

    if (!response?.data?.url) {
      throw new Error('Upload ảnh thất bại.');
    }

    return response.data;
  },

  uploadImage: async (
    uri: string,
    nameOrOptions: string | UploadImageOptions = 'order_media',
    maybeOptions?: UploadImageOptions,
  ): Promise<string> => {
    const res = await OrdersApi.uploadImageDetailed(uri, nameOrOptions, maybeOptions);
    return res.url;
  },
};
