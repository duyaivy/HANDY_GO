# HG-111 — Phê duyệt quyết định nghiệp vụ

**Duyệt triển khai:** APPROVED ngày 2026-12-23. Xem bằng chứng bên dưới. Các quyết định còn `PENDING` tiếp tục chặn công việc phụ thuộc.

| ID | Trạng thái | Đề xuất cần chốt | Ảnh hưởng nếu chưa duyệt |
| --- | --- | --- | --- |
| BD-01 | APPROVED | Thợ nhận đúng phí snapshot, commission 0 riêng cho phí khảo sát. Hoàn phần còn lại ngay khi đủ điều kiện; giữ phí đến hết 24h không tranh chấp, nếu dispute thì đợi Admin xử lý. | T07–T08 |
| BD-02 | APPROVED | Assigned Worker khai đã tới nơi, ảnh có receipt đúng owner, mô tả và lý do tăng giá hợp lệ. Không yêu cầu GPS/OTP MVP. Khách xác nhận khi từ chối; phản đối chuyển Dispute. Quá 30 phút không phản hồi sau báo cáo hợp lệ: hủy giữ phí snapshot, vẫn cho khiếu nại. Không timeout khi đã phản hồi/chờ phụ phí hoặc có dispute. | T04–T06; giải ngân chờ BD-01/06. |
| BD-03 | APPROVED | Hủy hợp lệ trước báo cáo hoặc do lỗi thợ: phí 0, hoàn phần đủ điều kiện. Sau báo cáo hợp lệ khách từ chối/hủy: giữ phí snapshot, hoàn phần còn lại; thợ muốn hủy chuyển Dispute. Khóa hủy khi debit/refund đang xử lý hoặc bất định. | T06–T08 |
| BD-04 | APPROVED | A chỉ khi thợ đề xuất giữ giá. Nếu tăng giá, khách chọn B (duyệt phụ phí) hoặc C (từ chối sửa); không mở vòng thương lượng thứ hai. Phản đối biên bản/phụ phí qua Dispute. | T05, T09 |
| BD-05 | APPROVED | Khách có thể retry cùng Extra Cost hoặc từ chối sửa nếu chưa thanh toán hay debit đã xác minh thất bại. Không đổi quyết định khi attempt pending/bất định; đã paid dùng luồng hủy riêng. | T05–T07 |
| BD-06 | APPROVED | Khách khiếu nại trước sửa hoặc trong 24h sau hủy; giữ phí khi dispute. Admin có thể cho tiếp tục bước kiểm tra hoặc kết luận hủy không phí khi lỗi thợ, giữ phí khi báo cáo hợp lệ. Không complete trực tiếp. | T06–T08 |
| BD-07 | APPROVED | Mốc áp dụng là publish. Kiểm tra lại draft, giá và recommendation theo chính sách tại publish. | T02–T03, T12 |
| BD-08 | APPROVED | RBAC Admin hiện tại, phí null giữ luồng cũ, phí 0 hoặc dương yêu cầu kiểm tra theo rollout. Xem nội dung duyệt bên dưới. | T01–T03, T14 |
| BD-09 | APPROVED | Chốt phí ở lần đọc Catalog phục vụ acceptProposal và lưu cùng Order. Checkout xác nhận terms đúng của Order. | T02–T03, T09 |

Khi duyệt, ghi bản ghi dạng `BD-xx | APPROVED | ngày | người duyệt | nguồn | nội dung chính xác` ở mục dưới. Khi thay đổi bản đã duyệt, giữ bản ghi cũ, thêm đề xuất mới vào [decision log](11-decision-log.md) và lấy xác nhận trước khi áp dụng.

## Bằng chứng phê duyệt

