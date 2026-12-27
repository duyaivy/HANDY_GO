# Phase 8 — Code review · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Review độc lập theo rủi ro và bằng chứng, xác định điều kiện qua gate.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [02-architecture-design.md](../02-architecture-design.md), [03-business-decisions.md](../03-business-decisions.md), [04-api-event-contracts.md](../04-api-event-contracts.md), [07-testing-plan.md](../07-testing-plan.md), [11-decision-log.md](../11-decision-log.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng requesting-code-review, receiving-code-review, verification-before-completion; dùng reviewer/agent theo quyền được giao. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. T11–T12 có evidence, biết base/head và phạm vi branch.
- Trong phạm vi. T13: P1 Critical, P2 Major, P3 Minor và follow-up. Review quyền, state, transaction, migration, ledger và lỗi phục hồi.
- Ngoài phạm vi. Approve khi còn P1/P2 blocking, tự merge, gửi review ra ngoài khi thiếu quyền.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. Chuẩn bị package base/head, spec và Review Focus; nhận findings; kiểm từng nhận xét bằng source/test; sửa có RED/GREEN; ghi outcome và owner.
3. Chạy git diff --check và chính xác các suite bị tác động. Xác nhận bằng chứng mới trước khi ghi pass.

## Nghiệm thu

Không còn P1/P2 blocking; P3/follow-up có trạng thái, bằng chứng và owner.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng khi review gate đạt hoặc còn blocking được ghi rõ. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
