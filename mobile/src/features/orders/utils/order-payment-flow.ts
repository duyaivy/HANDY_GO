import type { Order } from '../types/order.types';

export function isUpfrontEscrowOrder(order?: Pick<Order, 'paymentFlow'> | null): boolean {
  return order?.paymentFlow === 'upfront_escrow';
}

export function isOrderUpfrontPayableStatus(
  order?: Pick<Order, 'paymentFlow' | 'status'> | null,
): boolean {
  return isUpfrontEscrowOrder(order)
    && (order?.status === 'created' || order?.status === 'confirmed');
}

export function needsUpfrontOrderPayment(
  order?: Pick<Order, 'paymentFlow' | 'status' | 'paymentState'> | null,
): boolean {
  return isOrderUpfrontPayableStatus(order)
    && (order?.paymentState === 'unpaid'
      || order?.paymentState === 'pending'
      || order?.paymentState === 'failed');
}
