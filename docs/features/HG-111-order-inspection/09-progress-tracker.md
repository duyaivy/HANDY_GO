# HG-111 — Progress tracker

**Cập nhật:** 2026-12-24 · **Branch dự kiến:** `feature/HG-111_order_inspection` · **Baseline:** `ed394804b2053ccdcafcdaf179fd5dfd9046d51e`

| Trạng thái | Bằng chứng cần có |
| --- | --- |
| NOT_STARTED | Chưa thực hiện task. |
| IN_PROGRESS | Có phạm vi task đang làm, branch và thay đổi/command liên quan. |
| BLOCKED | Ghi dependency hoặc quyền cụ thể, người có thể gỡ và bước xác minh tiếp theo. |
| COMPLETED | Deliverable đã hoàn tất với bằng chứng cho scope task, ví dụ diff và targeted verification. Nếu còn kiểm tra bổ sung, ghi tên ở cột còn lại. |
| VERIFIED | Tất cả acceptance/test bắt buộc của task có kết quả thực, gắn SHA, môi trường và người kiểm. |

## Theo phase

| Phase | Status | Tasks | Việc tiếp theo |
| --- | --- | --- | --- |
| 1 · Analysis and Design | COMPLETED | Phân tích tĩnh và hồ sơ | Chủ feature duyệt plan và BD còn mở. Không có test sản phẩm cho scope hồ sơ. |
| 2 · Catalog và Bidding | VERIFIED | T01–T02 | Hai task đã qua nghiệm thu phạm vi phase. |
| 3 · Order Inspection | VERIFIED | T03–T06 | T03–T06 VERIFIED trong phạm vi local; concurrency PostgreSQL thực ở T11. |
| 4 · Payment và Wallet | VERIFIED | T07–T08 | CI #494 Payment integration 88/88; native 76/76 strengthened; T11 remaining full matrix. |
| 5 · Mobile, Admin, Notification | COMPLETED | T09–T10 | Web/Mobile/Notification implementation local and exact PR CI #497 green. Real-device/Cloudinary acceptance pending. |
| 6 · Integration Testing | COMPLETED | T11 | CI #499 103/103 Payment and 262/262 Notification; native 90/90, pricing 2+1; matrix records device/external blockers. |
| 7 · Regression Testing | COMPLETED | T12 | CI #499 full regression; final cancellation patch retest/new exact CI required. |
| 8 · Code Review | COMPLETED | T13 | Self-review findings fixed and local verification passed; final CI and independent review remain. |
| 9 · Release Preparation | BLOCKED | T14 | Runbook and demo checklist prepared; independent review, staged/device acceptance and owner release approval required. |

## Theo task

Ký hiệu `—` là chưa có dữ liệu. Nhánh `HG-111 local` dưới đây là `feature/HG-111_order_inspection` và có nhánh theo dõi tương ứng trên `origin`. Các cột SHA, PR, test cập nhật ngay sau task, commit hoặc phase milestone.

