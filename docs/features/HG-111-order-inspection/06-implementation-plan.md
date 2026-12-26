# HG-111 Order Inspection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Dùng phương thức đã được giao và quyền của phiên đang chạy.

**Goal:** Bắt buộc kiểm tra trước sửa, bảo toàn giá đã chốt và hoàn/giải ngân đúng khi khách dừng sau kiểm tra hợp lệ.

**Architecture:** Inspection là luồng con trong confirmed. Order sở hữu snapshot, biên bản và quyết định, Payment điều phối hoàn rồi giải ngân từ Wallet escrow bằng cơ chế phục hồi hiện hành.

**Tech Stack:** NestJS, TypeScript, Prisma/PostgreSQL, RabbitMQ, Outbox, React Native/Expo, Next.js, Vitest, Jest.

**Spec:** [02-architecture-design.md](02-architecture-design.md), [00-business-requirements.md](00-business-requirements.md) và [03-business-decisions.md](03-business-decisions.md). Contract canonical ở [04-api-event-contracts.md](04-api-event-contracts.md). Các lựa chọn phụ thuộc BD là đề xuất cho đến khi được duyệt.

## Global Constraints

- Chỉ bắt đầu code khi chủ feature duyệt triển khai. Chốt BD liên quan trước khi sửa nhánh bị ảnh hưởng. Giữ activation production tắt qua T14 cho đến khi có phê duyệt vận hành. Chỉ bật trên stack test hoặc staging trong bài kiểm thử được phép.
- Dùng SOA, database riêng, API và event hiện tại. Không query database chéo service, thêm microservice hay hardcode phí. Dòng tiền tính từ snapshot và ledger, quyền luôn do backend kiểm tra.
- Legacy order có snapshot null. Giữ wire format cũ khi rollout. Không tạo bút toán, retry, claim hoặc tự giải phóng reservation khi Wallet outcome chưa rõ.
- Mỗi task ghi RED/GREEN, cập nhật tracker/handoff sau task, commit và milestone. Dùng Conventional Commits khi được phép. Không tự động push/merge/deploy.
- Đường dẫn dự kiến dưới repository root. Các tệp migration dạng `<timestamp>_name/migration.sql` lấy timestamp lúc thực hiện theo Prisma, ghi path thực vào tracker. Các lệnh chạy từ thư mục ghi trong từng task, dùng môi trường cô lập.
- Họ task T01–T10 là 10 task triển khai, T11–T14 là 4 task tích hợp, hồi quy, review và release. Các task có thể kết hợp trong PR khi cần giữ contract tài chính đồng bộ.

## Review Focus

1. Đổi fee khi accept, sau accept và giữa mở checkout/debit. T03 kiểm phí sai, mất acknowledgement, giá không bị sửa.
2. Dùng route Extra Cost thường hoặc gọi start song song callback để bỏ qua phụ phí inspection. T05 kiểm đúng extraCostId/attempt và branch preload.
3. Hủy trong lúc debit phụ phí chưa rõ kết quả. T06/T07 kiểm reservation và tiền đến muộn.
4. Refund đã ghi Wallet nhưng response mất, refund và settlement đồng thời. T08/T11 kiểm operation ID và escrow.
5. Legacy, consumer cũ, field null, 0 và thiếu trường khi rollout. T02/T10/T12 kiểm compatibility và bật tính năng sau khi đủ điều kiện.

---

### Task 1: T01 — Catalog fee
**Objective và dependencies:** BR-01. Duyệt triển khai, BD-08 cho lifecycle cấu hình.

**Files:** Sửa `backend/apps/catalog-service/prisma/schema.prisma`, `backend/apps/catalog-service/src/services/services.service.ts`, `backend/apps/catalog-service/src/services/dto/create-service.dto.ts`, `backend/apps/catalog-service/src/services/dto/update-service.dto.ts`, `backend/apps/catalog-service/src/services/dto/service-response.dto.ts`, `backend/apps/catalog-service/src/services/dashboard-services.controller.ts`, `backend/apps/catalog-service/src/services/services.service.spec.ts`. Tạo `backend/apps/catalog-service/prisma/migrations/<timestamp>_add_service_inspection_fee/migration.sql`.

