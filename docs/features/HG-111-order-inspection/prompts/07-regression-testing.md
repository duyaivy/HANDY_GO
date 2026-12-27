# Phase 7 — Kiểm thử hồi quy · HG-111

## Vai trò và bối cảnh

Bạn là Senior Software Engineer/Solution Architect thực hiện HG-111, Order Inspection & Conditional Inspection Fee, trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Hệ thống dùng SOA, database riêng từng service, REST, RabbitMQ và Outbox. Hồ sơ canonical tại `docs/features/HG-111-order-inspection/`. Làm việc bằng mã và định danh tiếng Anh, báo cáo tiếng Việt.

## Mục tiêu phase

Chứng minh hành vi legacy và các tính năng bị tác động giữ tương thích.

## Tài liệu bắt buộc và kỹ năng

Đọc AGENTS.md áp dụng tại repo và vùng sửa. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định](../03-business-decisions.md), [plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md), [handoff](../10-handoff-context.md) và [01-source-code-analysis.md](../01-source-code-analysis.md), [04-api-event-contracts.md](../04-api-event-contracts.md), [07-testing-plan.md](../07-testing-plan.md). Kiểm file SKILL.md đã cài và đọc `using-superpowers` cùng executing-plans, systematic-debugging khi lỗi, test-driven-development khi sửa regression, verification-before-completion. Nếu thiếu skill, ghi tên và tình trạng thực tế. Mở [resume](00-resume-project.md) để đối chiếu Git và mốc đã xác minh.

## Điều kiện và phạm vi

- Điều kiện đầu vào. T11 đã xác minh và có fixture baseline trước rollout.
- Trong phạm vi. T12: luồng cũ, payload cũ, mixed-version, CI, backend, Mobile và Web.
- Ngoài phạm vi. Làm sạch nợ kỹ thuật ngoài HG-111 hoặc bỏ test chỉ để xanh.

## Thực hiện

1. Kiểm `git status --short --branch`, `git rev-parse HEAD`, commit range và source. Chọn đúng task chưa xác minh theo tracker và dependency. Giữ thay đổi của người khác.
2. So sánh baseline, chạy CI tương ứng, thử snapshot null/fee 0/payload cũ, phân loại regression thật, sửa với RED/GREEN và rerun.
3. Chạy hồi quy đầy đủ trong 07. Ghi pass/fail/skip thực tế, lý do và khác biệt baseline.

## Nghiệm thu

Không có lỗi hoặc skip chưa giải quyết ở dòng tiền, quyền, legacy và client compatibility.

## Cập nhật tiến độ và bàn giao

Sau mỗi task, commit hoặc milestone, cập nhật tracker bằng ID, branch, SHA, PR nếu có, command, kết quả pass/fail/skip, blocker và next action. Cập nhật handoff trước khi dừng. Ghi quyết định mới ở decision log, không đổi trạng thái BD nếu thiếu bằng chứng phê duyệt. Không lưu secrets. Để người tiếp theo bắt đầu bằng đúng command, path và task, tránh bắt đầu lại task có bằng chứng.

## Điều kiện dừng

Dừng phase sau báo cáo có bằng chứng, chuyển review T13. Không tự reset, stash, checkout, ghi đè thay đổi, push, merge hoặc deploy production.