| Task | Status | Dependency | Assignee | Branch | Commit | PR | Test command | Result | Còn lại | Next action | Last updated |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T01 | VERIFIED | Duyệt triển khai và BD-08 đã APPROVED | Codex | HG-111 local | `87223e35` | — | `./node_modules/.bin/vitest run apps/catalog-service`, Prisma migrate deploy/status | 105 pass, 0 fail, 0 skip. Migration DB test đạt. | — | Chuyển sang T02 | 2026-12-23 |
| T02 | VERIFIED | T01 VERIFIED, BD-07–09 APPROVED | Codex | HG-111 local | `e985f7c6` | — | Suite Bidding và Order liên quan, Prisma deploy/status Order | 464 pass, 12 skip, 0 fail. Migration trên PGlite đạt. | Phần accept TC08/09/19 thuộc T03 | Mở T03 cho snapshot và kiểm tra khi accept | 2026-12-23 |
| T03 | VERIFIED | T02 VERIFIED, BD-07–09 APPROVED | Codex | HG-111 local | `81a660b5` | — | Suite Order và Payment liên quan, Prisma deploy/status | 431 pass, 1 skip, 0 fail. Migration Order + Payment trên PGlite đạt. | Nội dung hiển thị ở T09 theo BD liên quan | Chuyển T04 (BD-02 APPROVED) | 2026-12-24 |
| T04 | VERIFIED | T03 VERIFIED, BD-02 APPROVED | Codex | HG-111 local | `a8c84da7` | — | `corepack pnpm test apps/order-service libs/cloudinary`, Prisma deploy/status (PGlite), typecheck, lint | 714 pass, 4 skip, 0 fail; migration đạt; lint scope sạch | Timeout execution, dispute, tiền, notification, kiểm concurrency PostgreSQL thực tại T11 | T05 sau BD-04/05 | 2026-12-24 |
| T05 | VERIFIED | T04 VERIFIED; BD-02/04/05 APPROVED | Codex | HG-111 local | `3d2de18f` | — | `corepack pnpm test apps/order-service apps/payment-service`, Prisma deploy/status (PGlite), typecheck, scoped lint | 998 pass, 4 skip, 0 fail; backend 2941 pass, 184 skip, 0 fail; migration đạt. | T06 C/disposition/timeout; T11 concurrency PostgreSQL thực | Chờ BD-03/06 | 2026-12-24 |
| T06 | VERIFIED | T05 VERIFIED; BD-02–06 APPROVED | Codex | HG-111 local | `3044d803` | — | `corepack pnpm test apps/order-service apps/payment-service`, typecheck, lint, Prisma deploy/status | 1009 pass, 4 skip, 0 fail; migration đạt. | T07–T08 money; T11 PostgreSQL race | Mở T07 (BD-01 APPROVED) | 2026-12-24 |
| T07 | VERIFIED | T03, T06, BD-01/03/05/06 APPROVED | Codex | HG-111 local | `cc05b08c` | — | `corepack pnpm test apps/order-service apps/payment-service`, focused refunds/order-events, typecheck/lint, Prisma deploy/status | 1017 pass, 4 skip, 0 fail; focused 49/49; migration đạt. | Wallet integration T08/T11 | T08 | 2026-12-24 |
| T08 | VERIFIED | T07, BD-01/06 APPROVED | Codex | HG-111 local + remote | `bed7cd60` local / `b874b393` remote | #145 | Order/Payment unit, focused, Prisma deploy/status, payment integration | Native PostgreSQL 16.14 76/76; CI #494 real Payment/Wallet/Order 88/88, 10 suites; unit 2995 pass, 155 skip, 0 fail; migration/rollback/build GREEN. | T11 full scenario matrix and review. | T09 Mobile | 2026-12-24 |
| T09 | COMPLETED | T01–T06, T08, BD-02/04/05/08/09 | Codex + Dot | HG-111 | 468d9e3 remote / a4c948c checkpoint | #145 | Mobile and Web CI #497 + local test | Mobile, Backend, Frontend, Tracking, CI Gate green; Web local 327/327 | Device/Cloudinary E2E remains | T11 | 2026-12-24 |
| T10 | VERIFIED | T04–T08 | Codex | HG-111 local + Draft PR | `c07225a4` local / `af217e7a` remote | #145 | Real isolated Notification PostgreSQL/RabbitMQ, Order/Payment regression, native PG16, TypeScript/lint | CI #496 Notification 261/261, Payment/Wallet/Order 89/89, native 77/77 | T11 outage matrix; no production FCM | No redo; continue integration after T09 CI | 2026-12-24 |
| T11 | COMPLETED | T01–T10 | Dot | HG-111 | 24088821 | #145 | Isolated native PostgreSQL/HTTP + PR CI #499 | 90/90 native, 103/103 Payment including TC23, 262/262 Notification including TC25, pricing 2+1; CI Gate green | Device/external and remaining cases in 12 | T12 | 2026-12-24 |
| T12 | COMPLETED | T11 | Dot | HG-111 | 24088821 | #145 | PR CI #499; local full regression; compatibility tests | CI Backend 3013 pass / 166 skip, Mobile 1291/1291, Web 327/327, Tracking 3+20; local backend 2984 pass / 195 skip, Mobile 1293/1293 prior final UI test fix, Web retry 39/39 and CI 327/327, request mixed-version 57/57 | Final cancellation patch retest & exact CI, device/older app live compatibility | T13 | 2026-12-24 |
| T13 | COMPLETED | T11–T12 | Dot | HG-111 | final cancellation patch | #145 | Self-review source, DTO/HTTP, native and Mobile tests | P2 cancellation payload and stale report guard fixed; Backend 144/144 focused, 2990 pass/195 skip full; native 90/90 + pricing 2+1; Mobile 63/63 focused; HTTP E2E mock 34/34 | Exact final CI and independent review | Draft PR handoff | 2026-12-24 |
| T14 | BLOCKED | T13, BD-08/09 | Dot | HG-111 | 24088821 + next | #145 | Production validators and runbook review | 283 tests run / 2 skip; configuration validator pass; Compose validator pass in CI #499 | Staging/device/Cloudinary, independent review, release approval | Keep draft and OFF; execute staged acceptance when available | 2026-12-24 |

## Bằng chứng chuẩn bị hồ sơ

Phân tích Phase 1 đối chiếu nguồn tại baseline trong 01. Commit bàn giao chỉ chứa tài liệu. Lấy SHA bằng `git log -1 --format=%H -- docs/features/HG-111-order-inspection`. Chưa có commit triển khai, PR hay báo cáo test sản phẩm. Bằng chứng bàn giao hồ sơ gồm kiểm kê 23 tệp, đường dẫn nội bộ, TC01–TC32, 14 task và 6 khối Mermaid. Đây là kiểm tra cấu trúc/độ phủ tài liệu. Khi phát sinh test, ghi dạng `[ngày] TASK — SHA — command — môi trường — pass/fail/skip — evidence — next action`.

## Đối chiếu khi tiếp tục

- 2026-12-23, `6addb42db05fe4c2e15080a064a6d8b9a71fe9cd`, checkout local. `git status --short --branch` ghi nhận checkout sạch tại lúc tiếp nhận. `git diff --name-only ed394804...HEAD -- backend frontend mobile` không trả tệp. Mã Catalog hiện có quyền tạo/cập nhật, kiểm tra khoảng giá gốc và lookup giá trực tiếp. Schema, DTO, service và test Catalog chưa có `inspectionFee`.
- Tại lần đối chiếu trước phê duyệt, tìm kiếm GitHub theo HG-111 và theo nhánh không trả về issue hoặc PR trong phạm vi truy vấn. T01 khi đó BLOCKED và chưa có test.

## Bằng chứng T01