**Interfaces:** DTO write `inspectionFee?: number`, pricing/public read `inspectionFee: string | null`, Catalog owner only.

- [x] Thêm test create/update cho phí 0, phí sai, PATCH không gửi phí, xung đột cập nhật và quyền Admin.
- [x] Chạy RED suite Catalog. Xem [tracker](09-progress-tracker.md) để biết lệnh Vitest tương đương và kết quả.
- [x] Thêm trường, SQL check, write validation, consistent read, cache invalidation và giá internal đọc trực tiếp. Giữ permission cũ.
- [x] Chạy GREEN Catalog và migration/status Catalog tại DB test. Xác minh phí 0 và hàng legacy null, ghi tracker/handoff.

**Acceptance:** Admin cấu hình và đọc lại được phí, client cũ giữ hành vi. **Commit:** `feat(catalog): configure service inspection fees`.

### Task 2: T02 — Effective bidding floor
**Objective và dependencies:** BR-02, T01, BD-07–09.

**Files:** Sửa `backend/apps/order-service/prisma/schema.prisma`, `backend/apps/order-service/src/service-requests/services/catalog-pricing.client.ts`, `backend/apps/order-service/src/service-requests/service-requests.service.ts`, `backend/apps/order-service/src/service-requests/dto/service-request-response.dto.ts`, `backend/apps/order-service/src/internal/internal-order.service.ts`, `backend/apps/order-service/src/internal/dto/bidding-eligibility-response.dto.ts`, `backend/apps/order-service/src/booking-proposals/booking-proposals.service.ts`, `backend/apps/bidding-service/src/bids/services/request-eligibility-verifier.service.ts`, `backend/apps/bidding-service/src/bids/bids.service.ts`, và `backend/apps/bidding-service/src/bids/bids.service.spec.ts`. Tạo `backend/apps/order-service/prisma/migrations/<timestamp>_add_request_inspection_policy/migration.sql`.

**Interfaces:** Tiêu thụ pricing T01. Eligibility trả marker và effective minimum theo 04. CatalogPricingClient đọc `getServicePricing(serviceId)` và chuyển phí từ chuỗi Catalog sang số VND đã xác thực cho eligibility. Dùng `ORDER_INSPECTION_ENABLED=true` để bật publish trên stack test. Giữ cấu hình production tắt theo BD-08 cho đến khi được phép phát hành. Các test bật policy trong môi trường cô lập.

- [x] Kiểm TC08–09, TC19 tại phạm vi bid/revise và proposal, gồm recommendation, fee 0, legacy, pricing thiếu và publish draft cũ. Phần accept Order thuộc T03.
- [x] Chạy RED Bidding và Order theo phạm vi trên bằng Vitest đã cài. Xem tracker.
- [x] Ghi marker lúc publish, lấy floor bằng `max` ở read phục vụ bid/proposal, phân biệt null/0 và fail closed khi pricing lỗi. Giữ sàn snapshot gốc và check deadline hiện hành.
- [x] Chạy lại command và migration/status Order trên DB test. GREEN: dưới sàn bị chặn, bằng sàn được phép nếu các guard khác đạt. Ghi tracker/handoff.

**Acceptance:** Hai hướng báo giá, revision và cả proposal dùng cùng quy tắc backend. **Commit:** `feat(bidding): enforce inspection fee floors`.

### Task 3: T03 — Finalization and checkout acknowledgement
**Objective và dependencies:** BR-03, T02, BD-07–09.

