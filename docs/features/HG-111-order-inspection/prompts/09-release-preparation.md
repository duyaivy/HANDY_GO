# Phase 9 — Chuẩn bị release · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Chuẩn bị runbook, acceptance report, staging verification và demo.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [05-database-migrations.md](../05-database-migrations.md), [07-testing-plan.md](../07-testing-plan.md), [08-deployment-rollback.md](../08-deployment-rollback.md), [11-decision-log.md](../11-decision-log.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng verification-before-completion, finishing-a-development-branch áp dụng cho bàn giao theo quyền đã cấp. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. T13 đã xác minh, BD-08 được duyệt, có quyền rõ ràng cho staging nếu chạy.
- Trong phạm vi. T14: migration/rollout/activation/rollback, known limitations, demo và báo cáo nghiệm thu.
- Ngoài phạm vi. Tự merge, push, kích hoạt production, deploy production, chạy production migration.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. Ghim SHA và evidence; diễn tập staging nếu được phép; đi qua runbook, trạng thái legacy và recovery; lập acceptance report và các bước yêu cầu người duyệt.
3. Chạy validator release theo plan và xác minh staging. Nếu staging chưa thể chạy, ghi phạm vi unverified và blocker.

## Nghiệm thu

Checklist release, rollback và demo đầy đủ, kết quả test thực tế, P1/P2 blocking bằng 0 trước khi đề nghị phát hành.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng ở bàn giao release. Chờ quyền riêng cho bất kỳ thao tác production nào. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