Codex xác minh ngày 2026-12-23 trên working tree của nhánh `feature/HG-111_order_inspection`, HEAD `6addb42db05fe4c2e15080a064a6d8b9a71fe9cd`. Thay đổi và migration nằm trong working tree, index chưa stage. Các lệnh dưới chạy từ `backend/`.

- RED: `./node_modules/.bin/vitest run apps/catalog-service` trên macOS với loopback cho Supertest. 17 fail, 86 pass. Validation chưa nhận field, create/update chưa ghi phí và pricing chưa trả field. Lần chạy đầu trong sandbox vướng EPERM khi bind cổng. `pnpm test apps/catalog-service` dừng ở bước tải pnpm 10.17.1 do registry không truy cập được để kiểm chữ ký. Dùng Vitest đã cài để chạy cùng test script.
- GREEN cuối: cùng lệnh Catalog, 8 suite, 105 pass, 0 fail, 0 skip. Có phí 0, phí dương và cận trên, trường không gửi khi PATCH, từ chối input sai hoặc thiếu quyền, phản hồi 409 khi cập nhật cạnh tranh, invalidation và giá đọc trực tiếp. Suite backend `./node_modules/.bin/vitest run` có 2.864 pass, 184 skip, 0 fail.
- Migration: `./node_modules/.bin/prisma generate --schema=apps/catalog-service/prisma/schema.prisma` thành công. Chạy `./node_modules/.bin/prisma migrate deploy` và `migrate status` với `--schema=apps/catalog-service/prisma/schema.prisma --config=apps/catalog-service/prisma.config.ts` trên PostgreSQL PGlite 0.4.3 cô lập trong bộ nhớ. Nạp bốn migration cũ và một hàng legacy trước khi apply migration T01. Hàng cũ giữ null. Ghi 0, 50000, 9999999999 thành công. Ghi số âm, phần lẻ dưới một xu, vượt trần, NaN và Infinity bị CHECK từ chối với SQLSTATE 23514. Deploy lại không còn pending và status báo schema up to date.
- `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`, `./node_modules/.bin/tsc --noEmit -p tsconfig.prisma.json` và `./node_modules/.bin/oxlint apps/catalog-service/` đều exit 0. Lint backend đầy đủ exit 0, có 10 cảnh báo ở Message và User Trust ngoài diff T01. `git diff --check` đạt.
- Review độc lập theo Superpowers không ghi nhận lỗi chặn. Hai lưu ý khi rollout là CHECK xác thực khi ALTER có thể quét bảng và cache chi tiết danh mục cũ có thể thiếu trường trong service lồng nhau đến khi hết TTL hoặc bị invalidation. Pricing internal và API Service thuộc contract T01 dùng đường đọc mới.

## Bằng chứng T02

Codex xác minh ngày 2026-12-23 trên nhánh `feature/HG-111_order_inspection`, từ base `87223e356c8909d50d420efff0ed1fc0fc334baa`. Chủ feature đã xác nhận T01 và duyệt BD-07/09. Các lệnh chạy từ `backend/`.

- RED `./node_modules/.bin/vitest run apps/bidding-service apps/order-service/src/booking-proposals apps/order-service/src/service-requests apps/order-service/src/internal`: 13 fail, 445 pass, 12 skip. Lỗi xác nhận thiếu marker publish, fee parser và sàn mới. GREEN cuối bằng cùng lệnh: 36 suite, 464 pass, 12 skip, 0 fail. Test chặn dưới sàn, chấp nhận giá bằng sàn trên proposal, phân biệt phí 0/null, kiểm contract thiếu hoặc lệch, giữ lịch sử giá và vẫn cho thương lượng lại hợp lệ.
- `./node_modules/.bin/prisma generate --schema=apps/order-service/prisma/schema.prisma` đạt. Chạy `./node_modules/.bin/prisma migrate deploy` và `migrate status` với `--schema=apps/order-service/prisma/schema.prisma --config=apps/order-service/prisma/prisma.config.ts` trên PostgreSQL PGlite 0.4.3 cô lập. Đã nạp 13 migration cũ và thêm fixture request đã publish, apply `20261223161600_add_request_inspection_policy`, kiểm fixture giữ marker null và cột nhận `inspection-v1`, migrate lại không pending và status up to date. Đây là bằng chứng PGlite, chưa chạy trên PostgreSQL production.
- `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`, `./node_modules/.bin/tsc --noEmit -p tsconfig.prisma.json`, `./node_modules/.bin/oxlint apps/order-service/ apps/bidding-service/` và `git diff --check` đạt. Lần này chạy test tập trung theo yêu cầu.
- Review độc lập phát hiện hai điểm, đều đã có RED riêng rồi GREEN. Giữ sàn gốc cho việc xác thực báo giá nguồn, dùng phí mới cho giá đề xuất đã thương lượng. Draft cũ có giá tham khảo tối đa dưới sàn nhận 409 để xem lại. Luồng tạo draft hoặc lưu lại service/description cập nhật giá tham khảo và trả lại dải mới, kể cả khi phí cao hơn toàn bộ dải cũ.
- Marker phiên bản `inspection-v1` chỉ ghi lúc publish khi `ORDER_INSPECTION_ENABLED=true` và phí khác null. Chưa kích hoạt production. Recommendation được tạo từ request đã publish ở Matching và không mang giá. Order kiểm lại nguồn recommendation và sàn của agreedPrice khi tạo proposal.

## Bằng chứng T03

Codex xác minh ngày 2026-12-24 trên nhánh `feature/HG-111_order_inspection`, từ base `e985f7c63d9dc73cbe1f80934ce6243e163d13f9`.