**Files:** Sửa `backend/apps/order-service/prisma/schema.prisma`, `backend/apps/order-service/src/orders/orders.service.ts`, `backend/apps/order-service/src/orders/orders.controller.ts`, `backend/apps/order-service/src/internal/internal-order.service.ts`, `backend/apps/order-service/src/internal/dto/payment-eligibility-response.dto.ts`, `backend/apps/order-service/src/orders/orders.service.spec.ts`, `backend/apps/payment-service/prisma/schema.prisma`, `backend/apps/payment-service/src/order-events/order-events.service.ts`, `backend/apps/payment-service/src/common/clients/order-eligibility.client.ts`, `backend/apps/payment-service/src/payment-orders/payment-orders.service.ts`. Tạo `backend/apps/order-service/src/orders/dto/acknowledge-inspection.dto.ts`, `backend/apps/order-service/prisma/migrations/<timestamp>_add_order_inspection_snapshot/migration.sql`, `backend/apps/payment-service/prisma/migrations/<timestamp>_add_payment_inspection_snapshot/migration.sql`.

**Interfaces:** `OrdersService.acceptProposal` đọc fee theo BD-09. `acknowledgeInspection(orderId, customerUserId, dto)`; payload, eligibility và event theo 04.

- [x] Thêm TC07, 08, 09, 18, 19, 20. Assert accepted fee bất biến, fee cao hơn quote trả conflict/validation, no ack không gọi Wallet ở open/debit, version stale 409, legacy đi tiếp. Test duplicate order.created mâu thuẫn snapshot.
- [x] Từ backend chạy `pnpm test apps/order-service/src/orders apps/order-service/src/internal apps/payment-service/src/payment-orders apps/payment-service/src/order-events`. RED tại snapshot/ack.
- [x] Đọc fee trực tiếp khi accept, kiểm lại source và identity dưới khóa. Thêm write-once và ack server-side, bảo vệ tạo Payment và debit. Thử trường 0 và cạnh tranh với hủy.
- [x] Chạy lại command và migrate/status Order + Payment trên test DB. GREEN: thu đúng giá gốc, snapshot giữ qua cập nhật Catalog. Nội dung hiển thị cho khách thuộc T09 và các BD liên quan. Ghi tracker/handoff.

**Acceptance:** Không có checkout luồng mới đi qua khi thiếu terms đã xác nhận. **Commit:** `feat(order): snapshot inspection terms and gate checkout`.

### Task 4: T04 — Inspection report and evidence
**Objective và dependencies:** BR-04, T03, BD-02.

**Files:** Sửa `backend/apps/order-service/prisma/schema.prisma`, `backend/apps/order-service/src/orders/orders.controller.ts`, `backend/apps/order-service/src/orders/orders.service.ts`, `backend/apps/order-service/src/orders/orders.module.ts`, `backend/apps/order-service/src/orders/orders.service.spec.ts`, `backend/libs/common/src/events/event-patterns.ts`. Tạo `backend/apps/order-service/src/orders/dto/submit-inspection.dto.ts`, `backend/apps/order-service/prisma/migrations/<timestamp>_add_order_inspections/migration.sql`.

**Interfaces:** `submitInspection(orderId, workerUserId, dto)` và InspectionView theo 04. Kết quả giữ reportId, decisionDeadlineAt (submittedAt + 30 phút, BD-02) và extraCostId nếu có đề xuất tăng. T04 không thực thi timeout/hủy/chi tiền.

- [ ] Thêm TC12–14 và replay report, receipt của người khác, ảnh không thể thay/xóa bằng endpoint work, không lấy ảnh inspection để đủ evidence finish.
- [ ] Từ backend chạy `pnpm test apps/order-service/src/orders`. RED tại report và guard mới.
- [ ] Xác minh actor, ảnh và điều kiện BD-02, lưu ảnh/report/extra cost đề xuất cùng transaction, phát event. Chặn start cho marker mới nếu chưa đạt quyết định. Dùng verifier upload đã kiểm chứng, nếu mở rộng shared contract cập nhật registry trong backend AGENTS theo hướng dẫn áp dụng lúc sửa.
- [ ] Chạy lại command, migration DB test, kiểm tra duplicate và role. GREEN các trường hợp. Ghi tracker/handoff.

