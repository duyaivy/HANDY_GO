# Phase 6 — Kiểm thử tích hợp · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Xác minh end-to-end qua sáu service và chứng minh recovery thực tế.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [04-api-event-contracts.md](../04-api-event-contracts.md), [05-database-migrations.md](../05-database-migrations.md), [07-testing-plan.md](../07-testing-plan.md), [08-deployment-rollback.md](../08-deployment-rollback.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng executing-plans, test-driven-development cho test mới, systematic-debugging khi lỗi, verification-before-completion. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. T01–T10 có bằng chứng, môi trường disposable, từng DB service và RabbitMQ sẵn sàng.
- Trong phạm vi. T11: happy/negative, race, duplicate, out-of-order, crash sau commit, Payment/Wallet/Notification outage và đối soát.
- Ngoài phạm vi. Chạy fault injection production hay ghi kết quả mock thành end-to-end thành công.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. Lập fixture; chạy các TC chưa có bằng chứng; dừng/khởi động service test; replay event có kiểm soát; đối chiếu IDs và ledger; ghi test thất bại và fix.
3. Chạy command T11 và matrix 07. Lưu SHA, command, kết quả, transfer IDs đã ẩn thông tin nhạy cảm, giới hạn môi trường.

## Nghiệm thu

Xác định bằng chứng đủ cho từng TC, mọi lỗi trọng yếu đã xử lý hoặc BLOCKED với bước tiếp theo.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng phase khi mọi TC thuộc tích hợp có bằng chứng đạt, hoặc blocker thật sự ngăn chạy. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
