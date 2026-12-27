import type { NotificationEvent, NotificationEventType } from './event-contracts.js';

export type RecipientRole =
  'customer' | 'worker' | 'payer' | 'recipient' | 'owner';

export interface NotificationTemplate {
  title: string;
  body: string;
}

const templates = {
  'message.created': [
    'Tin nhắn mới',
    'Bạn có tin nhắn mới về yêu cầu dịch vụ.',
  ],
  'matching.eligible_workers.ready': [
    'Có công việc mới phù hợp',
    'Một yêu cầu dịch vụ phù hợp với bạn vừa xuất hiện.',
  ],
  'matching.completed': [
    'Đã tìm thấy thợ phù hợp',
    'Hệ thống đã hoàn tất tìm kiếm thợ phù hợp cho yêu cầu của bạn.',
  ],
  'bid.submitted': [
    'Bạn có báo giá mới',
    'Một thợ vừa gửi báo giá cho yêu cầu của bạn.',
  ],
  'bid.revised': [
    'Báo giá đã được cập nhật',
    'Một thợ vừa cập nhật báo giá cho yêu cầu của bạn.',
  ],
  'booking_proposal.created': [
    'Có lời đề nghị làm việc',
    'Bạn vừa nhận được một lời đề nghị từ khách hàng.',
  ],
  'booking_proposal.changes_requested': [
    'Đề nghị cần điều chỉnh',
    'Thợ đã yêu cầu thay đổi lời đề nghị của bạn.',
  ],
  'booking_proposal.rejected': [
    'Lời đề nghị bị từ chối',
    'Thợ đã từ chối lời đề nghị của bạn.',
  ],
  'order.created': [
    'Đơn hàng đã được xác nhận',
    '{{audience}} đã được tạo thành công.',
  ],
  'order.inspection.reported': ['Có báo cáo khảo sát', 'Thợ đã gửi báo cáo khảo sát. Vui lòng xem chi tiết đơn hàng và phản hồi.'],
  'order.inspection.reminder': ['Sắp hết hạn phản hồi khảo sát', 'Kiểm tra đơn hàng và phản hồi nếu bạn chưa quyết định.'],
  'order.inspection.decided': ['Khách đã phản hồi khảo sát', 'Vui lòng mở đơn hàng để kiểm tra quyết định và điều kiện thi công.'],
  'order.inspection.resolution_updated': ['Khiếu nại khảo sát đã có kết quả', 'Admin đã cập nhật kết luận. Hãy kiểm tra chi tiết và trạng thái xử lý tiền trong đơn hàng.'],
  'order.extra_cost.approved': ['Cần thanh toán chi phí phát sinh', 'Vui lòng thanh toán khoản phát sinh đã đồng ý trước khi thi công.'],
  'payment.inspection.resolved': ['Đã xử lý tài chính khảo sát', 'Kết quả hoàn tiền và phí khảo sát đã được xác minh. Xem chi tiết trong đơn hàng.'],
  'order.status.changed': [
    'Đơn hàng có cập nhật',
    '{{audience}} vừa có cập nhật trạng thái.',
  ],
  'order.cancelled': ['Đơn hàng đã bị hủy', '{{audience}} đã được hủy.'],
  'order.completed': ['Công việc đã hoàn thành', '{{audience}} đã hoàn thành.'],
  'order.warranty.completed': ['Bảo hành đã hoàn thành', '{{audience}} đã hoàn thành lần bảo hành.'],
  'order.dispute.decision.recorded': ['Đang xử lý hoàn tiền', 'Yêu cầu hoàn tiền của đơn hàng đã được chấp thuận và đang xử lý.'],
  'order.dispute.resolved': ['Khiếu nại đã được giải quyết', '{{audience}} đã có kết quả giải quyết khiếu nại.'],
  'payment.succeeded': [
    'Thanh toán thành công',
    'Giao dịch của bạn đã thành công.',
  ],
  'payment.failed': [
    'Thanh toán thất bại',
    'Giao dịch của bạn chưa thành công.',
  ],
  'payment.refunded': [
    'Hoàn tiền thành công',
    'Giao dịch của bạn đã được hoàn tiền.',
  ],
  'wallet.credited': ['Số dư ví tăng', 'Ví HandyGo của bạn vừa được ghi có.'],
  'wallet.debited': ['Số dư ví giảm', 'Ví HandyGo của bạn vừa được ghi nợ.'],
  'wallet.balance.adjusted': [
    'Số dư ví được điều chỉnh',
    'Số dư ví của bạn vừa được cập nhật.',
  ],
  'worker.service_registration.approved': [
    'Nghiệp vụ dịch vụ đã được duyệt',
    'Hồ sơ đăng ký nghiệp vụ của bạn đã được Admin phê duyệt thành công! Bạn có thể bắt đầu nhận đơn.',
  ],
  'worker.service_registration.rejected': [
    'Hồ sơ nghiệp vụ bị từ chối',
    'Hồ sơ đăng ký nghiệp vụ của bạn chưa đạt yêu cầu. Vui lòng kiểm tra lý do và cập nhật lại.',
  ],
} satisfies Record<NotificationEventType, readonly [string, string]>;

export function renderNotificationTemplate(
  type: NotificationEventType,
  role: RecipientRole,
  transitionTemplate?: NotificationTemplate,
  event?: NotificationEvent,
) {
  if (event?.eventType === 'order.inspection.decided') {
    const body = event.data.decision === 'accept_original'
      ? 'Khách đã đồng ý giá ban đầu. Kiểm tra điều kiện bắt đầu thi công.'
      : event.data.decision === 'accept_extra_cost'
        ? 'Khách đã đồng ý phát sinh. Chờ xác minh thanh toán trước khi thi công.'
        : 'Khách đã từ chối sửa chữa. Xem trạng thái hủy và phí khảo sát trong đơn hàng.';
    return { title: 'Khách đã phản hồi khảo sát', body };
  }
  if (event?.eventType === 'order.cancelled' && event.data.inspectionDisposition) {
    return { title: 'Đơn khảo sát đã hủy', body: 'Đơn hàng đã hủy. Xem chính sách hoàn tiền, phí khảo sát và trạng thái xử lý trong chi tiết đơn hàng.' };
  }
  const [title, template] =
    type === 'order.status.changed' && transitionTemplate
      ? [transitionTemplate.title, transitionTemplate.body]
      : templates[type];
  const variables: Record<string, string> = {
    audience: role === 'worker' ? 'Công việc bạn nhận' : 'Đơn hàng của bạn',
  };
  const body = template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!(key in variables)) throw new Error('UNKNOWN_TEMPLATE_VARIABLE');
    return variables[key];
  });
  return { title, body };
}