**Acceptance:** Chỉ assigned Worker nộp báo cáo hợp lệ một lần, detail đọc đúng quyền. **Commit:** `feat(order): collect inspection reports and photos`.

### Task 5: T05 — Decisions and Extra Cost start guard
**Objective và dependencies:** BR-05, T04, BD-02/04/05.

**Files:** Sửa `backend/apps/order-service/src/orders/orders.service.ts`, `backend/apps/order-service/src/orders/orders.controller.ts`, `backend/apps/order-service/src/internal/internal-order.service.ts`, `backend/apps/order-service/src/consumers/payment-events.consumer.ts`, `backend/apps/order-service/src/orders/orders.service.spec.ts`, `backend/apps/order-service/test/order-concurrency.spec.ts`, `backend/apps/payment-service/src/payment-orders/payment-orders.service.ts`. Tạo `backend/apps/order-service/src/orders/dto/decide-inspection.dto.ts`.

**Interfaces:** `decideInspection(orderId, customerUserId, dto)` theo 04. T06 xử lý C, T05 phải từ chối C cho đến khi disposition được triển khai và feature vẫn tắt. BD-04/05 đã duyệt: A chỉ giữ giá, B chỉ tăng giá; retry cùng Extra Cost, không đổi khi debit bất định. Migration additive lưu quyết định A/B.

- [ ] Thêm TC01–03, 12, 15–17 và TC26 cho callback cũ. Assert cùng quyết định một event, xung đột chỉ một lần thắng, wrong attempt không mở start, lách qua extra-cost approve/reject/cancel thường bị chặn.
- [ ] Từ backend chạy `pnpm test apps/order-service/src/orders apps/order-service/src/internal apps/order-service/src/consumers apps/order-service/test/order-concurrency.spec.ts apps/payment-service/src/payment-orders`. RED tại decision và prestart extra.
- [ ] Ghi quyết định dưới khóa, dùng chung logic Extra Cost cho khoản liên kết, chỉ cho start nếu giá và base/extra đã paid. Giữ hành vi phụ phí phát sinh trong khi sửa.
- [ ] Chạy lại command, chạy scenario concurrency PostgreSQL tại T11. GREEN cho mọi case local. Ghi tracker/handoff.

**Acceptance:** A và B đi đúng branch, thao tác replay hoặc failure không cấp quyền sai. **Commit:** `feat(order): enforce inspection decisions before repair`.

### Task 6: T06 — Cancellation and dispute disposition
**Objective và dependencies:** BR-06/07, T05, BD-02–06.

**Files:** Sửa `backend/apps/order-service/src/orders/orders.service.ts`, `backend/apps/order-service/src/orders/admin-orders.controller.ts`, `backend/apps/order-service/src/internal/internal-order.controller.ts`, `backend/apps/order-service/src/internal/internal-order.service.ts`, `backend/apps/order-service/src/orders/orders.service.spec.ts`, `backend/apps/order-service/test/order-messaging.spec.ts`. Tạo `backend/apps/order-service/src/internal/dto/inspection-resolution-response.dto.ts`.

**Interfaces:** GET inspection-resolution, structured `order.cancelled` và decision C theo 04. T07 đọc disposition từ endpoint internal.

- [ ] Thêm TC10–11, TC17 và conflict giữa start/cancel/dispute cùng attempt chưa rõ. Kiểm không thể complete từ dispute trước sửa, không outbox generic thiếu disposition cho enabled.
- [ ] Từ backend chạy `pnpm test apps/order-service/src/orders apps/order-service/src/internal apps/order-service/test/order-messaging.spec.ts`. RED với confirmed dispute/disposition.
- [ ] Mở đường dispute trước sửa và hậu khiếu nại sau timeout, giới hạn Admin action, viết quyết định C và hủy/hoàn không phí đúng BD. Thêm worker timeout bền vững, dùng deadline lưu tại T04 và khóa race với phản hồi/dispute; nếu chưa phản hồi sau 30 phút thì hủy với disposition giữ snapshot. Không thực thi bút toán ở Order. Ghi cùng outbox và history trong một transaction.
- [ ] Chạy lại command. GREEN: payload có ID/snapshot, legacy vẫn dùng disposition cũ. Ghi tracker/handoff.