- RED `./node_modules/.bin/vitest run apps/order-service/src/orders/orders.service.spec.ts`: 4 fail, 93 pass trước khi có snapshot. RED tiếp theo tái hiện thiếu acknowledgement ở Order và Payment, Payment bỏ qua khác phí/version, replay mâu thuẫn, và thiếu guard trên HTTP. Test mới sau review tái hiện thiếu đối chiếu giá gốc và thợ.
- GREEN `./node_modules/.bin/vitest run apps/order-service/src/orders apps/order-service/src/internal apps/payment-service/src/payment-orders apps/payment-service/src/order-events apps/payment-service/src/common/clients/order-eligibility.client.spec.ts`: 22 suite đạt, 1 suite skip, 431 pass, 1 skip, 0 fail. Bao phủ fee 0, giá đúng sàn, từ chối giá dưới phí và pricing không đọc được, snapshot còn nguyên sau khi Catalog đổi phí, đúng Customer, stale terms, authorization gateway và Wallet không debit khi thiếu hoặc lệch terms. Có test hủy thắng khóa Payment trước khi tạo attempt và reject replay mâu thuẫn. T11 vẫn cần outage/out-of-order và tích hợp escrow.
- Prisma generate Order và Payment đạt. Chạy `./node_modules/.bin/prisma migrate deploy` và `migrate status` với `--schema=apps/<service>-service/prisma/schema.prisma --config=apps/<service>-service/prisma/prisma.config.ts` cho Order và Payment trên PostgreSQL PGlite 0.4.3 cô lập. Đã seed một hàng legacy mỗi DB trước khi apply hai migration T03. Hàng legacy giữ null, phí 0 giữ nguyên, Order CHECK chặn actor/version sai, Payment CHECK chặn phí cao hơn giá gốc. Deploy lại không pending, status up to date. Chưa kiểm thử production PostgreSQL.
- `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`, `./node_modules/.bin/tsc --noEmit -p tsconfig.prisma.json`, `./node_modules/.bin/oxlint apps/order-service/ apps/payment-service/ libs/common/` và `git diff --check` đạt. Review độc lập đã được xử lý bằng guard Gateway trên route mới và đối chiếu giá gốc/thợ với Payment trước tạo debit.


## Bằng chứng T04

Codex xác minh ngày 2026-12-24, branch `feature/HG-111_order_inspection`, commit code `a8c84da70bf267af955765b9573f76a4ae9d0394`, từ HEAD `9458628bbd1850f217237cadef3a90fc3f7316cd`. Linux, Node 24.24.0, corepack pnpm 10.17.1, frozen lockfile. Superpowers không có trong môi trường; đã thực hiện TDD và self-review, không có independent agent review.

- RED: `corepack pnpm test apps/order-service/src/orders/order-inspection.spec.ts`: 13 fail, 0 pass trước khi implement. Lần bootstrap sớm hơn chưa đủ Prisma clients, sau generate với URL localhost giả mới chạy RED thật.
- GREEN cuối: `corepack pnpm test apps/order-service libs/cloudinary`: 53 suite pass, 3 suite skip; 714 pass, 4 skip, 0 fail. TC12–14: start trước approval bị từ chối, report/ảnh/amount sai không ghi, owner sai 403, receipt sai bị từ chối, idempotent replay và deadline không đổi, Extra Cost chỉ pending/unpaid, ảnh inspection không đủ evidence finish, xóa/reuse bị chặn, detail kiểm participant/Admin và Trusted Gateway, không lộ receipt/fingerprint. Provider lookup được mock, chưa smoke với tài khoản Cloudinary phát hành.
- `corepack pnpm run typecheck` và `corepack pnpm run lint` exit 0 trên implementation, lint toàn backend có 10 warning baseline ngoài diff. `corepack pnpm exec oxlint apps/order-service/ libs/cloudinary/ libs/common/` và `git diff --check` đạt. Lần GREEN cuối thêm 2 test, không đổi implementation sau typecheck/lint.
- Migration T04: PostgreSQL PGlite 0.6.4 disposable, áp SQL của 15 migration cũ, seed legacy order/evidence và tạo lịch sử migration có checksum tương ứng trong DB test. Chạy `prisma migrate deploy --schema=apps/order-service/prisma/schema.prisma --config=apps/order-service/prisma/prisma.config.ts` qua socket localhost test, apply migration mới thành công. Kiểm evidence cũ null linkage, một report được tạo, report trùng SQLSTATE 23505, evidence inspection thiếu linkage SQLSTATE 23514, liên kết ảnh hợp lệ. Chạy lại deploy: no pending; `prisma migrate status`: up to date. Chưa chạy production PostgreSQL hoặc concurrency thực; T11 phải kiểm.
- Nghiệp vụ: BD-02 đã APPROVED; T04 lưu deadline 30 phút từ submittedAt, phát `order.inspection.reported` và không thực thi hủy/thu/hoàn/giải ngân hay tự mở quyền start. Trong thời gian chưa có T05–T06, start/cancel đơn enabled và generic cancel Extra Cost liên kết fail closed. Không kích hoạt feature production. Không push, merge hay deploy.

## Bằng chứng T05

Codex xác minh 2026-12-24, branch `feature/HG-111_order_inspection`, base `7b7f0e23`, code commit `3d2de18f03062079bf7e5fcf3f1f5a7b383b6205`. Linux, Node 24.24.0, corepack pnpm 10.17.1. Superpowers không có; TDD và self-review, không có independent agent review.

