# HG-111 — Order Inspection & Conditional Inspection Fee

**Jira:** HG-111 · **Ưu tiên:** High · **Hạn release:** 27/12/2026

HANDY_GO bổ sung bước kiểm tra trước khi sửa để xác nhận tình trạng thực tế, giảm tranh chấp và trả công cho thợ khi khách dừng sửa sau một lần kiểm tra hợp lệ. Phí kiểm tra nằm trong giá đã thỏa thuận.

**Hiện trạng.** Phân tích Phase 1 đã được lưu theo mã nguồn tại `ed394804`. Chủ feature đã duyệt triển khai và BD-08. Từng task áp dụng các quyết định đã duyệt trong phạm vi của mình. Xem [tracker](09-progress-tracker.md) và [handoff](10-handoff-context.md).

| Tài liệu | Nội dung |
| --- | --- |
| [00 · Business requirements](00-business-requirements.md) | Yêu cầu, phạm vi, tiêu chí nghiệm thu |
| [01 · Source code analysis](01-source-code-analysis.md) | Baseline, nguồn đối chiếu và rủi ro |
| [02 · Architecture design](02-architecture-design.md) | Thiết kế đề xuất và sơ đồ |
| [03 · Business decisions](03-business-decisions.md) | Chính sách và bằng chứng phê duyệt |
| [04 · API and event contracts](04-api-event-contracts.md) | Contract hiện có và contract đề xuất |
| [05 · Database migrations](05-database-migrations.md) | Schema, dữ liệu legacy và xác minh |
| [06 · Implementation plan](06-implementation-plan.md) | Kế hoạch canonical theo Superpowers writing-plans |
| [07 · Testing plan](07-testing-plan.md) | TC01–TC32, hồi quy và bằng chứng |
| [08 · Deployment and rollback](08-deployment-rollback.md) | Staging, bật tính năng, rollback, demo |
| [09 · Progress tracker](09-progress-tracker.md) | Trạng thái theo phase và task |
| [10 · Handoff context](10-handoff-context.md) | Điểm tiếp tục và lệnh xác minh |
| [11 · Decision log](11-decision-log.md) | Quyết định thiết kế và lịch sử thay đổi |
| [12 · Integration evidence](12-integration-evidence.md) | Ma trận TC01–TC32, bằng chứng T11 và các blocker |
| [13 · Self-review and handoff](13-review-and-handoff.md) | Findings, regression, release gates và bàn giao |
| [14 · Offline-first integration](14-offline-hg106-integration.md) | Rebase HG-106, guards, combined regression và native release gate |

## Thứ tự thực hiện

1. [Phân tích và duyệt thiết kế](prompts/01-analysis-and-design.md)
2. [Catalog và Bidding](prompts/02-catalog-bidding.md)
3. [Order Inspection](prompts/03-order-inspection.md)
4. [Payment và Wallet](prompts/04-payment-wallet.md)
5. [Mobile, Admin và Notification](prompts/05-mobile-admin-notification.md)
6. [Tích hợp](prompts/06-integration-testing.md)
7. [Hồi quy](prompts/07-regression-testing.md)
8. [Code review](prompts/08-code-review.md)
9. [Chuẩn bị release](prompts/09-release-preparation.md)

## Tiếp tục phiên khác

Mở repository hoặc worktree chứa hồ sơ này, dùng [prompt resume](prompts/00-resume-project.md), rồi chọn prompt phase theo task trong tracker. Đọc trạng thái phê duyệt và đối chiếu Git trước khi sửa. Tài liệu ưu tiên đường dẫn tương đối để dùng được trên máy khác. Quyền triển khai hay phát hành cần đến từ người dùng.

Các mốc ban đầu: 22–24/12 triển khai, 25/12 tích hợp, 26/12 hồi quy và sửa lỗi, 27/12 phát hành sau duyệt, 28/12 code freeze và diễn tập, 29/12 trình bày. Với hai developer, Phase 1 ước lượng 9–12 ngày công. Mốc release phụ thuộc thời điểm duyệt và bằng chứng nghiệm thu.
