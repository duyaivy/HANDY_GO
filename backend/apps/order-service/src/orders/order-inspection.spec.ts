import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrdersService } from './orders.service.js';

describe('T04 inspection reports', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const worker = '22222222-2222-4222-8222-222222222222';
  const customer = '33333333-3333-4333-8333-333333333333';
  const photo = { publicId: 'images/pump', uploadReceipt: 'a'.repeat(64) };
  const dto = {
    clientReportId: 'report-1',
    arrivalConfirmed: true,
    actualCondition: ' Pump leaking ',
    photos: [photo],
    recommendation: 'retain_price' as const,
  };
  const url =
    'https://res.cloudinary.com/demo/image/upload/v123/images/pump.jpg';
  let tx: any;
  let prisma: any;
  let outbox: any;
  let media: any;
  let service: OrdersService;
  let order: any;
  let report: any;
  beforeEach(() => {
    report = null;
    order = {
      id,
      orderCode: 'ORD-1',
      workerUserId: worker,
      customerUserId: customer,
      status: 'confirmed',
      paymentState: 'paid',
      inspectionPolicyVersion: 'inspection-v1',
      inspectionFeeSnapshot: 0,
    };
    tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      order: {
        findUnique: vi.fn(async () => order),
        updateMany: vi.fn(async ({ data }) => { Object.assign(order, data); return { count: 1 }; }),
        findUniqueOrThrow: vi.fn(async () => order),
      },
      orderInspection: {
        findUnique: vi.fn(async () => report),
        create: vi.fn(
          async ({ data }) =>
            (report = { ...data, id: 'report-id', photos: [] }),
        ),
      },
      orderEvidence: {
        create: vi.fn(async ({ data }) => {
          const row = { ...data, id: 'photo-id' };
          report.photos.push(row);
          return row;
        }),
        findFirst: vi.fn().mockResolvedValue(null),
        count: vi.fn().mockResolvedValue(0),
        delete: vi.fn(),
      },
      orderStatusHistory: { create: vi.fn(async ({ data }) => data) },
      orderExtraCost: { create: vi.fn().mockResolvedValue({ id: 'extra-id' }) },
    };
    prisma = { $transaction: vi.fn(async (cb) => cb(tx)), order: tx.order, orderInspection: tx.orderInspection };
    outbox = { createEvent: vi.fn().mockResolvedValue({}) };
    media = { verifyInspectionPhoto: vi.fn().mockResolvedValue(url) };
    service = new OrdersService(
      prisma,
      outbox,
      undefined,
      undefined,
      undefined,
      media,
    );
  });

  it('saves one report, immutable evidence and 30-minute deadline in the transaction; retry does not emit again', async () => {
    const view = await service.submitInspection(id, worker, dto);
    expect(view).toMatchObject({
      reportId: 'report-id',
      actualCondition: 'Pump leaking',
      extraCostId: null,
      photos: [{ id: 'photo-id', mediaUrl: url }],
    });
    expect(view.decisionDeadlineAt.getTime() - view.submittedAt.getTime()).toBe(
      30 * 60_000,
    );
    expect(tx.orderEvidence.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: id,
        evidenceType: 'inspection',
        submittedByUserId: worker,
        mediaUrl: url,
      }),
    });
    expect(outbox.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'order.inspection.reported' }),
      tx,
    );
    expect(await service.submitInspection(id, worker, dto)).toEqual(view);
    expect(outbox.createEvent).toHaveBeenCalledTimes(1);
    await expect(
      service.submitInspection(id, worker, {
        ...dto,
        actualCondition: 'Different',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('does not open a transaction while Cloudinary is slow or failing', async () => {
    let reject!: (error: Error) => void;
    media.verifyInspectionPhoto.mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
    const pending = service.submitInspection(id, worker, dto);
    const result = expect(pending).rejects.toThrow('provider unavailable');
    await vi.waitFor(() => expect(media.verifyInspectionPhoto).toHaveBeenCalled());
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    reject(new Error('provider unavailable'));
    await result;
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(outbox.createEvent).not.toHaveBeenCalled();
  });

  it.each([
    [{ workerUserId: customer }, 403],
    [{ status: 'cancelled' }, 409],
    [{ paymentState: 'unpaid' }, 409],
    [{ inspectionPolicyVersion: null }, 409],
    [{ inspectionFeeSnapshot: null }, 409],
  ])('rechecks changed order %j under the lock', async (patch, status) => {
    media.verifyInspectionPhoto.mockImplementation(async () => {
      order = { ...order, ...patch };
      return url;
    });
    await expect(service.submitInspection(id, worker, dto)).rejects.toMatchObject({ status });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.orderInspection.create).not.toHaveBeenCalled();
    expect(tx.orderExtraCost.create).not.toHaveBeenCalled();
    expect(tx.orderEvidence.create).not.toHaveBeenCalled();
    expect(outbox.createEvent).not.toHaveBeenCalled();
  });

  it('replays a committed report without contacting an unavailable provider', async () => {
    const view = await service.submitInspection(id, worker, dto);
    media.verifyInspectionPhoto.mockRejectedValue(new Error('offline'));
    order.status = 'cancelled';
    expect(await service.submitInspection(id, worker, dto)).toEqual(view);
    expect(media.verifyInspectionPhoto).toHaveBeenCalledTimes(1);
    expect(tx.orderInspection.create).toHaveBeenCalledTimes(1);
    expect(outbox.createEvent).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('rechecks a concurrently submitted report (conflict=%s)', async (conflict) => {
    let finish!: (value: string) => void;
    media.verifyInspectionPhoto.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const request = { ...dto, recommendation: 'additional_cost' as const, extraCost: { itemName: 'Valve', amount: 50000, reason: 'Broken valve' } };
    const pending = service.submitInspection(id, worker, request);
    const outcome = conflict ? expect(pending).rejects.toMatchObject({ status: 409 }) : pending;
    await vi.waitFor(() => expect(media.verifyInspectionPhoto).toHaveBeenCalledTimes(1));
    const view = await service.submitInspection(id, worker, conflict ? { ...request, clientReportId: 'other' } : request);
    finish(url);
    if (conflict) await outcome;
    else expect(await outcome).toEqual(view);
    expect(tx.orderInspection.create).toHaveBeenCalledTimes(1);
    expect(tx.orderEvidence.create).toHaveBeenCalledTimes(1);
    expect(tx.orderExtraCost.create).toHaveBeenCalledTimes(1);
    expect(outbox.createEvent).toHaveBeenCalledTimes(1);
  });

  it('rejects another actor without any write or media verification', async () => {
    await expect(
      service.submitInspection(id, customer, dto),
    ).rejects.toMatchObject({ status: 403 });
    expect(media.verifyInspectionPhoto).not.toHaveBeenCalled();
    expect(tx.orderInspection.create).not.toHaveBeenCalled();
  });

  it.each([
    { actualCondition: '   ' },
    { arrivalConfirmed: false },
    { photos: [] },
    { recommendation: 'additional_cost' },
    { photos: [photo, photo] },
  ])('rejects invalid report %j atomically', async (patch) => {
    await expect(
      service.submitInspection(id, worker, { ...dto, ...patch } as any),
    ).rejects.toMatchObject({ status: 400 });
    expect(tx.orderInspection.create).not.toHaveBeenCalled();
    expect(tx.orderEvidence.create).not.toHaveBeenCalled();
    expect(tx.orderExtraCost.create).not.toHaveBeenCalled();
  });

  it('rejects invalid or foreign receipt before writing', async () => {
    media.verifyInspectionPhoto.mockResolvedValue(null);
    await expect(
      service.submitInspection(id, worker, dto),
    ).rejects.toMatchObject({ status: 400 });
    expect(tx.orderInspection.create).not.toHaveBeenCalled();
  });

  it.each([
    { paymentState: 'unpaid' },
    { status: 'created' },
    { inspectionPolicyVersion: null },
  ])('blocks ineligible order %j', async (patch) => {
    Object.assign(order, patch);
    await expect(
      service.submitInspection(id, worker, dto),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.orderInspection.create).not.toHaveBeenCalled();
  });

  it('links a pending extra cost without approving or charging it', async () => {
    const view = await service.submitInspection(id, worker, {
      ...dto,
      recommendation: 'additional_cost',
      extraCost: {
        itemName: 'New valve',
        amount: 50000,
        reason: 'Broken part',
      },
    });
    expect(view.extraCostId).toBe('extra-id');
    expect(tx.orderExtraCost.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: id,
        status: 'pending_approval',
        paymentState: 'unpaid',
      }),
    });
  });

  it('blocks start without any report', async () => {
    await expect(service.start(id, worker)).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'INSPECTION_APPROVAL_REQUIRED',
      }),
    });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('does not count an inspection photo as proof of completed repair', async () => {
    await service.submitInspection(id, worker, dto);
    order.status = 'in_progress';
    await expect(service.finish(id, worker)).rejects.toMatchObject({
      status: 400,
    });
    expect(tx.orderEvidence.count).toHaveBeenCalledWith({
      where: { orderId: id, evidenceType: 'work' },
    });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('blocks start even with a report until decisions are implemented', async () => {
    await service.submitInspection(id, worker, dto);
    await expect(service.start(id, worker)).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'INSPECTION_APPROVAL_REQUIRED',
      }),
    });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });
  it('does not expose receipt or fingerprint in detail; participant and Admin only', async () => {
    await service.submitInspection(id, worker, dto);
    order = { ...order, inspection: report, agreedPrice: 300000 };
    await expect(service.findById(id, 'stranger')).rejects.toMatchObject({
      status: 403,
    });
    for (const [actor, roles] of [
      [customer, []],
      [worker, []],
      ['admin', ['Admin']],
    ] as const) {
      const view = await service.findById(id, actor, [...roles]);
      expect(view.inspection).toMatchObject({
        reportId: 'report-id',
        photos: [{ id: 'photo-id', mediaUrl: url }],
      });
      expect(JSON.stringify(view.inspection)).not.toContain(
        photo.uploadReceipt,
      );
      expect(view.inspection).not.toHaveProperty('reportFingerprint');
    }
  });

  it('does not permit repair evidence deletion or reuse of inspection photos', async () => {
    await service.submitInspection(id, worker, dto);
    order.status = 'in_progress';
    await expect(
      service.addEvidence(id, worker, {
        mediaType: 'image',
        mediaUrl: url.replace('v123', 'v456'),
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.deleteEvidence(id, 'photo-id', worker),
    ).rejects.toMatchObject({ status: 404 });
    expect(tx.orderEvidence.findFirst).toHaveBeenCalledWith({
      where: { id: 'photo-id', orderId: id, evidenceType: 'work' },
    });
    expect(tx.orderEvidence.delete).not.toHaveBeenCalled();
  });

  it('prevents the generic cancellation path from bypassing inspection financial disposition', async () => {
    await service.submitInspection(id, worker, dto);
    await expect(
      service.cancel(id, worker, { reason: 'stop' }),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'INSPECTION_RESOLUTION_REQUIRED',
      }),
    });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });
  it('cancels before a valid report with no fee and rejects cancellation while payment is pending', async () => {
    order.paymentState = 'pending';
    await expect(service.cancel(id, customer, { reason: 'stop' })).rejects.toMatchObject({ status: 409 });
    order.paymentState = 'paid';
    await service.cancel(id, customer, { reason: 'stop' });
    expect(order).toMatchObject({ status: 'cancelled', inspectionDisposition: 'no_inspection_fee' });
    expect(outbox.createEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'order.cancelled', payload: expect.objectContaining({ inspectionDisposition: 'no_inspection_fee' }) }), tx);
  });

});
