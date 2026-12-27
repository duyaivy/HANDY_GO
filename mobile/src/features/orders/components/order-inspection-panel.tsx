import type { InspectionDecision, InspectionPhoto, Order, SubmitInspectionPayload } from '../types/order.types';
import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox, Radio } from '@/components/ui/checkbox';
import { CloseIcon } from '@/components/ui/icons/handy-icons';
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

const labelClass = 'mb-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300';
const inputClass = 'rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white';
const textareaClass = 'min-h-[88px] rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white';
const placeholderColor = '#9CA3AF';
const optionRowBase = 'rounded-xl border px-3 py-2.5';
const optionRowActive = 'border-primary/70 bg-primary-50/70 dark:border-primary/50 dark:bg-primary-900/20';
const optionRowIdle = 'border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800/40';
const primaryButtonClass = 'my-0 h-11 rounded-xl';
const secondaryButtonClass = 'my-0 h-10 rounded-xl border-neutral-200 bg-white active:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900';
const secondaryButtonTextClass = 'text-xs font-semibold text-neutral-700 dark:text-neutral-200';

export function OrderInspectionPanel({ order, role, paymentId, onRefresh, onDispute, verifyCurrentOrder, assertOnline }: Props) {
  const [condition, setCondition] = useState('');
  const [arrived, setArrived] = useState(false);
  const [surveyStarted, setSurveyStarted] = useState(false);
  const [extra, setExtra] = useState(false);
  const [itemName, setItemName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState<(InspectionPhoto & { url: string })[]>([]);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number } | null>(null);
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
  const pickPhoto = (source: 'camera' | 'library') => run(async () => {
    const remainingSlots = Math.max(0, 5 - photos.length);
    if (remainingSlots <= 0)
      return;
    await verifyCurrentOrder();
    assertOnline();
    if (source === 'camera') {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted')
        throw new Error('Vui lòng cấp quyền truy cập Máy ảnh để chụp ảnh khảo sát.');
    }
    else {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted')
        throw new Error('Vui lòng cấp quyền truy cập Thư viện ảnh để chọn ảnh khảo sát.');
    }
    const picked = source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8, allowsEditing: false })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: remainingSlots, quality: 0.8 });
    if (picked.canceled || !picked.assets?.length)
      return;
    const assets = picked.assets.slice(0, remainingSlots);
    for (const asset of assets) {
      await verifyCurrentOrder();
      assertOnline();
      const result = await OrdersApi.uploadImageDetailed(asset.uri, 'inspection_photo');
      assertOnline();
      if (!result.publicId || !result.uploadReceipt)
        throw new Error('Ảnh chưa được xác minh. Vui lòng tải lại.');
      const photo = { publicId: result.publicId, uploadReceipt: result.uploadReceipt, url: result.url };
      setPhotos(previous => previous.length >= 5 || previous.some(item => item.publicId === photo.publicId) ? previous : [...previous, photo]);
    }
  });
  const handleAddPhotoPress = () => {
    if (busy || photos.length >= 5)
      return;
    Alert.alert(
      'Thêm ảnh khảo sát',
      'Chụp ảnh trực tiếp hiện trạng hoặc chọn ảnh từ thư viện:',
      [
        { text: 'Chụp ảnh trực tiếp', onPress: () => { void pickPhoto('camera'); } },
        { text: 'Chọn từ thư viện ảnh', onPress: () => { void pickPhoto('library'); } },
        { text: 'Hủy', style: 'cancel' },
      ],
    );
  };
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
  const awaitingExtraPayment = report?.decision === 'accept_extra_cost' && Boolean(cost)
    && (cost?.paymentState === 'unpaid' || cost?.paymentState === 'failed' || cost?.paymentState === 'pending');
  const statusBadge = order.status === 'cancelled'
    ? { label: 'Đã hủy', container: 'bg-rose-50 dark:bg-rose-950/40', text: 'text-rose-700 dark:text-rose-300' }
    : report?.decision === 'reject_repair'
      ? { label: 'Đã từ chối', container: 'bg-rose-50 dark:bg-rose-950/40', text: 'text-rose-700 dark:text-rose-300' }
      : awaitingExtraPayment
        ? { label: 'Chờ trả phát sinh', container: 'bg-amber-50 dark:bg-amber-950/40', text: 'text-amber-700 dark:text-amber-300' }
        : report?.decision
          ? { label: 'Đã xác nhận', container: 'bg-emerald-50 dark:bg-emerald-950/40', text: 'text-emerald-700 dark:text-emerald-300' }
          : report
            ? { label: 'Chờ phản hồi', container: 'bg-amber-50 dark:bg-amber-950/40', text: 'text-amber-700 dark:text-amber-300' }
            : order.status === 'confirmed' && order.paymentState !== 'paid'
              ? { label: 'Chờ thanh toán', container: 'bg-neutral-100 dark:bg-neutral-800', text: 'text-neutral-600 dark:text-neutral-300' }
              : isActive
                ? { label: 'Cần khảo sát', container: 'bg-blue-50 dark:bg-blue-950/40', text: 'text-blue-700 dark:text-blue-300' }
                : null;
  const showDisputeButton = (isActive && (role === 'customer' || Boolean(report)))
    || (role === 'customer' && order.status === 'cancelled' && order.inspectionDisposition === 'valid_inspection_fee' && !order.inspectionAppealResolvedAt && order.inspectionAppealDeadlineAt && Date.now() < new Date(order.inspectionAppealDeadlineAt).getTime());

  return (
    <Card testID="inspection-panel" className="my-3 gap-3.5 border border-neutral-200 shadow-xs dark:border-neutral-800">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="flex-1 text-sm font-bold text-neutral-900 dark:text-white">
          Khảo sát trước thi công
        </Text>
        {statusBadge
          ? (
              <View className={`rounded-full px-2.5 py-0.5 ${statusBadge.container}`}>
                <Text className={`text-[11px] font-semibold ${statusBadge.text}`}>
                  {statusBadge.label}
                </Text>
              </View>
            )
          : null}
      </View>

      <View className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 dark:border-amber-900/60 dark:bg-amber-950/30">
        <Text className="text-xs font-semibold text-amber-900 dark:text-amber-200">
          {`Phí khảo sát đã gồm trong báo giá: ${formatPointsToVND(order.inspectionFeeSnapshot)}`}
        </Text>
      </View>

      {!report && role === 'worker' && isActive && !surveyStarted
        ? (
            <View className="gap-3">
              <Text className="text-xs/5 text-neutral-600 dark:text-neutral-300">
                Khách hàng đã thanh toán. Khi đến nhà khách, nhấn khảo sát, ghi nhận hiện trạng và gửi đề xuất giữ giá hoặc tăng giá để khách xác nhận.
              </Text>
              <Button
                accessibilityRole="button"
                variant="primary"
                className={primaryButtonClass}
                textClassName="text-sm font-bold"
                label="Tiến hành khảo sát"
                disabled={busy}
                onPress={() => setSurveyStarted(true)}
              />
            </View>
          )
        : null}

      {!report && role === 'worker' && isActive && surveyStarted
        ? (
            <View className="gap-3.5">
              <View className={`${optionRowBase} ${arrived ? optionRowActive : optionRowIdle}`}>
                <Checkbox
                  checked={arrived}
                  disabled={busy}
                  accessibilityLabel="Đã đến địa điểm khảo sát"
                  label="Đã đến địa điểm khảo sát"
                  onChange={setArrived}
                />
              </View>

              <View>
                <Text className={labelClass}>Hiện trạng thực tế</Text>
                <TextInput
                  accessibilityLabel="Hiện trạng thực tế"
                  className={textareaClass}
                  placeholder="Mô tả hiện trạng thực tế..."
                  placeholderTextColor={placeholderColor}
                  textAlignVertical="top"
                  multiline
                  numberOfLines={3}
                  maxLength={2000}
                  editable={!busy}
                  value={condition}
                  onChangeText={setCondition}
                />
              </View>

              <View className="gap-2">
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {`Ảnh khảo sát (${photos.length}/5)`}
                  </Text>
                  {photos.length > 0
                    ? (
                        <Button
                          accessibilityRole="button"
                          variant="outline"
                          size="sm"
                          label="Thêm ảnh khảo sát (1–5)"
                          disabled={busy || photos.length >= 5}
                          className={`my-0 h-8 rounded-xl px-3 ${
                            busy || photos.length >= 5
                              ? 'border-neutral-300 opacity-60'
                              : 'border-primary bg-primary-50/60 dark:bg-primary-900/20'
                          }`}
                          textClassName={`text-xs font-bold ${
                            busy || photos.length >= 5 ? 'text-neutral-400' : 'text-primary-700 dark:text-primary-300'
                          }`}
                          onPress={handleAddPhotoPress}
                        />
                      )
                    : null}
                </View>

                {photos.length === 0
                  ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={handleAddPhotoPress}
                        className="items-center justify-center rounded-2xl border-2 border-dashed border-neutral-300 bg-neutral-50/60 px-3 py-5 active:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800/40 dark:active:bg-neutral-800/70"
                      >
                        <Text className="text-2xl">📸</Text>
                        <Text className="mt-1 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                          Thêm ảnh khảo sát (1–5)
                        </Text>
                        <Text className="mt-0.5 text-[11px] text-neutral-400">
                          Chạm để chụp ảnh trực tiếp hoặc chọn từ thư viện
                        </Text>
                      </Pressable>
                    )
                  : (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                        {photos.map((photo, index) => (
                          <View
                            key={photo.publicId}
                            className="relative size-24 overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800"
                          >
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Xem ảnh khảo sát ${index + 1}`}
                              disabled={busy}
                              onPress={() => setLightbox({ urls: photos.map(item => item.url), index })}
                              className="size-full active:opacity-80"
                            >
                              {failedImages[photo.url]
                                ? (
                                    <View className="size-full items-center justify-center px-1">
                                      <Text className="text-center text-[10px] font-medium text-neutral-500">Lỗi tải ảnh</Text>
                                    </View>
                                  )
                                : (
                                    <Image
                                      source={{ uri: photo.url }}
                                      className="size-full"
                                      resizeMode="cover"
                                      onError={() => setFailedImages(previous => ({ ...previous, [photo.url]: true }))}
                                    />
                                  )}
                            </Pressable>
                            <View className="pointer-events-none absolute top-1 left-1 size-5 items-center justify-center rounded-full bg-emerald-500">
                              <Text className="text-[10px] font-bold text-white">✓</Text>
                            </View>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Xóa ảnh khảo sát"
                              disabled={busy}
                              onPress={() => setPhotos(previous => previous.filter(item => item.publicId !== photo.publicId))}
                              className="absolute inset-x-0 bottom-0 items-center bg-black/65 py-1 active:bg-black/80"
                            >
                              <Text className="text-[10px] font-semibold text-white">Xóa ảnh</Text>
                            </Pressable>
                          </View>
                        ))}
                      </ScrollView>
                    )}
              </View>

              <View className="gap-2">
                <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Đề xuất phương án
                </Text>
                <View className={`${optionRowBase} ${!extra ? optionRowActive : optionRowIdle}`}>
                  <Radio
                    checked={!extra}
                    disabled={busy}
                    accessibilityLabel="Giữ giá ban đầu"
                    label="Giữ giá ban đầu"
                    onChange={() => setExtra(false)}
                  />
                </View>
                <View className={`${optionRowBase} ${extra ? optionRowActive : optionRowIdle}`}>
                  <Radio
                    checked={extra}
                    disabled={busy}
                    accessibilityLabel="Đề xuất chi phí phát sinh"
                    label="Đề xuất chi phí phát sinh"
                    onChange={() => setExtra(true)}
                  />
                </View>
              </View>

              {extra
                ? (
                    <View className="gap-3 rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 dark:border-neutral-700 dark:bg-neutral-800/40">
                      <View>
                        <Text className={labelClass}>Hạng mục phát sinh</Text>
                        <TextInput
                          accessibilityLabel="Hạng mục phát sinh"
                          className={`${inputClass} bg-white dark:bg-neutral-900`}
                          placeholder="Ví dụ: Thay tụ điện"
                          placeholderTextColor={placeholderColor}
                          maxLength={200}
                          value={itemName}
                          editable={!busy}
                          onChangeText={setItemName}
                        />
                      </View>
                      <View>
                        <Text className={labelClass}>Số tiền phát sinh (VND)</Text>
                        <TextInput
                          accessibilityLabel="Số tiền phát sinh"
                          className={`${inputClass} bg-white dark:bg-neutral-900`}
                          placeholder="Ví dụ: 150000"
                          placeholderTextColor={placeholderColor}
                          keyboardType="number-pad"
                          maxLength={10}
                          value={amountText}
                          editable={!busy}
                          onChangeText={setAmountText}
                        />
                      </View>
                      <View>
                        <Text className={labelClass}>Lý do phát sinh</Text>
                        <TextInput
                          accessibilityLabel="Lý do phát sinh"
                          className={`${textareaClass} min-h-[72px] bg-white dark:bg-neutral-900`}
                          placeholder="Giải thích lý do cần phát sinh chi phí..."
                          placeholderTextColor={placeholderColor}
                          textAlignVertical="top"
                          multiline
                          maxLength={2000}
                          value={reason}
                          editable={!busy}
                          onChangeText={setReason}
                        />
                      </View>
                    </View>
                  )
                : null}

              <Button
                accessibilityRole="button"
                variant="primary"
                className={primaryButtonClass}
                textClassName="text-sm font-bold"
                label="Gửi báo cáo khảo sát"
                disabled={!validReport || busy}
                onPress={() => { void submitReport(); }}
              />
            </View>
          )
        : !report
            ? (role === 'worker' && isActive
                ? null
                : (
                    <Text className="text-xs/5 text-neutral-600 dark:text-neutral-300">
                      {order.status === 'confirmed' && order.paymentState !== 'paid'
                        ? 'Chờ khách hàng thanh toán trước khi thợ đến khảo sát.'
                        : 'Chưa có báo cáo khảo sát.'}
                    </Text>
                  ))
            : (
                <View className="gap-3">
                  <View className="rounded-xl bg-neutral-50 p-3 dark:bg-neutral-800/70">
                    <Text className="mb-1 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Hiện trạng thực tế
                    </Text>
                    <Text className="text-xs/5 text-neutral-800 dark:text-neutral-100">
                      {report.actualCondition}
                    </Text>
                  </View>

                  {report.photos.length > 0
                    ? (
                        <View className="gap-2">
                          <Text className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                            {`Ảnh khảo sát (${report.photos.length}) • Chạm để phóng to`}
                          </Text>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                            {report.photos.map((photo, index) => (
                              <Pressable
                                key={photo.id}
                                accessibilityRole="button"
                                accessibilityLabel={`Xem ảnh khảo sát ${index + 1}`}
                                onPress={() => setLightbox({ urls: report.photos.map(item => item.mediaUrl), index })}
                                className="size-24 overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 active:opacity-80 dark:border-neutral-700 dark:bg-neutral-800"
                              >
                                {failedImages[photo.mediaUrl]
                                  ? (
                                      <View className="size-full items-center justify-center px-1">
                                        <Text className="text-center text-[10px] font-medium text-neutral-500">Lỗi tải ảnh</Text>
                                      </View>
                                    )
                                  : (
                                      <Image
                                        source={{ uri: photo.mediaUrl }}
                                        className="size-full"
                                        resizeMode="cover"
                                        onError={() => setFailedImages(previous => ({ ...previous, [photo.mediaUrl]: true }))}
                                      />
                                    )}
                              </Pressable>
                            ))}
                          </ScrollView>
                        </View>
                      )
                    : null}

                  <View className="rounded-xl border border-neutral-200 bg-white px-3 py-2.5 dark:border-neutral-700 dark:bg-neutral-800/40">
                    <Text className="mb-0.5 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Đề xuất của thợ
                    </Text>
                    <Text className="text-xs font-bold text-neutral-900 dark:text-white">
                      {report.recommendation === 'retain_price' ? 'Đề xuất giữ giá ban đầu' : 'Đề xuất chi phí phát sinh'}
                    </Text>
                    {cost
                      ? (
                          <Text className="mt-1 text-xs/5 text-neutral-700 dark:text-neutral-300">
                            {`${cost.itemName}: `}
                            <Text className="text-xs font-bold text-primary-700 dark:text-primary-300">{formatPointsToVND(cost.amount)}</Text>
                            {` — ${cost.reason}`}
                          </Text>
                        )
                      : null}
                  </View>

                  {!report.decision && !report.decisionResumedAt && isActive
                    ? (
                        <Text className="text-xs/5 text-amber-800 dark:text-amber-300">
                          {`Hạn phản hồi: ${new Date(report.decisionDeadlineAt).toLocaleString('vi-VN')}. Nếu không phản hồi trong 30 phút, hệ thống xử lý hủy theo chính sách.`}
                        </Text>
                      )
                    : null}

                  {report.decision
                    ? (
                        <View className="rounded-xl bg-neutral-50 px-3 py-2 dark:bg-neutral-800">
                          <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                            {report.decision === 'accept_original'
                              ? 'Đã đồng ý giá ban đầu'
                              : report.decision === 'accept_extra_cost'
                                ? 'Đã đồng ý phát sinh'
                                : 'Đã từ chối sửa chữa'}
                          </Text>
                        </View>
                      )
                    : null}

                  {canDecide && report.recommendation === 'retain_price'
                    ? (
                        <Button
                          accessibilityRole="button"
                          variant="primary"
                          className={primaryButtonClass}
                          textClassName="text-sm font-bold"
                          label="Đồng ý giá ban đầu"
                          disabled={busy}
                          onPress={() => { void decide('accept_original'); }}
                        />
                      )
                    : null}

                  {canDecide && report.recommendation === 'additional_cost' && cost
                    ? (
                        <Button
                          accessibilityRole="button"
                          variant="primary"
                          className={primaryButtonClass}
                          textClassName="text-sm font-bold"
                          label="Đồng ý chi phí phát sinh"
                          disabled={busy}
                          onPress={() => { void decide('accept_extra_cost'); }}
                        />
                      )
                    : null}

                  {canPay && cost && paymentId
                    ? (
                        <Button
                          accessibilityRole="button"
                          variant="primary"
                          className={primaryButtonClass}
                          textClassName="text-sm font-bold"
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

                  {cost?.paymentState === 'pending'
                    ? <Text className="text-xs font-medium text-amber-800 dark:text-amber-300">Đang xác minh thanh toán phát sinh.</Text>
                    : null}

                  {canReject
                    ? (
                        <View className="gap-2.5 rounded-xl border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-900/60 dark:bg-rose-950/20">
                          <Checkbox.Root
                            checked={rejectConfirmed}
                            disabled={busy}
                            accessibilityLabel="Xác nhận đã khảo sát và đồng ý giữ phí khảo sát khi hủy"
                            className="items-start"
                            onChange={setRejectConfirmed}
                          >
                            <View className="mt-0.5">
                              <Checkbox.Icon checked={rejectConfirmed} />
                            </View>
                            <Text className="flex-1 pl-2.5 text-xs/5 text-neutral-700 dark:text-neutral-300">
                              {`Xác nhận đã khảo sát và đồng ý giữ phí khảo sát ${formatPointsToVND(order.inspectionFeeSnapshot)} khi hủy; phần còn lại được hoàn theo chính sách.`}
                            </Text>
                          </Checkbox.Root>
                          <Button
                            accessibilityRole="button"
                            variant="destructive"
                            className={primaryButtonClass}
                            textClassName="text-sm font-bold"
                            label="Từ chối sửa chữa và hủy đơn"
                            disabled={!rejectConfirmed || busy}
                            onPress={() => { void decide('reject_repair'); }}
                          />
                        </View>
                      )
                    : null}

                  {isActive && !order.canStartRepair
                    ? <Text className="text-xs/5 text-neutral-500 dark:text-neutral-400">Đang chờ quyết định hoặc xác minh thanh toán. Chưa được thi công.</Text>
                    : null}
                </View>
              )}

      {order.inspectionFinancialStatus === 'pending'
        ? (
            <Text className="rounded-xl bg-amber-50 px-3 py-2 text-xs/5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              Đang xử lý hoàn tiền và phí khảo sát. Số tiền cuối cùng chưa được xác minh.
            </Text>
          )
        : null}

      {order.inspectionFinancialStatus === 'completed' && breakdown
        ? (
            <View className="gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-700 dark:bg-neutral-800/60">
              <View className="flex-row items-center justify-between">
                <Text className="text-xs text-neutral-500">Đã thanh toán</Text>
                <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">{formatPointsToVND(breakdown.paidAmount)}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-xs text-neutral-500">Đã hoàn trước đó</Text>
                <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">{formatPointsToVND(breakdown.priorRefundAmount)}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-xs text-neutral-500">Hoàn tiền lần này</Text>
                <Text className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{formatPointsToVND(breakdown.refundAmount)}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-xs text-neutral-500">Phí khảo sát</Text>
                <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">{formatPointsToVND(breakdown.inspectionGross)}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-xs text-neutral-500">Phí nền tảng</Text>
                <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">{formatPointsToVND(breakdown.platformFee)}</Text>
              </View>
              <View className="flex-row items-center justify-between border-t border-neutral-200 pt-1.5 dark:border-neutral-700">
                <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">Phần phí dành cho thợ</Text>
                <Text className="text-xs font-bold text-primary-700 dark:text-primary-300">{formatPointsToVND(breakdown.workerEarning)}</Text>
              </View>
            </View>
          )
        : null}

      {order.status === 'cancelled' && order.inspectionFinancialStatus === 'pending' && order.inspectionDisposition === 'valid_inspection_fee' && !order.inspectionAppealResolvedAt
        ? (
            <Text className="text-xs/5 text-neutral-600 dark:text-neutral-300">
              Phí khảo sát được giữ trong thời hạn khiếu nại; nếu có tranh chấp, chờ Admin xử lý.
            </Text>
          )
        : null}

      {order.status === 'cancelled' && order.inspectionAppealDeadlineAt
        ? (
            <Text className="text-xs text-neutral-500 dark:text-neutral-400">
              {`Hạn khiếu nại: ${new Date(order.inspectionAppealDeadlineAt).toLocaleString('vi-VN')}`}
            </Text>
          )
        : null}

      <View className="gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
        {showDisputeButton
          ? (
              <Button
                accessibilityRole="button"
                label="Mở tranh chấp khảo sát"
                variant="outline"
                disabled={busy}
                className="my-0 h-10 rounded-xl border-rose-200 bg-white active:bg-rose-50 dark:border-rose-900/60 dark:bg-neutral-900"
                textClassName="text-xs font-semibold text-rose-600 dark:text-rose-400"
                onPress={onDispute}
              />
            )
          : null}
        <Button
          accessibilityRole="button"
          label="Tải lại trạng thái khảo sát"
          variant="outline"
          disabled={busy}
          className={secondaryButtonClass}
          textClassName={secondaryButtonTextClass}
          onPress={() => { void run(onRefresh); }}
        />
      </View>

      {error ? <Text className="text-xs font-medium text-red-600 dark:text-red-400">{error}</Text> : null}

      {lightbox && lightbox.urls[lightbox.index]
        ? (
            <Modal
              visible
              transparent
              animationType="fade"
              onRequestClose={() => setLightbox(null)}
            >
              <View className="flex-1 items-center justify-center bg-black/95 p-4">
                <View className="absolute inset-x-4 top-12 z-10 flex-row items-center justify-between">
                  <Text className="text-sm font-bold text-white">
                    {`Ảnh ${lightbox.index + 1} / ${lightbox.urls.length}`}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Đóng xem ảnh"
                    onPress={() => setLightbox(null)}
                    className="size-10 items-center justify-center rounded-full bg-white/20 active:bg-white/40"
                  >
                    <CloseIcon size={20} color="#FFFFFF" />
                  </Pressable>
                </View>

                <View className="h-4/5 w-full items-center justify-center">
                  {failedImages[lightbox.urls[lightbox.index]]
                    ? (
                        <Text className="text-sm font-medium text-neutral-300">
                          Không thể tải ảnh khảo sát.
                        </Text>
                      )
                    : (
                        <Image
                          source={{ uri: lightbox.urls[lightbox.index] }}
                          className="size-full"
                          resizeMode="contain"
                          onError={() => {
                            const url = lightbox.urls[lightbox.index];
                            setFailedImages(previous => ({ ...previous, [url]: true }));
                          }}
                        />
                      )}
                </View>
              </View>
            </Modal>
          )
        : null}
    </Card>
  );
}