| Phạm vi | Trạng thái | Ngày | Người duyệt | Nguồn | Nội dung duyệt |
| --- | --- | --- | --- | --- | --- |
| Triển khai HG-111 | APPROVED | 2026-12-23 | Chủ feature HG-111 | Tin nhắn phê duyệt của chủ feature, mục 1 và 3 | Bắt đầu T01 và tiếp tục các task đủ dependency theo implementation plan. Không cần duyệt lại quyền triển khai sau mỗi task. Dừng phần phụ thuộc quyết định còn mở. Không tự động merge PR, deploy production hoặc chạy production migration. |
| BD-08 | APPROVED | 2026-12-23 | Chủ feature HG-111 | Tin nhắn phê duyệt của chủ feature, mục 2 | Chỉ Admin có quyền phù hợp theo RBAC hiện tại được cấu hình phí và quản lý kích hoạt. Dùng cấu hình và quyền hiện có, không thêm Feature Flag Service hoặc microservice. |
| BD-08, tiếp | APPROVED | 2026-12-23 | Chủ feature HG-111 | Cùng nguồn | `inspectionFee = null` giữ workflow cũ. `0` bắt buộc kiểm tra, miễn phí. Số dương bắt buộc kiểm tra và áp dụng phí. Không tự gán phí mặc định. |
| BD-08, tiếp | APPROVED | 2026-12-23 | Chủ feature HG-111 | Cùng nguồn | Không áp dụng hồi tố lên Order hiện có. Request đã publish trước kích hoạt giữ workflow cũ. Chốt snapshot khi tạo Order và giữ nguyên khi Admin đổi phí. |
| BD-08, tiếp | APPROVED | 2026-12-23 | Chủ feature HG-111 | Cùng nguồn | Chỉ bật production khi các service liên quan, Web Admin và Mobile sẵn sàng, integration và regression đạt, và chủ feature duyệt release. |
| BD-07 | APPROVED | 2026-12-23 | Chủ feature HG-111 | Xác nhận checkpoint T01, mục 1 | Tại publish lưu marker chính sách. Draft cũ publish sau kích hoạt và dịch vụ có phí khác null áp dụng Inspection, kể cả phí 0. Kiểm lại dữ liệu giá và recommendation liên quan, chặn dữ liệu cũ vượt guard, báo khách khi giá không hợp lệ. Request đã publish và Order có trước kích hoạt giữ workflow cũ. |
| BD-09 | APPROVED | 2026-12-23 | Chủ feature HG-111 | Xác nhận checkpoint T01, mục 2 | Đọc Catalog trực tiếp khi acceptProposal. Áp dụng cập nhật đã commit trước lần đọc. Cập nhật sau lần đọc áp dụng lần chốt kế tiếp. Không dùng distributed transaction. Ghi snapshot bất biến trong transaction tạo Order. Từ chối khi giá dưới phí, pricing thiếu hoặc sai đối với request đã bật. Giữ agreedPrice để hai bên thương lượng lại. |
| BD-09, tiếp | APPROVED | 2026-12-23 | Chủ feature HG-111 | Cùng nguồn | Checkout hiển thị tổng giá, phí snapshot đã bao gồm trong tổng, hoàn tiền khi hủy trước kiểm tra hợp lệ, hoàn tiền khi từ chối sau kiểm tra hợp lệ, xử lý lỗi thợ/Dispute và phiên bản. Lưu version, thời điểm xác nhận và customer ID. Chặn thanh toán khi xác nhận thiếu hoặc lệch snapshot/version của chính Order. Nội dung phụ thuộc nghiệp vụ hủy, hợp lệ và Dispute giữ theo BD liên quan. |
| BD-02 | APPROVED | 2026-12-24 | Chủ feature HG-111 | Xác nhận trực tiếp trong phiên tiếp tục HG-111 | Duyệt phương án BD-02 và bổ sung deadline 30 phút tính từ lúc lưu báo cáo hợp lệ; thông báo ngay và nhắc khi còn 5 phút; khách không phản hồi thì tự hủy, giữ phí khảo sát trong giá đã trả, khách vẫn có quyền khiếu nại sau timeout. Dừng timeout khi khách đã phản hồi/chờ thanh toán phụ phí hoặc dispute. Không tự thu thêm, không giải ngân ngoài chính sách BD-01/06. |
| BD-04 | APPROVED | 2026-12-24 | Chủ feature HG-111 | Xác nhận trực tiếp sau giải thích BD-04/05 | Duyệt phương án 1: giữ giá gốc chỉ nếu report retain_price; tăng giá chỉ B/C, không thương lượng lại; phản đối qua dispute. |
| BD-05 | APPROVED | 2026-12-24 | Chủ feature HG-111 | Cùng nguồn | Retry cùng Extra Cost hoặc từ chối sửa khi chưa thanh toán/FAILED đã xác minh; pending/unknown khóa đổi quyết định, paid qua hủy riêng. T05 chỉ thực thi A/B, C và tiền ở T06–T08. |

| BD-03/06 | APPROVED | 2026-12-24 | Chủ feature HG-111 | Xác nhận trực tiếp: “đúng, chốt luôn em ơi” sau bảng đề xuất BD-03/06 | Duyệt toàn bộ bảng hủy và dispute như trên, cửa sổ 24h, không bỏ qua nghiệp vụ. Backend và Mobile trước Web Admin/FE. BD-01 được duyệt riêng ở dòng sau. |
| BD-01 | APPROVED | 2026-12-24 | Chủ feature HG-111 | Trả lời trực tiếp câu hỏi BD-01 | Thợ nhận đúng phí snapshot, không commission; hoàn phần còn lại ngay khi đủ điều kiện, giữ phí đến hết 24h không tranh chấp (nếu dispute thì đợi Admin xử lý). |