**Acceptance:** Mỗi đơn hủy có quyết định tài chính duy nhất và truy vết được. **Commit:** `feat(order): record inspection cancellation outcomes`.

### Task 7: T07 — Payment refund intent
**Objective và dependencies:** BR-06/07, T03, T06, BD-01/03/05/06.

**Files:** Sửa `backend/apps/payment-service/prisma/schema.prisma`, `backend/apps/payment-service/src/order-events/order-events.consumer.ts`, `backend/apps/payment-service/src/order-events/order-events.service.ts`, `backend/apps/payment-service/src/order-events/order-events.service.spec.ts`, `backend/apps/payment-service/src/refunds/refunds.service.ts`, `backend/apps/payment-service/src/common/clients/order-eligibility.client.ts`. Tạo `backend/apps/payment-service/prisma/migrations/<timestamp>_add_inspection_financial_resolutions/migration.sql`, `backend/apps/payment-service/src/order-events/inspection-resolution.service.ts` và `backend/apps/payment-service/src/order-events/inspection-resolution.service.spec.ts`. Đăng ký provider ở `backend/apps/payment-service/src/order-events/order-events.module.ts`.

**Interfaces:** `recordInspectionCancellation(data, tx)` nhận verified Order outcome và lưu một intent. T08 nhận refundId, entitlement, status và decisionId. Nếu cần HTTP preflight, thực hiện ngoài transaction giữ lock và recheck snapshot sau khi lock.

- [ ] Thêm TC04–06, 09–11, 21, 26–27, 29, 32 cho reserve, previous refunds, additional payments tính vào total đúng một lần, debit chưa rõ giữ chờ, số nguồn thiếu cần đối soát.
- [ ] Từ backend chạy `pnpm test apps/payment-service/src/order-events apps/payment-service/src/refunds`. RED tại tính tiền và route hủy.
- [ ] Phân nhánh theo disposition trước generic refund, lock Payment, ghi intent và reserve cùng transaction khi đủ dữ liệu. Dùng ID ổn định. Sau kết quả refund, lưu bút toán đã xác minh và trạng thái bền vững.
- [ ] Chạy lại command và migration/status Payment trên DB test. GREEN: allocation đúng, chắn duplicate và replay mâu thuẫn. Ghi tracker/handoff.

**Acceptance:** Một refund intent tối đa, hoàn đúng phần đủ điều kiện, fee 0 và refund 0 an toàn. **Commit:** `feat(payment): reserve inspection refunds from escrow`.

### Task 8: T08 — Settlement, ledger recovery and financial projection
**Objective và dependencies:** BR-06/07, T07, BD-01/06.

**Files:** Sửa `backend/apps/payment-service/src/payment-orders/settlement-disbursement.service.ts`, `backend/apps/payment-service/src/payment-orders/settlement-disbursement.service.spec.ts`, `backend/apps/payment-service/src/reconciliation/payment-reconciler.service.ts`, `backend/apps/payment-service/src/common/outbox/payment-events.ts`, `backend/apps/order-service/src/internal/internal-order.service.ts`, `backend/apps/order-service/src/consumers/payment-events.consumer.ts`, `backend/libs/common/src/events/event-patterns.ts`. Tạo `backend/apps/payment-service/test/integration/inspection-escrow.int-spec.ts`. Kiểm contract Wallet tại `backend/apps/wallet-service/src/payment-debit/payment-debit.service.ts` và `backend/apps/wallet-service/src/refund-adjustment/refund-adjustment.service.ts`.

**Interfaces:** `purpose: inspection` settlement claim kèm decisionId, `payment.inspection.resolved` và projection breakdown theo 04.