- RED `corepack pnpm test apps/order-service/src/orders/order-inspection-decision.spec.ts`: 6 fail khi chưa có implementation. GREEN tập trung 480 pass, 1 skip, 0 fail. Test quyết định A/B, report/owner/deadline sai, replay, cạnh tranh quyết định dưới mock khóa, đúng Extra Cost và attempt, callback cũ/sai không mở start, retry sau failure xác minh, không bypass qua route thông thường. HTTP DTO/Trusted Gateway cũng được kiểm.
- GREEN cuối `corepack pnpm test apps/order-service apps/payment-service`: 78 suite pass, 3 suite skip; 998 pass, 4 skip, 0 fail. Lần chạy trước lỗi fixture HG-99 thiếu DI CatalogPricingClient (dependency tồn tại từ trước T05), đã thêm provider vào test module; rerun HG-99 riêng 15/15 pass và chạy lại cả hai service. Không sửa nghiệp vụ HG-99 để làm xanh test.
- `corepack pnpm run typecheck` exit 0 sau sửa narrow nullable; `corepack pnpm exec oxlint apps/order-service/ apps/payment-service/ libs/common/` exit 0. Lint backend trước đó exit 0 với 10 warning ngoài diff. `git diff --check` đạt.
- Migration `20261224090000_add_inspection_decisions`: PGlite 0.6.4 disposable; nạp 16 migration cũ, seed order/report, apply bằng Prisma migrate deploy với schema/config Order qua socket localhost test. Legacy giữ null, choice lệch recommendation, deadline boundary và decision không đủ field bị CHECK từ chối; A hợp lệ ghi được. Deploy lại no pending, migrate status up to date. Chưa dùng PostgreSQL production; concurrency thực nằm ở T11.
- Nghiệp vụ: chỉ quyết định A/B, giữ deadline bất biến, C trả conflict cho đến disposition T06. Reservation prestart chỉ cho Extra Cost liên kết đúng decision; callback success phải đúng attempt, số tiền và actor; start yêu cầu base paid cùng A hoặc B đã paid. Đơn legacy giữ luồng cũ. T06 chờ BD-03/06, T07–T08 còn BD-01. Không bật feature, push, merge hay deploy.

- GREEN hồi quy toàn backend: `corepack pnpm test`, 285 suite pass, 21 suite skip; 2941 pass, 184 skip, 0 fail. Lần đầu 58 fail do thiếu key JWT local (Auth/Gateway/Message); tạo cặp RSA test mới vào `backend/keys/` được Git ignore, không sửa .env.example, chạy lại toàn bộ đạt. Không commit keys. Các suite PostgreSQL thật vẫn skip theo cấu hình.

## Bằng chứng T06

2026-12-24, Linux Node 24.24.0, corepack pnpm 10.17.1, branch HG-111, base `23d97e4d`, code `3044d803a2b86649e3cd534b085299a3847018e0`. Superpowers chưa có; self-review/TDD.

- RED: `corepack pnpm test apps/order-service/src/orders/order-inspection-decision.spec.ts`: 5 fail, 8 pass cho C, pending/failed, timeout, dispute/appeal. GREEN 13 pass ban đầu; thêm no-fee, resume, deadline/appeal, worker cancel guard, duplicate, scanner, internal contract, generic refund fail-closed.
- GREEN cuối `corepack pnpm test apps/order-service apps/payment-service`: 79 suite pass, 3 skip; 1009 pass, 4 skip, 0 fail. Các test DTO/admin queue cũ cập nhật để kiểm contract additive confirmed/cancelled.
- `corepack pnpm run typecheck` và lint exit 0 trên implementation; toàn backend 10 cảnh báo baseline ngoài diff. Diff check đạt.
- Migration `20261224093000_add_inspection_resolution`: apply 17 migration cũ rồi seed 2 đơn đại diện legacy và enabled trên DB test PGlite 0.6.4, Prisma migrate deploy/status qua local socket. Legacy null, sai trạng thái/check deadline 23h bị SQLSTATE 23514, timeout đúng 24h ghi được, dispute -> cancelled và giữ resolution ID. Deploy lại no pending, status up to date. PGlite 0.4.3 socket có lỗi schema engine ban đầu, SQL raw chạy đạt; thay phiên bản cô lập 0.6.4 rồi Prisma deploy đạt.
- BD-01/03/06 được duyệt. T06 không thực thi bút toán: Payment tạm chặn generic refund trên inspection cancellation; T07 phải thay bằng dedicated intent. T08 phải giữ phí 24h, chặn giải ngân khi dispute, kiểm refund đã xác minh và claim dưới khóa Order. T11 concurrency thực chưa chạy. Feature off, chưa push/deploy.

## Bằng chứng T07

2026-12-24, Linux Node 24.24.0, corepack pnpm 10.17.1, base `a7131832`, code `cc05b08cd1ac6d4e1357311856133c3db215f745`. TDD/self-review; Superpowers thiếu.

