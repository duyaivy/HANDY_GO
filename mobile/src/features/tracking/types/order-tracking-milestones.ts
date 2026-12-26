import type { TrackingMilestone } from './tracking.types';
import type { Order } from '@/features/orders/types/order.types';

/** Order detail is authoritative when the asynchronous tracking projection lags. */
export function orderTrackingMilestones(base: TrackingMilestone[], order: Order): TrackingMilestone[] {
  const cancelled = order.status === 'cancelled';
  const finished = order.status === 'completed' || order.status === 'awaiting_customer_confirmation';
  const paid = order.paymentState === 'paid';
  const milestones = base.filter(item => item.key !== 'inspection').map((item): TrackingMilestone => {
    if (item.key === 'order_execution') {
      return {
        ...item,
        status: cancelled ? 'skipped' : finished ? 'completed' : ['in_progress', 'disputed'].includes(order.status) ? 'in_progress' : 'pending',
        description: cancelled
          ? 'Đơn đã hủy'
          : finished
            ? 'Thợ đã hoàn thành công việc'
            : order.status === 'disputed'
              ? item.description.startsWith('Đang có tranh chấp:') ? item.description : 'Đang có tranh chấp: Cần hỗ trợ'
              : order.status === 'in_progress' ? item.status === 'in_progress' ? item.description : 'Thợ đang tiến hành thực hiện' : 'Chờ thợ bắt đầu công việc',
        reachedAt: order.startedAt ?? (finished || order.status === 'in_progress' ? item.reachedAt : null),
      };
    }
    if (item.key === 'payment_completion') {
      return {
        ...item,
        status: cancelled
          ? 'skipped'
          : paid && order.status === 'completed'
            ? 'completed'
            : paid || order.paymentState === 'pending' || finished ? 'in_progress' : 'pending',
        description: cancelled
          ? 'Đơn đã hủy; xem trạng thái hoàn tiền trong chi tiết thanh toán'
          : paid
            ? order.status === 'completed'
              ? 'Đã thanh toán và hoàn tất dịch vụ'
              : order.status === 'awaiting_customer_confirmation'
                ? 'Đã thanh toán trước, chờ khách hàng nghiệm thu'
                : 'Đã thanh toán trước, chờ hoàn thành và nghiệm thu'
            : order.status === 'awaiting_customer_confirmation'
              ? 'Chờ khách hàng nghiệm thu và thanh toán'
              : order.paymentFlow === 'legacy_postpaid' ? 'Thanh toán sau khi hoàn thành' : 'Chờ khách hàng thanh toán trước',
        reachedAt: paid && order.status === 'completed' ? order.completedAt ?? null : null,
      };
    }
    return item;
  });
  if (!order.inspectionPolicyVersion || order.inspectionFeeSnapshot == null) {
    return milestones;
  }
  const report = order.inspection;
  const extra = order.extraCosts?.find(item => item.id === report?.extraCostId);
  const approved = Boolean(report?.decisionId && (report.decision === 'accept_original'
    || (report.decision === 'accept_extra_cost' && extra?.paymentState === 'paid')));
  const inspection: TrackingMilestone = {
    key: 'inspection',
    title: 'Khảo sát & xác nhận giá',
    status: cancelled ? 'skipped' : approved ? 'completed' : order.status === 'confirmed' && paid ? 'in_progress' : 'pending',
    description: cancelled
      ? report ? 'Đơn đã hủy sau khảo sát; xem phí và hoàn tiền trong chi tiết đơn' : 'Đơn đã hủy trước khảo sát'
      : order.status === 'disputed'
        ? 'Đang xử lý tranh chấp khảo sát'
        : approved
          ? 'Khách đã đồng ý giá và hoàn tất thanh toán cần thiết'
          : !paid
              ? 'Chờ khách thanh toán trước khi khảo sát'
              : !report
                  ? 'Chờ thợ đến nhà khảo sát và gửi đề xuất giữ giá hoặc tăng giá'
                  : report.decision === 'accept_extra_cost'
                    ? 'Khách đã đồng ý tăng giá, chờ thanh toán phát sinh'
                    : 'Thợ đã gửi báo cáo, chờ khách đồng ý hoặc từ chối sửa chữa',
    reachedAt: report?.decidedAt ?? report?.submittedAt ?? null,
  };
  const beforeExecution = milestones.findIndex(item => item.key === 'order_execution');
  milestones.splice(beforeExecution < 0 ? milestones.length : beforeExecution, 0, inspection);
  return milestones;
}