- [ ] Thêm TC22–24, 27–32. Assert fee credited một lần, refund ACK mất được lookup, không settlement khi refund pending, crash giữa hai bước tiếp tục đúng operation. Assert repair commission và gross không đổi.
- [ ] Từ backend chạy `pnpm test apps/payment-service/src/payment-orders apps/payment-service/src/reconciliation apps/order-service/src/internal apps/order-service/src/consumers` và `pnpm run test:integration:payment` trên stack test. RED tại claim riêng và recovery.
- [ ] Chỉ claim sau refund đã commit hoặc không cần refund. Áp dụng allocation đã duyệt tại cả tính toán và dispatch. Dùng lease, fence, ledger lookup và durable ACK hiện có. Expose outcome đã xác minh. Hạn chế thay đổi Wallet nếu API hiện tại thỏa test.
- [ ] Chạy lại cả hai lệnh, đối soát transfer IDs và tổng tiền. GREEN với đúng operation và 0 duplicate credit. Ghi tracker/handoff.

**Acceptance:** Audit và recovery chứng thực bằng DB/Wallet; giữ T07/T08 trong cùng biên review tài chính nếu dependency release yêu cầu. **Commit:** `feat(payment): settle and reconcile inspection entitlements`.

### Task 9: T09 — Mobile and Admin
**Objective và dependencies:** BR-09, T01–T06, T08 cho breakdown, BD-02/04/05/08/09.

**Files:** Sửa `mobile/src/features/orders/types/order.types.ts`, `mobile/src/features/orders/api/orders.api.ts`, `mobile/src/features/orders/hooks/use-customer-orders.ts`, `mobile/src/features/orders/hooks/use-worker-jobs.ts`, `mobile/src/features/orders/customer/screens/customer-order-detail-screen.tsx`, `mobile/src/features/orders/worker/screens/worker-job-detail-screen.tsx`, `mobile/src/features/wallet/customer/components/order-payment-modal.tsx`, `mobile/src/features/bidding/components/worker-bid-modal.tsx`, `frontend/src/feature/services/types/index.ts`, `frontend/src/feature/services/schema/service.schema.ts`, `frontend/src/feature/services/components/add-service.tsx`, `frontend/src/feature/services/components/edit-service.tsx`, `frontend/src/feature/services/api/service.api.ts`, `frontend/src/feature/dispute/components/dispute-evidence-tab.tsx`. Tạo `mobile/src/features/orders/components/order-inspection-panel.tsx` nếu cần dùng chung theo convention, thêm focused test vào các suite customer/worker/payment/service-management hiện có.

**Interfaces:** Các request/response trong 04, giữ missing field/null ở legacy; hiển thị trạng thái tài chính và quyền từ backend.

- [ ] Test TC01–03, 12, 18, 20 từ UI, 0 fee, lỗi upload có retry, 409 phải refresh và yêu cầu tick lại, pending/final refund, Admin edit fee và quyền.
- [ ] Từ mobile chạy `pnpm run test --runInBand --watchAll=false src/features/orders src/features/wallet/customer`. Từ frontend chạy `npm test -- src/feature/services src/feature/dispute`. RED tại UI mới.
- [ ] Kết nối form phí, uploader/gallery, modal acknowledgement, decision và Extra Cost hiện có. Nếu route proxy lọc field, chỉnh đúng route `frontend/src/app/api/services/route.ts` và `frontend/src/app/api/services/[id]/route.ts` theo test. Giữ API backend là authority.
- [ ] Chạy lại hai lệnh và lint tương ứng. GREEN các màn hình cũ và mới. Ghi tracker/handoff.

**Acceptance:** Khách/thợ/Admin hoàn thành luồng trên UI với loading, error, retry và pending. **Commit:** `feat(inspection): add mobile and admin workflows`.

### Task 10: T10 — Notification and consumers
**Objective và dependencies:** BR-08, T04–T08 theo event contract.