- RED tại service chưa tồn tại; GREEN focused order-events/refunds cuối 49/49. Order/Payment broad 80 suite pass, 3 skip; 1017 pass, 4 skip, 0 fail. Lần đầu fixture registry expected order được sửa đúng event additive. Typecheck/lint đạt, 10 lint warning baseline.
- Test allocation fee 0/refund 0, prior refund verified/unverified, extra paid tính một lần, pending attempt và snapshot sai không reserve, one intent, replay, appeal fee refund sau initial refund, unpaid cancel không tạo credit. RefundsService hiện hữu tiếp tục recovery Wallet; integration ledger thực thuộc T08/T11.
- Migration Payment `20261224100000_add_inspection_financial_resolutions`: PGlite 0.6.4, nạp 10 migration cũ, seed legacy và enabled Payment, Prisma deploy; legacy null, allocation vượt paid bị CHECK, duplicate paymentId bị unique, deploy lại no pending, status up to date.
- Payment verify Order ngoài transaction, chỉ reserve dưới Payment lock. RefundsService đã chặn generic refund mới khi intent tồn tại; giữ settlement frozen, không giải ngân T07. Chưa bật feature.

### T08 — local checkpoint (BLOCKED), 2026-12-24

- `bed7cd60` — dedicated inspection claim (resolution ID + 24h/admin outcome), existing settlement lease/fence/operation ID, zero commission on snapshot only after verified refund, Payment outbox final event, Order projection with conservation/replay checks; repaired-order settlement still uses standard commission.
- Tests: `corepack pnpm test apps/order-service apps/payment-service` 1021 passed, 4 skipped, 0 failed (80 files passed, 3 skipped); focused 46/46. Prisma migrate deploy twice/status on PGlite 0.6.4: Order financial projection and Payment state update both applied, legacy unchanged, invalid projection check rejected, settlement_ready accepted.
- Added real DB/Wallet escrow test in existing HG99 integration harness (`hg99-upfront-escrow-e2e.int-spec.ts`) to reuse fixture, not a second isolated stack. Test remains unexecuted. `corepack pnpm run test:integration:payment` fails at setup (`PAYMENT_TEST_DATABASE_URL` missing; Docker/PostgreSQL/RabbitMQ unavailable in workspace), so no proof of production-like ledger, concurrency, or ACK-loss matrix. Do not mark VERIFIED.
- Required next: run isolated stack using repo CI / `backend/docker-compose.payment-test.yml`; finish TC22–24,27–32 integration and fix failures, then mark VERIFIED. No production access, push, merge, or deploy. T09 Mobile first, T10 notifications, Admin/FE last per owner.

### T08 CI checkpoint — Draft PR #145, 2026-12-24

- Owner approved push + Draft PR, no merge/deploy. Git HTTPS read works with configured CA; push lacks credentials. GitHub connector recreated all ten commits individually with identical tree hashes; local originals preserved. Remote checkpoint `870068e3` tree `dfe583e31e7bdb253a5d5f25e4b038e773372a42`. PR https://github.com/duyaivy/HANDY_GO/pull/145.
- CI run https://github.com/duyaivy/HANDY_GO/actions/runs/51494398584: validators and real PostgreSQL migrations pass; job stopped at historical VPS4 rollback test fixture (new HG-111 migration SQL incorrectly included in historical baseline). Payment integration not executed. Corrected fixture only, retaining pinned baseline/policy, with negative checks for every HG-111 migration. RED reproduced, GREEN 283 tests run, 2 skipped, 0 failed. Local commit `7c53a45b`.
- Local regression before test-only changes: 2964 pass, 184 skip, no failure. Added inspection Wallet unknown-outcome/mismatched amount recovery and ordinary repair commission regression: 21/21 settlement tests pass; local `ec0861bf`.
- T08 remains BLOCKED until retry CI confirms real escrow ledger and recovery; no T09 writes. Mobile dependency install preparation only. Feature off.

### T08 native PostgreSQL recovery checkpoint — 2026-12-24

- CI #493 https://github.com/duyaivy/HANDY_GO/actions/runs/51495056771: HG64 integration pass, Backend validators/migrations/rollback/lint/typecheck/unit and pricing pass. Payment integration ran 59 tests, three suites failed collection because dedicated Vitest config lacked Cloudinary alias. Added alias (`b368de7a`); all 88 tests collected locally.
- Dựng PostgreSQL 16.14 native bằng binary local, ba database test riêng Wallet/Payment/Order, localhost only; applied repository migrations. First real HG99/HG111 run reproduced missing CatalogPricingClient provider in integration Nest fixtures. Wired real provider in HG99 and RabbitMQ fixture (`fe547889`), no production changes. Re-run HG99/HG111 escrow **5/5**, payment integration excluding RabbitMQ **76/76 across 9 suites**, actual Wallet ledger and Order HTTP fixture. No test failure.
- Mobile baseline before any feature edits: 39 suites, 426/426 tests. Dependency install success. T08 still BLOCKED pending full CI with 12 RabbitMQ transport cases. Do not mark full suite verified or merge/deploy.


### T08 verified — CI #494, 2026-12-24

- GitHub Draft PR #145 remote SHA `3e53434b`, identical tree to local `c99ad607`. Backend CI https://github.com/duyaivy/HANDY_GO/actions/runs/51524406896/job/159235623232 **success**; 88/88 payment integration in 10 suites including 12 transport, 5 HG99/HG111 escrow; 2995 unit pass, 155 skip; pricing 1/1; migration, rollback, typecheck, lint and build success.
- Strengthened HG111 integration on local commit `998f84b1` with actual Payment Inbox duplicate cancellation and scheduler fetching verified Order HTTP. Native PostgreSQL all non-broker 76/76 pass, 0 skip/fail, escrow 5/5. Test-only commit next sync. T08 VERIFIED on financial implementation checks; remaining broader matrix and release gates T11–T14. Feature off.
- Open T09 Mobile first, then T10 Notification and Web/Admin last per owner. Baseline Mobile 426/426, 39 suites.

