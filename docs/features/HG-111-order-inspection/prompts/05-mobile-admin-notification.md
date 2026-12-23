# Phase 5 — Mobile, Admin và Notification · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Đưa contract inspection vào màn hiện có và thông báo bất đồng bộ.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [04-api-event-contracts.md](../04-api-event-contracts.md), [07-testing-plan.md](../07-testing-plan.md), [08-deployment-rollback.md](../08-deployment-rollback.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng executing-plans hoặc subagent-driven-development theo quyền, test-driven-development, verification-before-completion. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. HTTP/event contract đã duyệt; T09–T10 đủ dependencies. Đọc frontend AGENTS và hướng dẫn Next.js local trước khi code Web.
- Trong phạm vi. T09–T10: upload/report/decision, checkout acknowledgement, refund breakdown, Admin config và Notification.
- Ngoài phạm vi. Thêm Admin module riêng, redesign UI, tự thu tiền hoặc dựa vào UI cho phân quyền.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. Dùng component, hook, API client hiện có; kiểm route/proxy; nối notification contract, recipient, retry; kiểm trạng thái loading/error/pending/legacy.
3. Chạy suites mobile/web/notification trong plan, case TC25 retry, checkout thiếu ack, lỗi upload, start chưa được phép và refund pending.

## Nghiệm thu

Hai vai trò Mobile và Admin thực hiện đúng luồng, Notification dedup và không chặn Order/Payment.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng phase khi UI/event verification có bằng chứng, đưa outage thực sang T11 nếu chưa có stack. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