**Files:** Sửa `backend/apps/notification-service/src/events/event-contracts.ts`, `backend/apps/notification-service/src/events/event-topology.ts`, `backend/apps/notification-service/src/events/notification-policy.ts`, `backend/apps/notification-service/src/events/notification-router.ts`, `backend/apps/notification-service/src/events/notification-templates.ts`, `backend/apps/notification-service/src/events/events.spec.ts`, `backend/apps/notification-service/test/events.integration.spec.ts`.

**Interfaces:** Event mới theo 04, giữ payload cũ và biến thể cancellation. Điều kiện recipient theo quyền khách/thợ và không lộ nội dung ảnh qua push.

- [ ] Test TC25, báo khách khi có report/cần trả tiền, báo thợ khi khách quyết định, báo đúng kết quả tài chính. Thêm duplicate, replay và payload v1 case.
- [ ] Từ backend chạy `pnpm test apps/notification-service`. RED tại route/template/payload mới.
- [ ] Thêm contract/router/template và routing key, suppress thông báo khoản tiền trùng từ event thường và kết quả inspection. Giữ retry/DLQ độc lập.
- [ ] Chạy lại suite. GREEN unit và integration thực tế tới mức môi trường hỗ trợ; ghi skip rõ, T11 xác minh outage. Ghi tracker/handoff.

**Acceptance:** Notification có retry và không tạo dependency phản hồi trong transaction Order/Payment. **Commit:** `feat(notification): notify inspection decisions and payouts`.

### Task 11: T11 — Cross-service integration
**Objective và dependencies:** T01–T10, môi trường test disposable.

**Files:** Tạo `backend/apps/payment-service/test/integration/inspection-cross-service.int-spec.ts` nếu tách khỏi `inspection-escrow.int-spec.ts`; chỉnh `backend/vitest.config.payment-integration.ts` hoặc `.github/workflows/pr-ci.yml` chỉ nếu suite mới chưa được thu thập. Cập nhật `docs/features/HG-111-order-inspection/07-testing-plan.md`, tracker và handoff.

**Interfaces:** Contract 04 và matrix 07. Dùng PostgreSQL riêng từng owner và RabbitMQ, mock cổng bên ngoài khi cần nhưng xác minh DB/ledger thật cho tiền.

- [ ] Viết fixture có legacy, fee 0, 30k/50k/70k và phụ phí, concurrent decisions, crash sau commit.
- [ ] Chạy `pnpm run test:integration:payment` từ backend bằng các biến của CI local test. Dùng cấu hình Compose Notification/Tracking trong CI khi ghép outage/replay. Xác nhận runner đã chạy từng TC cần một stack thật.
- [ ] Đối chiếu operation/transfer IDs và số thu/hoàn/giải ngân. Dừng service/restart trong lần thử riêng để xác minh TC23–25. Lỗi được sửa có test tái hiện, chưa chứng minh ghi BLOCKED.
- [ ] Lưu command, test counts và bằng chứng ledger đã ẩn dữ liệu. GREEN: happy, negative, duplicates, out-of-order, concurrency và recoveries đạt.

**Acceptance:** Tất cả 32 TC có bằng chứng hoặc blocker cụ thể. **Commit:** `test(inspection): verify cross-service recovery and ledger consistency`.

### Task 12: T12 — Regression and compatibility
**Objective và dependencies:** T11 và baseline test data.

**Files:** Cập nhật `docs/features/HG-111-order-inspection/07-testing-plan.md`, tracker/handoff. Với regression, sửa tệp nguồn và test suite ownership được ghi cụ thể trong tracker cho từng finding, dùng danh sách nguồn T01–T10 để xác định phạm vi.

**Interfaces:** API cũ, legacy postpaid/upfront, consumer payload cũ, service/app rollout mixed-version theo 04/08.