### T09 Mobile checkpoint — 2026-12-24

- Local `eb68dece`: typed inspection APIs and server-owned floor, checkout checkbox even zero fee with 409 refresh/no debit, verified photo uploader with retry ID, A/B/C and linked extra payment, start gate, appeal/dispute entry and pending/final breakdown. Existing non-inspection orders retain legacy flow.
- Regression `corepack pnpm exec jest --forceExit --runInBand --watchAll=false src/features/orders src/features/wallet/customer src/features/bidding/__tests__/worker-price-suggestions.test.tsx`: 441 pass / 41 suites; first run had 2 missing accessibility roles, fixed. Follow-up focused worker/panel 26/26 including two added tests. ESLint targeted and tsc noEmit pass (local).
- No native device/real Cloudinary UI test yet. T09 remains IN_PROGRESS: Admin/Web not touched per owner; T10 Notification next, then complete T09 Web/Admin. CI mobile and T11 wider scenario matrix remaining. Feature off; no merge/deploy.

### T10 Notification checkpoint — 2026-12-24 (owner requested stop after push)

- `c07225a4` local: report/reminder customer, decisions worker, linked extra approval customer, cancellation/appeal result and verified final financial outcome, business-key dedup (including C vs cancellation), correlated refund suppression, stale reminder/push retry expiry, metadata allowlist. Existing topology binds NOTIFICATION_EVENTS dynamically. No external side effects/production.
- New additive Order migration `20261224150000_inspection_reminder_outbox` nullable marker; scanner locks Order and atomically records reminder + outbox only during final five minutes, excludes decided/resumed/disputed/expired. Native PG16 migration deploy twice succeeded, second no pending. Real PG concurrence 4 callers -> 1 reminder, real refund outbox purpose/decision verified. Payment integration 77/77 excluding 12 RabbitMQ tests.
- Regression Order/Payment/Notification 1201 pass / 88 skip; follow-up Notification 177 pass / 84 skip (real DB/broker tests not run locally). Typecheck and lint exit 0, 10 preexisting warnings outside scope; rollback Python suite 283 run / 2 skip, 0 fail. RED notification 6 failures and reminder 2 failures before implementation; GREEN after. Added PR CI step using existing isolated Notification Compose script for real DB + RabbitMQ; awaits CI.
- T10 remains IN_PROGRESS until required CI is green; T09 Mobile CI #51526605421 GREEN; Web/Admin untouched per owner. Next: review CI for this checkpoint, fix any true failures, then complete T09 Web/Admin, T11 matrix/outage/device, T12–T14 CR and release gates. Owner requested stop after push, no merge/deploy. Feature off.


### T10 — VERIFIED on exact remote checkpoint, 2026-12-24

