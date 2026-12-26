# Phase 2 — Catalog và Bidding · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Cấu hình phí per-service và chặn giá dưới phí ở mọi đường thương lượng.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [04-api-event-contracts.md](../04-api-event-contracts.md), [05-database-migrations.md](../05-database-migrations.md), [07-testing-plan.md](../07-testing-plan.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng using-git-worktrees tại lúc bắt đầu nếu cần, executing-plans hoặc subagent-driven-development theo quyền, test-driven-development, verification-before-completion. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. Duyệt triển khai, task dependencies T01/T02 và BD-07–09 theo plan.
- Trong phạm vi. T01–T02: schema Catalog, quyền Admin API, pricing internal, marker publish, bidding và proposal floor.
- Ngoài phạm vi. Order snapshot, UI Admin, Payment settlement, bật production.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. Bắt đầu T01 RED/GREEN; migrate DB test; giữ field additive; thực hiện T02 cho submit/revise/proposal và check null/0; bàn giao Bidding contract cho T03.
3. Chạy Catalog/Bidding/Order tests theo plan. Xác minh TC08/09, cạnh tranh TC19 và compatibility. Ghi lệnh migration chỉ trên DB test.

## Nghiệm thu

Fee hợp lệ và quyền đúng, below floor bị chặn, bid bằng fee khi sàn cho phép, legacy đi tiếp.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng phase sau T02 hoặc khi phát hiện contract chưa duyệt làm chặn đúng task. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