- [ ] Chạy các lệnh backend, Mobile, Web và CI regression trong 07. So sánh lỗi baseline theo revision nếu có.
- [ ] Xác minh nghiệp vụ hiện có, legacy no-ack/no-report, completion commission và Tracking cùng trước release.
- [ ] Ghi test counts thực và fix/resume task nếu suite fail. GREEN: mọi regression gate và mixed-version fixture đạt.

**Acceptance:** Không có regression hoặc skip chưa xử lý ở luồng release trọng yếu. **Commit:** `test(inspection): verify legacy order and client compatibility`.

### Task 13: T13 — Code review
**Objective và dependencies:** T11–T12, quyền review theo phiên.

**Files:** Cập nhật `docs/features/HG-111-order-inspection/09-progress-tracker.md`, `docs/features/HG-111-order-inspection/10-handoff-context.md` và `docs/features/HG-111-order-inspection/11-decision-log.md` cho finding có quyết định. Sửa finding trong đúng file owner đã xác định bằng review.

**Interfaces:** Baseline SHA, head SHA, design + contracts, evidence và Review Focus ở đầu plan.

- [ ] Dùng requesting-code-review và receiving-code-review theo quyền phiên, phân loại P1/P2/P3/follow-up.
- [ ] Chạy `git diff --check <base>...HEAD` với base thực, kiểm permission, idempotency, race và migrations theo evidence của T11/T12. Chạy lại suite bị tác động sau fix RED/GREEN.
- [ ] Ghi các finding, mức, bằng chứng, owner và trạng thái. GREEN: hết P1/P2 blocking, còn follow-up có owner.

**Acceptance:** Review và verification đã ghi, PR không tự merge. **Commit:** `docs(inspection): record review disposition and evidence`.

### Task 14: T14 — Release readiness
**Objective và dependencies:** T13, BD-08/09, quyền staging nếu thực hiện thao tác.

**Files:** Cập nhật `docs/features/HG-111-order-inspection/08-deployment-rollback.md`, `docs/features/HG-111-order-inspection/09-progress-tracker.md`, `docs/features/HG-111-order-inspection/10-handoff-context.md`. Đối chiếu `backend/deploy/production/services.json` và `backend/deploy/production/database_plan.py`. Chỉnh inventory kèm migration PR nếu validator yêu cầu.

**Interfaces:** Release candidate SHA/image, service order và checklist 08.

- [ ] Trên staging được phép, diễn tập migrate/status bằng 05, negative mixed-version, activation, retry/replay, rollback và demo.
- [ ] Chạy `python3 -m unittest discover -s deploy/production/tests -v` từ backend, đọc kết quả validator trong CI.
- [ ] Ghi acceptance report với test/evidence, known limitations, blocker, người duyệt và chính sách rollback. GREEN: đủ bằng chứng để trình duyệt release.

**Acceptance:** Runbook thực thi được và bàn giao phát hành. Production deployment cần yêu cầu tách biệt. **Commit:** `docs(inspection): prepare release verification and rollback`.

## PR breakdown và ước lượng

| PR | Tasks | Phụ thuộc phát hành | Ước lượng Phase 1 |
| --- | --- | --- | --- |
| 1 | T01–T03 | Catalog, consumer snapshot Payment và Order/Bidding tương thích | 1,5–2 ngày công |
| 2 | T04–T06 | Dựa trên PR 1, feature giữ tắt khi thiếu PR 3 | 1,5–2 ngày công |
| 3 | T07–T08 | Cùng review refund, settlement, ledger và recovery | 2,5–3,5 ngày công |
| 4 | T09–T10 | UI và thông báo theo contract đã duyệt | 2–2,5 ngày công |
| Verification | T11–T14 | Tích hợp, hồi quy, review, staging | 1,5–2 ngày công |

Tổng 9–12 ngày công. Gợi ý hai developer chia Order/Payment và Catalog/Bidding/Mobile/Admin. T10 có thể chuẩn bị song song sau khi freeze event contract. Không kích hoạt production theo mốc ngày nếu các điều kiện phát hành chưa đạt.
