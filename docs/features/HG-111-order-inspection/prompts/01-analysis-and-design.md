# Phase 1 — Phân tích và thiết kế · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Khôi phục baseline Phase 1, chốt các thay đổi được giao và đưa kế hoạch ra duyệt.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [01-source-code-analysis.md](../01-source-code-analysis.md), [02-architecture-design.md](../02-architecture-design.md), [04-api-event-contracts.md](../04-api-event-contracts.md), [11-decision-log.md](../11-decision-log.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng brainstorming khi nghiệp vụ hoặc kiến trúc thay đổi đáng kể, writing-plans cho kế hoạch, verification-before-completion để kiểm hồ sơ. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. Có checkout của baseline hoặc ref thực tế để đối chiếu. Phân tích Phase 1 đã có trong hồ sơ.
- Trong phạm vi. Đối chiếu chỗ đã thay đổi, ghi BD còn mở và freeze contract sau khi duyệt.
- Ngoài phạm vi. Viết mã sản phẩm, chạy migration hoặc lặp lại toàn bộ Phase 1.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. Xác minh baseline; đọc risk P1/P2/P3; cập nhật ma trận quyết định và plan; kiểm các liên kết và tệp nguồn.
3. Kiểm Git diff, link docs, độ phủ TC01–TC32 và cổng phê duyệt. Ghi test sản phẩm là chưa chạy nếu chỉ sửa docs.

## Nghiệm thu

Có bằng chứng cho hiện trạng và các quyết định được ghi đúng trạng thái. Plan ghi rõ next task và dependency.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng khi hồ sơ sẵn sàng duyệt hoặc thiếu quyết định bắt buộc. Chỉ bắt đầu T01 khi đã được phép. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
