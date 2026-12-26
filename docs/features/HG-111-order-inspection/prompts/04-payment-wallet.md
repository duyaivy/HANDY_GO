# Phase 4 — Payment và Wallet · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Bảo toàn tiền và truy vết được hoàn, giải ngân và phục hồi.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [02-architecture-design.md](../02-architecture-design.md), [04-api-event-contracts.md](../04-api-event-contracts.md), [05-database-migrations.md](../05-database-migrations.md), [07-testing-plan.md](../07-testing-plan.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng test-driven-development, systematic-debugging cho mọi failure bất ngờ, verification-before-completion, executing-plans hoặc subagent-driven-development theo quyền. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. T03/T06 đã được xác minh, BD-01/03/05/06 đã duyệt, stack test có database riêng và wallet test funds.
- Trong phạm vi. T07–T08: refund intent, escrow entitlement, commission, settlement claim, pending/late debit, ledger lookup và reconciliation.
- Ngoài phạm vi. Tự duyệt commission, backfill fees, can thiệp giao dịch hoặc quỹ production.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. Viết RED cho mỗi nhánh tiền; reserve dưới cùng khóa; đối soát refund trước settlement; dùng đúng operation ID; inject timeout/crash/duplicate; chỉ finalize khi ledger đã xác minh.
3. Chạy unit và payment integration theo plan, đối chiếu TC04–06, 09–11, 21–24, 26–32 và bút toán. Đưa failure chưa xác định vào BLOCKED.

## Nghiệm thu

Một lần hoàn/giải ngân, đúng gross/net theo duyệt, escrow không âm, có bằng chứng recovery và reconciliation.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng phase khi đủ bằng chứng tiền. Nếu ledger hoặc commission không thể xác minh, giữ BLOCKED và feature tắt. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
