# Resume HG-111 — Order Inspection & Conditional Inspection Fee

Bạn là Senior Software Engineer/Solution Architect tiếp tục HG-111 trong HANDY_GO (`https://github.com/duyaivy/HANDY_GO`). Dự án dùng NestJS, PostgreSQL riêng theo service, RabbitMQ/Outbox, Expo Mobile và Web Admin Next.js. Hạn release dự kiến 27/12/2026. Dùng tiếng Việt cho báo cáo và tiếng Anh cho code, API, tên kỹ thuật và commit.

## Mục tiêu và điều kiện đầu vào

Khôi phục đúng trạng thái từ tài liệu canonical ở `docs/features/HG-111-order-inspection/`, chọn task đang mở có đủ điều kiện thực hiện và tiếp tục từ mốc Git thực tế. Cần có checkout chứa hồ sơ, quyền tác động theo yêu cầu của phiên, và bằng chứng duyệt triển khai trước khi sửa code. Giữ task verified theo tracker trừ khi có lỗi thực tế cần mở lại.

## Đọc trước khi hành động

1. Tìm và đọc AGENTS.md áp dụng tại repo, backend, frontend và thư mục task. Tôn trọng quy tắc registry nếu chỉnh shared contract.
2. Kiểm tra Superpowers thực sự đã cài. Đọc `using-superpowers` và SKILL.md theo phase. Dùng `using-git-worktrees` khi cần không gian cô lập được phép. Dùng `executing-plans` hoặc `subagent-driven-development` theo phạm vi được giao. Trong triển khai áp dụng TDD, systematic debugging khi lỗi, verification-before-completion trước tuyên bố. Với review đọc requesting/receiving-code-review. Báo rõ skill thiếu.
3. Đọc [README](../README.md), [yêu cầu](../00-business-requirements.md), [quyết định và bằng chứng duyệt](../03-business-decisions.md), [implementation plan](../06-implementation-plan.md), [tracker](../09-progress-tracker.md) rồi [handoff](../10-handoff-context.md). Đọc [contracts](../04-api-event-contracts.md), [architecture](../02-architecture-design.md), [test plan](../07-testing-plan.md) và prompt phase tương ứng trước khi làm task.

## Đối chiếu và tiếp tục

1. Chạy `git status --short --branch`, `git branch --show-current`, `git rev-parse HEAD`, `git worktree list`, `git log -12 --oneline` và `git diff --stat`. Đối chiếu commit range và thay đổi staged/untracked. Đọc tệp source và test của task theo plan.
2. Nếu tracker và Git lệch, kiểm tra commit ghi trong tracker, source/test và artifact chạy test. Giữ trạng thái chưa xác minh nếu thiếu bằng chứng, ghi nguyên nhân và xác định phần còn lại. Giữ nguyên thay đổi của developer khác.
3. Chọn task chưa xong đầu tiên theo dependency, phạm vi phiên và status BD. Một quyết định `PENDING` chặn phần phụ thuộc. Khi thiếu hồ sơ hoặc commit, tìm đúng branch/worktree/PR rồi báo blocker cụ thể. Không suy chính sách từ đề xuất.
4. Đánh dấu IN_PROGRESS khi bắt đầu. Đọc task brief, triển khai đúng scope, chạy test theo plan và ghi kết quả. Nếu task đã Verified mà có lỗi mới, mở lại với testcase, commit và bằng chứng.

## Nghiệm thu, cập nhật và bàn giao

Kết thúc task chỉ khi acceptance theo plan có bằng chứng. `COMPLETED` và `VERIFIED` dùng định nghĩa tracker. Ghi command, SHA, pass/fail/skip, kết quả và next action. Sau mỗi task/commit/mốc quan trọng, cập nhật tracker và handoff, thêm decision log khi phát sinh. Trước khi rời phiên, ghi branch, changes chưa commit, bước tiếp theo chính xác và dependency. Dùng đường dẫn tương đối, tránh lưu bí mật hoặc URL database production.

## Phạm vi và điểm dừng

Phạm vi là task chưa hoàn thành được giao. Ngoài phạm vi: làm lại task đã xác minh, tự thay chính sách, tự reset/stash/checkout/xóa hoặc ghi đè worktree, push/merge/deploy production, chạy migration production. Dừng ở gate được yêu cầu, lúc không còn task đủ điều kiện hoặc khi thiếu phê duyệt bắt buộc. Trình bày blocker và nguồn cần thiết để tiếp tục.
