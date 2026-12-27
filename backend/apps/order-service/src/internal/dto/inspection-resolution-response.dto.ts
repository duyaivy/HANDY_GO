export class InspectionResolutionResponseDto {
  orderId: string;
  customerUserId: string;
  workerUserId: string;
  decisionId: string;
  disposition: 'valid_inspection_fee' | 'no_inspection_fee';
  inspectionFeeSnapshot: string;
  orderStatus: 'cancelled' | 'disputed';
  appealDeadlineAt: string | null;
  appealResolvedAt: string | null;
  cancelledAt: string;
  cancellationReason: string;
}
