# Phase 3 — Order Inspection · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Chốt snapshot và điều kiện checkout/start, ghi báo cáo, quyết định và hủy/dispute có cấu trúc.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [02-architecture-design.md](../02-architecture-design.md), [04-api-event-contracts.md](../04-api-event-contracts.md), [05-database-migrations.md](../05-database-migrations.md), [07-testing-plan.md](../07-testing-plan.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng executing-plans hoặc subagent-driven-development theo quyền, test-driven-development, systematic-debugging khi sai, verification-before-completion. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. T01–T02 đủ bằng chứng, BD liên quan T03–T06 đã duyệt.
- Trong phạm vi. T03–T06: accept, acknowledgement, ảnh, Extra Cost liên kết, guard, decision C, disposition/dispute.
- Ngoài phạm vi. Giải ngân và refund execution theo nhánh mới, giao diện mới, thay toàn bộ state machine.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. Theo T03–T06, giữ API legacy, viết test race và ownership trước; lưu decision cùng outbox; giao purpose/id contract cho Payment.
3. Chạy các lệnh T03–T06, TC01–03, 07–20 và 26 theo ma trận. Kiểm concurrency trên DB test tại T11 nếu chưa có stack.

## Nghiệm thu

Snapshot bất biến, đúng actor, no-ack không debit, no approval/no paid không start, hủy/dispute có disposition.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng phase khi các gate pass hoặc còn chính sách chưa duyệt. Giữ feature tắt nếu settlement chưa có. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
