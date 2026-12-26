import type { InspectionDecision, InspectionPhoto, Order, SubmitInspectionPayload } from '../types/order.types';
import { randomUUID } from 'expo-crypto';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { PaymentApi } from '@/features/wallet/api/payment.api';
import { formatPointsToVND } from '@/features/wallet/utils/formatters';
import { OrdersApi } from '../api/orders.api';

type Props = {
  order: Order;
  role: 'customer' | 'worker';
  paymentId?: string;
  onRefresh: () => Promise<unknown>;
  onDispute: () => void;
  verifyCurrentOrder: () => Promise<void>;
  assertOnline: () => void;
};

const inputClass = 'rounded-xl border border-neutral-300 p-3 text-neutral-900 dark:border-neutral-700 dark:text-white';

export function OrderInspectionPanel({ order, role, paymentId, onRefresh, onDispute, verifyCurrentOrder, assertOnline }: Props) {
  const [condition, setCondition] = useState('');
  const [arrived, setArrived] = useState(false);
  const [surveyStarted, setSurveyStarted] = useState(false);
  const [extra, setExtra] = useState(false);
  const [itemName, setItemName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState<(InspectionPhoto & { url: string })[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rejectConfirmed, setRejectConfirmed] = useState(false);
  const lock = useRef(false);
  const reportRetry = useRef<{ fingerprint: string; id: string } | null>(null);
  const decisionRetry = useRef<Partial<Record<InspectionDecision, string>>>({});
  const report = order.inspection;
  const cost = order.extraCosts?.find(item => item.id === report?.extraCostId);
  const isActive = order.status === 'confirmed' && order.paymentState === 'paid';
  const amount = Number(amountText);
  const validReport = arrived && condition.trim().length > 0 && condition.trim().length <= 2000
    && photos.length > 0 && (!extra || (itemName.trim().length >= 2 && reason.trim().length >= 3
      && /^\d+$/.test(amountText) && Number.isSafeInteger(amount) && amount > 0 && amount <= 9_999_999_999));
  const run = async (action: () => Promise<unknown>) => {
    if (lock.current)
      return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể thực hiện. Vui lòng thử lại.');
    }
    finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const pickPhoto = () => run(async () => {
    await verifyCurrentOrder();
    assertOnline();
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (picked.canceled || !picked.assets[0])
      return;
    await verifyCurrentOrder();
    assertOnline();
    const result = await OrdersApi.uploadImageDetailed(picked.assets[0].uri, 'inspection_photo');
    assertOnline();
    if (!result.publicId || !result.uploadReceipt)
      throw new Error('Ảnh chưa được xác minh. Vui lòng tải lại.');
    const { publicId, uploadReceipt, url } = result;
    setPhotos(previous => previous.some(photo => photo.publicId === publicId) ? previous : [...previous, { publicId, uploadReceipt, url }]);
  });
  const submitReport = () => run(async () => {
    if (!validReport)
      return;
    const fields: Omit<SubmitInspectionPayload, 'clientReportId'> = {
      actualCondition: condition.trim(),
      arrivalConfirmed: true,
      recommendation: extra ? 'additional_cost' : 'retain_price',
      photos: photos.map(({ publicId, uploadReceipt }) => ({ publicId, uploadReceipt })),
      ...(extra ? { extraCost: { itemName: itemName.trim(), amount, reason: reason.trim() } } : {}),
    };
    const fingerprint = JSON.stringify(fields);
    if (reportRetry.current?.fingerprint !== fingerprint)
      reportRetry.current = { fingerprint, id: randomUUID() };
    try {
      await verifyCurrentOrder();
      assertOnline();
      await OrdersApi.submitInspection(order.id, { ...fields, clientReportId: reportRetry.current.id });
    }
    finally {
      await onRefresh();
    }
  });
  const decide = (decision: InspectionDecision) => run(async () => {
    if (!report)
      return;
    const requestId = decisionRetry.current[decision] ?? randomUUID();
    decisionRetry.current[decision] = requestId;
    try {
      await verifyCurrentOrder();
      assertOnline();
      await OrdersApi.decideInspection(order.id, { reportId: report.reportId, requestId, decision, ...(decision === 'reject_repair' ? { inspectionPerformed: true } : {}) });
    }
    finally {
      await onRefresh();
    }
  });
  if (!order.inspectionPolicyVersion || order.inspectionFeeSnapshot == null)
    return null;
  const deadlineOpen = report && (Boolean(report.decisionResumedAt) || Date.now() < new Date(report.decisionDeadlineAt).getTime());
  const canDecide = role === 'customer' && isActive && deadlineOpen && !report?.decision;
  const canReject = role === 'customer' && isActive && Boolean(report) && (
    (canDecide && report?.recommendation === 'retain_price' && !report.extraCostId)
    || (report?.recommendation === 'additional_cost' && Boolean(cost)
      && (canDecide || report.decision === 'accept_extra_cost') && (cost?.paymentState === 'unpaid' || cost?.paymentState === 'failed'))
  );
  const canPay = role === 'customer' && isActive && report?.decision === 'accept_extra_cost' && cost?.status === 'approved'
    && (cost.paymentState === 'unpaid' || cost.paymentState === 'failed') && Boolean(paymentId);
  const breakdown = order.inspectionFinancialBreakdown;
  return (
    <View testID="inspection-panel" className="my-3 gap-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <Text className="font-bold">Khảo sát trước thi công</Text>
      <Text>{`Phí khảo sát đã gồm trong báo giá: ${formatPointsToVND(order.inspectionFeeSnapshot)}`}</Text>
      {!report && role === 'worker' && isActive && !surveyStarted
        ? (
            <>
              <Text>Khách hàng đã thanh toán. Khi đến nhà khách, nhấn khảo sát, ghi nhận hiện trạng và gửi đề xuất giữ giá hoặc tăng giá để khách xác nhận.</Text>
              <Button accessibilityRole="button" label="Khảo sát tại nhà khách" disabled={busy} onPress={() => setSurveyStarted(true)} />
            </>
          )
        : null}
      {!report && role === 'worker' && isActive && surveyStarted
        ? (
            <>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: arrived }} disabled={busy} onPress={() => setArrived(!arrived)}>
                <Text>
                  {arrived ? '☑' : '☐'}
                  {' '}
                  Đã đến địa điểm khảo sát
                </Text>
              </Pressable>
              <TextInput accessibilityLabel="Hiện trạng thực tế" className={inputClass} placeholder="Mô tả hiện trạng thực tế" multiline maxLength={2000} editable={!busy} value={condition} onChangeText={setCondition} />
              <View className="flex-row flex-wrap gap-2">
                {photos.map(photo => (
                  <Pressable key={photo.publicId} accessibilityLabel="Xóa ảnh khảo sát" disabled={busy} onPress={() => setPhotos(previous => previous.filter(item => item.publicId !== photo.publicId))}>
                    <Image source={{ uri: photo.url }} style={{ width: 72, height: 72 }} contentFit="cover" />
                    <Text>Xóa ảnh</Text>
                  </Pressable>
                ))}
              </View>
              <Button accessibilityRole="button" label="Thêm ảnh khảo sát (1–5)" disabled={busy || photos.length >= 5} onPress={() => { void pickPhoto(); }} />
              <Pressable accessibilityRole="radio" accessibilityState={{ checked: !extra }} disabled={busy} onPress={() => setExtra(false)}>
                <Text>
                  {!extra ? '◉' : '○'}
                  {' '}
                  Giữ giá ban đầu
                </Text>
              </Pressable>
              <Pressable accessibilityRole="radio" accessibilityState={{ checked: extra }} disabled={busy} onPress={() => setExtra(true)}>
                <Text>
                  {extra ? '◉' : '○'}
                  {' '}
                  Đề xuất chi phí phát sinh
                </Text>
              </Pressable>
              {extra
                ? (
                    <>
                      <TextInput accessibilityLabel="Hạng mục phát sinh" className={inputClass} placeholder="Hạng mục" maxLength={200} value={itemName} editable={!busy} onChangeText={setItemName} />
                      <TextInput accessibilityLabel="Số tiền phát sinh" className={inputClass} placeholder="Số tiền VND" keyboardType="number-pad" maxLength={10} value={amountText} editable={!busy} onChangeText={setAmountText} />
                      <TextInput accessibilityLabel="Lý do phát sinh" className={inputClass} placeholder="Lý do" maxLength={2000} value={reason} editable={!busy} onChangeText={setReason} />
                    </>
                  )
                : null}
              <Button accessibilityRole="button" label="Gửi báo cáo khảo sát" disabled={!validReport || busy} onPress={() => { void submitReport(); }} />
            </>
          )
        : !report
            ? (
                <Text>
                  {order.status === 'confirmed' && order.paymentState !== 'paid'
                    ? 'Chờ khách hàng thanh toán trước khi thợ đến khảo sát.'
                    : 'Chưa có báo cáo khảo sát.'}
                </Text>
              )
            : (
                <>
                  <Text>{report.actualCondition}</Text>
                  <View className="flex-row flex-wrap gap-2">
                    {report.photos.map(photo => <Image key={photo.id} source={{ uri: photo.mediaUrl }} style={{ width: 90, height: 90 }} contentFit="cover" />)}
                  </View>
                  <Text>{report.recommendation === 'retain_price' ? 'Đề xuất giữ giá ban đầu' : 'Đề xuất chi phí phát sinh'}</Text>
                  {cost ? <Text>{`${cost.itemName}: ${formatPointsToVND(cost.amount)} — ${cost.reason}`}</Text> : null}
                  {!report.decision && !report.decisionResumedAt && isActive ? <Text>{`Hạn phản hồi: ${new Date(report.decisionDeadlineAt).toLocaleString('vi-VN')}. Nếu không phản hồi trong 30 phút, hệ thống xử lý hủy theo chính sách.`}</Text> : null}
                  {report.decision ? <Text>{report.decision === 'accept_original' ? 'Đã đồng ý giá ban đầu' : report.decision === 'accept_extra_cost' ? 'Đã đồng ý phát sinh' : 'Đã từ chối sửa chữa'}</Text> : null}
                  {canDecide && report.recommendation === 'retain_price' ? <Button accessibilityRole="button" label="Đồng ý giá ban đầu" disabled={busy} onPress={() => { void decide('accept_original'); }} /> : null}
                  {canDecide && report.recommendation === 'additional_cost' && cost ? <Button accessibilityRole="button" label="Đồng ý chi phí phát sinh" disabled={busy} onPress={() => { void decide('accept_extra_cost'); }} /> : null}
                  {canPay && cost && paymentId
                    ? (
                        <Button
                          accessibilityRole="button"
                          label={`Thanh toán phát sinh ${formatPointsToVND(cost.amount)}`}
                          disabled={busy}
                          onPress={() => {
                            void run(async () => {
                              try {
                                await verifyCurrentOrder();
                                assertOnline();
                                await PaymentApi.payExtraCostWithPoints(paymentId, cost.id);
                              }
                              finally {
                                await onRefresh();
                              }
                            });
                          }}
                        />
                      )
                    : null}
                  {cost?.paymentState === 'pending' ? <Text>Đang xác minh thanh toán phát sinh.</Text> : null}
                  {canReject
                    ? (
                        <>
                          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: rejectConfirmed }} disabled={busy} onPress={() => setRejectConfirmed(!rejectConfirmed)}>
                            <Text>
                              {rejectConfirmed ? '☑' : '☐'}
                              {' '}
                              {`Xác nhận đã khảo sát và đồng ý giữ phí khảo sát ${formatPointsToVND(order.inspectionFeeSnapshot)} khi hủy; phần còn lại được hoàn theo chính sách.`}
                            </Text>
                          </Pressable>
                          <Button accessibilityRole="button" label="Từ chối sửa chữa và hủy đơn" disabled={!rejectConfirmed || busy} onPress={() => { void decide('reject_repair'); }} />
                        </>
                      )
                    : null}
                  {isActive && !order.canStartRepair ? <Text>Đang chờ quyết định hoặc xác minh thanh toán. Chưa được thi công.</Text> : null}
                </>
              )}
      {order.inspectionFinancialStatus === 'pending' ? <Text>Đang xử lý hoàn tiền và phí khảo sát. Số tiền cuối cùng chưa được xác minh.</Text> : null}
      {order.inspectionFinancialStatus === 'completed' && breakdown
        ? (
            <>
              <Text>{`Đã thanh toán: ${formatPointsToVND(breakdown.paidAmount)}`}</Text>
              <Text>{`Đã hoàn trước đó: ${formatPointsToVND(breakdown.priorRefundAmount)}`}</Text>
              <Text>{`Hoàn tiền lần này: ${formatPointsToVND(breakdown.refundAmount)}`}</Text>
              <Text>{`Phí khảo sát: ${formatPointsToVND(breakdown.inspectionGross)}`}</Text>
              <Text>{`Phí nền tảng: ${formatPointsToVND(breakdown.platformFee)}`}</Text>
              <Text>{`Phần phí dành cho thợ: ${formatPointsToVND(breakdown.workerEarning)}`}</Text>
            </>
          )
        : null}
      {order.status === 'cancelled' && order.inspectionFinancialStatus === 'pending' && order.inspectionDisposition === 'valid_inspection_fee' && !order.inspectionAppealResolvedAt ? <Text>Phí khảo sát được giữ trong thời hạn khiếu nại; nếu có tranh chấp, chờ Admin xử lý.</Text> : null}
      {order.status === 'cancelled' && order.inspectionAppealDeadlineAt ? <Text>{`Hạn khiếu nại: ${new Date(order.inspectionAppealDeadlineAt).toLocaleString('vi-VN')}`}</Text> : null}
      {isActive || (role === 'customer' && order.status === 'cancelled' && order.inspectionDisposition === 'valid_inspection_fee' && !order.inspectionAppealResolvedAt && order.inspectionAppealDeadlineAt && Date.now() < new Date(order.inspectionAppealDeadlineAt).getTime()) ? <Button accessibilityRole="button" label="Mở tranh chấp khảo sát" variant="outline" disabled={busy} onPress={onDispute} /> : null}
      <Button accessibilityRole="button" label="Tải lại trạng thái khảo sát" variant="outline" disabled={busy} onPress={() => { void run(onRefresh); }} />
      {error ? <Text className="text-red-600">{error}</Text> : null}
    </View>
  );
}
