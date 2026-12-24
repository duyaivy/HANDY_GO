# HG-111 — Handoff context

**Mốc 2026-12-24.** Thư mục này là điểm phục hồi giữa các phiên. Dùng tracker cho chi tiết task, dùng file này cho hành động kế tiếp.

| Trường | Trạng thái |
| --- | --- |
| Current branch | `feature/HG-111_order_inspection`, theo dõi `origin/feature/HG-111_order_inspection`. |
| Base commit | `ed394804b2053ccdcafcdaf179fd5dfd9046d51e` |
| Latest relevant commit | `a8c84da70bf267af955765b9573f76a4ae9d0394` (T04 local), sau T03 `81a660b5`, T02 `e985f7c6`, T01 `87223e35`. |
| Current phase | Phase 3, T04 VERIFIED; T05 BLOCKED. |
| Completed | Phase 1; T01–T04 VERIFIED. Xem [tracker](09-progress-tracker.md). |
| In progress | Không có task đang chạy. |
| Uncommitted changes | Không có sau commit checkpoint tài liệu T04. Local branch ahead origin, chưa push. |
| Pending migrations | T01–T04 verified PGlite; T04 migration Order `20261224083000_add_order_inspections` có deploy/status và legacy fixture đạt. Chưa apply staging/production. |
| API/event contracts | T01–T03 như [04](04-api-event-contracts.md). T04 POST inspection có Trusted Gateway, report bất biến, ảnh owner verified, Extra Cost pending liên kết, detail projection, deadline và outbox `order.inspection.reported`. T05–T10 vẫn phải thực hiện quyết định/timeout/hậu khiếu nại/thanh toán/thông báo. |
| Approved business decisions | BD-02 và BD-07–09, quyền triển khai đã APPROVED; [03](03-business-decisions.md). BD-02 bổ sung timeout 30 phút và quyền dispute sau timeout. |
| Unresolved decisions | BD-04/05 chặn T05; BD-01/03/06 và dependency chặn T06–T08. |
| Known bugs và conflicts | Feature chưa hoàn thiện, giữ off. Đơn enabled chưa được start/cancel chung cho đến dedicated decision/disposition; chưa thử Cloudinary thật, concurrency PostgreSQL thực tại T11. |
| Failed tests | T04 GREEN 714 pass, 4 skip, 0 fail; typecheck/lint exit 0, lint toàn backend có 10 warning ngoài scope. Chi tiết tại [tracker](09-progress-tracker.md). |
| Blocking issues | T05 cần chủ feature chốt BD-04 (giữ giá sau đề xuất tăng) và BD-05 (đổi sang C sau một thất bại debit đã xác minh). Không tự suy chính sách hủy/settlement/dispute BD-01/03/06. |
| Exact next action | Duyệt BD-04/05 và ghi bằng chứng vào 03. Đọc 06 và prompt Phase 3, mở T05, viết RED cho decision A/B + guard Extra Cost. T06 bổ sung timeout đã duyệt, T10 nhắc 5 phút, T09 terms trước checkout. Giữ production off. |

## Lệnh kiểm trạng thái

```sh
git status --short --branch
git branch --show-current
git rev-parse HEAD
git worktree list
git log -12 --oneline
git diff --stat
git diff --cached --stat
```

Đọc theo [resume](prompts/00-resume-project.md): AGENTS áp dụng, SKILL.md, README, 00, 03, 06, 09, 10 rồi 04/07 và prompt task. Nếu hồ sơ chưa có trong môi trường mới, chuyển toàn bộ thư mục hoặc commit được phép sang đúng checkout. Không ghi đè thay đổi local.

## Khi cập nhật handoff

Sau mỗi milestone hoặc trước khi rời phiên, ghi SHA, files còn dở, migration status, hợp đồng thay đổi, test đã chạy, lỗi test thật, quyền bị chặn và lệnh kế tiếp. Tệp này dẫn tới bảng chính sách/tracker để tránh sao chép lịch sử. Không lưu secrets, credentials, tokens hoặc thông tin kết nối production.
