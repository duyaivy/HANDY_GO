# HG-111 — Progress tracker

**Cập nhật:** 2026-12-23 · **Branch dự kiến:** `feature/HG-111_order_inspection` · **Baseline:** `ed394804b2053ccdcafcdaf179fd5dfd9046d51e`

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
| 2 · Catalog và Bidding | BLOCKED | T01–T02 | Duyệt triển khai và BD của task đầu. |
| 3 · Order Inspection | NOT_STARTED | T03–T06 | Sau Catalog/Bidding và BD liên quan. |
| 4 · Payment và Wallet | NOT_STARTED | T07–T08 | Sau disposition contract và duyệt tài chính. |
| 5 · Mobile, Admin, Notification | NOT_STARTED | T09–T10 | Sau contract tương ứng. |
| 6 · Integration Testing | NOT_STARTED | T11 | Chuẩn bị stack cô lập và evidence. |
| 7 · Regression Testing | NOT_STARTED | T12 | Sau T11. |
| 8 · Code Review | NOT_STARTED | T13 | Sau T11–T12. |
| 9 · Release Preparation | NOT_STARTED | T14 | Sau review, staging và quyền phát hành. |

## Theo task

Ký hiệu `—` là chưa có dữ liệu. Nhánh `HG-111 local` dưới đây là `feature/HG-111_order_inspection`, chưa phải remote/PR. Các cột SHA, PR, test cập nhật ngay sau task, commit hoặc phase milestone.

| Task | Status | Dependency | Assignee | Branch | Commit | PR | Test command | Result | Còn lại | Next action | Last updated |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T01 | BLOCKED | Duyệt triển khai, BD-08 | — | HG-111 local | — | — | — | Chưa chạy | Chủ feature duyệt | Bắt đầu RED Catalog theo plan khi đủ điều kiện | 2026-12-23 |
| T02 | NOT_STARTED | T01, BD-07–09 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task floor | 2026-12-23 |
| T03 | NOT_STARTED | T02, BD-07–09 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task snapshot/ack | 2026-12-23 |
| T04 | NOT_STARTED | T03, BD-02 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task report/evidence | 2026-12-23 |
| T05 | NOT_STARTED | T04, BD-02/04/05 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task decision/extra | 2026-12-23 |
| T06 | NOT_STARTED | T05, BD-02–06 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task disposition/dispute | 2026-12-23 |
| T07 | NOT_STARTED | T03, T06, BD-01/03/05/06 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task refund intent | 2026-12-23 |
| T08 | NOT_STARTED | T07, BD-01/06 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task settlement/recovery | 2026-12-23 |
| T09 | NOT_STARTED | T01–T06, T08, BD-02/04/05/08/09 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task Mobile/Admin | 2026-12-23 |
| T10 | NOT_STARTED | T04–T08 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Mở task Notification | 2026-12-23 |
| T11 | NOT_STARTED | T01–T10 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Chạy matrix tích hợp | 2026-12-23 |
| T12 | NOT_STARTED | T11 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Chạy hồi quy/compatibility | 2026-12-23 |
| T13 | NOT_STARTED | T11–T12 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Chuẩn bị review package | 2026-12-23 |
| T14 | NOT_STARTED | T13, BD-08/09 | — | HG-111 local | — | — | — | Chưa chạy | Dependencies | Diễn tập staging và bàn giao | 2026-12-23 |

## Bằng chứng chuẩn bị hồ sơ

Phân tích Phase 1 đối chiếu nguồn tại baseline trong 01. Commit bàn giao chỉ chứa tài liệu. Lấy SHA bằng `git log -1 --format=%H -- docs/features/HG-111-order-inspection`. Chưa có commit triển khai, PR hay báo cáo test sản phẩm. Bằng chứng bàn giao hồ sơ gồm kiểm kê 23 tệp, đường dẫn nội bộ, TC01–TC32, 14 task và 6 khối Mermaid. Đây là kiểm tra cấu trúc/độ phủ tài liệu. Khi phát sinh test, ghi dạng `[ngày] TASK — SHA — command — môi trường — pass/fail/skip — evidence — next action`.