- [PR CI #496](https://github.com/duyaivy/HANDY_GO/actions/runs/51541473461), head `af217e7a656aee6180aac9e594d2f9a45a3eabfd`, completed success. [Backend CI](https://github.com/duyaivy/HANDY_GO/actions/runs/51541473461/job/159291305000) ran Notification isolated PostgreSQL/RabbitMQ 261/261 (26 suites), including inspection dedup; Payment/Wallet/Order integration 89/89 (10 suites), including exactly-once fee credit after appeal expiry. Mobile pass, Frontend skipped. No production FCM, staging or device test inferred.

### T09 Web/Admin checkpoint — 2026-12-24

- Local code commit `7dd8a75a49353574f4b7cb177f2b68f1a3b97b71` from remote `af217e7a`. Catalog Admin add/edit/detail: missing/null retains existing behavior, zero explicit and valid; VND 0..9999999999, minimal PATCH, inline errors and existing 409 acknowledgment merge. Backend currently disallows null write, so clearing configured fee is blocked and explained explicitly. No new permission or route; proxy passes exact payload and Backend 401/403.
- Order/Dispute Admin: immutable snapshot, report and labeled evidence, financial pending vs confirmed, previous-status filters confirmed/cancelled; pre-repair dispute only resume/cancel and cancelled appeal only outcome, explicit valid/no-fee disposition, no ad hoc amount. Keep fingerprint and pending-retry payload including disposition across reload; legacy fingerprint unchanged.
- Environment: Linux Node 20.20.2 (Frontend CI Node 20), Next.js 16.3.5, npm ci lockfile. Node 24 baseline one AbortSignal mismatch, Node 20 base 302/302. RED: focused helpers 11 failed of 44 due missing feature. GREEN: focused service/dispute/order 129/129 across 10 suites before final edge-case tests. Full final `npm test` 327/327 across 34 suites (25 additional tests vs baseline), zero failed/skipped; `tsc --noEmit`, `npm run lint` (0 errors, 62 baseline warnings), `npm run build`, `git diff --check` all exit 0. Intermediate UI/summary failures were test selectors (tab role, whitespace normalization), fixed; final full suite pass. Tested with mocked network and UI components, no real device, Cloudinary or production requests.
- Self-review diff and contract checks: no identified blocking error in scope. Superpowers not installed, no independent reviewer used. T09 COMPLETED for implementation/local tests; do not mark VERIFIED or release until remaining real device/Cloudinary and broader T11 evidence; exact-head PR CI must pass first. No backend/migration changes, flag remains OFF; no merge/deploy.


### T11 cross-service checkpoint — 2026-12-24

- [PR CI #497](https://github.com/duyaivy/HANDY_GO/actions/runs/51593459607) complete success on remote head a4c948c8ca5fdb5e971cb8083d0e2faae91f83c3. Frontend, Backend, Mobile, HG64 Order to Tracking and CI Gate success, AI skipped. T09 implementation complete; T10 already verified.
- Local test commit be7453b4d43d8c46ad47d27e21368c9aecea2ed7. Native PostgreSQL 16.14 disposable, 6 separate databases and roles, loopback TCP (Unix socket blocked); generated all Prisma clients and applied 6 migrations sets. Payment/Wallet/Order real HTTP and actual ledger. Catalog guard/controller/client real HTTP + separate DB, external Cloudinary/Bidding verifier/Redis publisher mocked. No Docker/RabbitMQ available locally.
- Iterations 10/10 fee matrix, 14/14 lifecycle/ack/decision/timeout, 16/16 Wallet outage/refund/appeal. Final local commands: pnpm exec vitest run --config vitest.config.payment-integration.ts --exclude '**/cross-service-transport.int-spec.ts' -> 90/90 across 9 suites; pnpm exec vitest run apps/order-service/test/minimum-price-postgres.spec.ts -> 2/2; node --test scripts/tests/minimum-prices.test.mjs -> 1/1. No skips/failures in selected suites. pnpm run typecheck, pnpm run lint (0 errors, 10 existing warnings), scoped Oxlint and git diff --check passed. Collection of new transport and Notification tests succeeds but is not execution evidence.
- Tested real Wallet HTTP stop/restart during refund and settlement, lost acknowledgement fixture, exact operation/transfer IDs, fee hold on appeal and admin full refund, ordinary commission on completed A/B, extra 40k paid and cancellation refund 290k out of 340k, cancellation before order.created durable retry, stale events, Catalog changes and immutable snapshot.
- Added CI-only Payment consumer offline/restart around actual Order cancellation/outbox/RabbitMQ and Notification service offline/restart durable inspection event. Existing CI runs both suites. New exact-head result pending. Matrix [12-integration-evidence.md](12-integration-evidence.md) records TC01–TC32 evidence and limitations, not full end-to-end verification. No new production code/migrations, no real device/Cloudinary or independent phase T13 review. No merge/deploy.

### T11 CI teardown correction / T12 preliminary checks

- CI #498 on `27b8d43`: Mobile, Frontend, HG64 success, Backend/CI Gate failure. Backend unit 3010 pass/166 skip; pricing 2/2 + 1/1; Payment integration 103/103 assertions passed but 1 unhandled channel-close rejection, so TC23 remains gated and Notification was skipped. Wait for broker registration before closing the consumer; confirm durable queue offline/pending/restarted. Retry full CI, no suppress/skip.
- T12 preliminary mixed-version test: `pnpm exec vitest run apps/order-service/src/service-requests/service-requests.service.spec.ts` 57/57 (three new cases: missing/false/invalid uppercase activation flag with legacy Catalog contract). Scoped lint and transport test collection pass. Production env example and dev Compose document/wire default-off activation. Full regression and self-review pending; no production actions.


### T12–T14 final self-check (local)

- CI #499 exact `24088821` completed GREEN. T11 evidence matrix accepted with remaining explicit external/device blockers, T12 full regression verified on this prior exact head. Self-review P2 fixes are in the final cancellation patch; [review disposition](13-review-and-handoff.md).
- Final Backend: ordinary local suite **2990 pass / 195 skip**, 0 fail; typecheck/lint exit 0 (10 baseline warnings). HTTP+DTO+inspection focused **144/144**; native PostgreSQL/HTTP/ledger **90/90**, pricing **2/2 + 1/1**. Order mock-service HTTP E2E **34/34 across 2 suites** after adding missing Cloudinary alias to E2E config and aligning historical repeated-query assertion with existing documented multi-select acceptance (no query production change; previous main has same DTO). Direct cancellation fixtures now send trusted Gateway header.
- Mobile final targeted **63/63**, typecheck/scoped lint clean; full local **1293/1293** earlier in same work, typecheck/full lint clean. CI #499 Mobile 1291/1291 before final fixes. Web CI #499 327/327 and build; isolated local retry of unchanged review suite 39/39 after two concurrent test timeouts. Full exact final CI required.
- T14 documentation prepared and local production config validator / rollback tests passed. No staging, deployment, device/Cloudinary credentials. Feature stays OFF. Draft PR #145 updated with convention; final CI and formal independent review/release gates remain.


### Combined HG-106 rebase and regression — 24/12/2026

Owner requested 17 HG-106 commits on the HG-111 branch. See [integration handoff](14-offline-hg106-integration.md). Original refactor branch `2343ac23` unchanged; 17 rebased commits on `7c9273b`. Cross-flow security/compatibility patch requires live verified session, authoritative current report/extra-payment state, and no offline mutation. CI #500 tracking failure fixed in the isolated fixture (trusted Gateway header). Local combined backend 2990 pass/195 skip; native PG 90/90 and real pricing 2+1; Mobile final 1328/1328 (151 suites), cross tests 45/45; Web 327/327. New exact-head combined PR CI required; actual device/native rebuild, Cloudinary, staging and formal independent review still not verified. Feature OFF; no merge/deploy.
