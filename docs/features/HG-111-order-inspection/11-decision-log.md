# HG-111 — Decision log

| ID | Ngày | Bối cảnh và vấn đề | Phương án xem xét | Phương án đề xuất và lý do | Đánh đổi | Trạng thái | Phạm vi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DL-01 | 2026-12-23 | Kiểm tra cần quyền vào cửa trước bắt đầu | Thêm OrderStatus, phụ trạng thái trong confirmed | Giữ confirmed, suy điều kiện từ biên bản và quyết định để giữ projection hiện hành | Tập trung guard trong Order để tránh lệch giữa API | PROPOSED | Order, Tracking, Mobile |
| DL-02 | 2026-12-23 | Giá thay đổi khi thương lượng | Chốt ở publish, accept, checkout | Chốt tại lần tạo Order khi thợ accept, đối chiếu checkout với snapshot | Có thể phải thương lượng lại nếu bid cũ thấp hơn phí mới, mốc read cần duyệt BD-09 | PROPOSED | Catalog, Bidding, Order, Payment |
| DL-03 | 2026-12-23 | Hủy kiểm tra có hai bước dịch chuyển tiền | Dùng completion thường, giao dịch bù riêng, refund trước settlement kiểm tra | Dùng hủy có disposition và claim theo mục đích, hoàn trước rồi giải ngân để khớp escrow | Cần lưu kết quả trung gian và hỗ trợ phục hồi | PROPOSED | Order, Payment, Wallet |
| DL-04 | 2026-12-23 | Tái sử dụng ảnh và phụ phí trước sửa | Mở toàn bộ API in_progress cho confirmed, hoặc mở hẹp theo report | Gắn ảnh và extra cost vào báo cáo, giữ đường sửa thường | Có thêm trường liên kết và guard tại checkout/consumer | PROPOSED | Order, Gateway, Mobile |
| DL-05 | 2026-12-23 | Tiếp tục giữa các phiên | Tài liệu rời theo cuộc chat, hoặc hồ sơ canonical trong nhóm feature | Dùng đường dẫn HG-111 user yêu cầu cho spec, plan và prompt, dùng liên kết tương đối | Các tài liệu trạng thái cần cập nhật sau mỗi mốc | DOCUMENTATION | Hồ sơ HG-111 |
| DL-06 | 2026-12-23 | Phê duyệt triển khai và kích hoạt | Cấu hình hiện tại hoặc thêm hệ thống feature flag | Dùng cấu hình và RBAC hiện tại, triển khai theo dependency, giữ activation production sau gate release | Giữ chính sách legacy và phân biệt phí null, 0, dương | APPROVED | [BD-08 và bằng chứng phê duyệt](03-business-decisions.md) |

| DL-07 | 2026-12-23 | Chọn chính sách cho draft tại thời điểm publish | Dùng mốc tạo draft hoặc publish | Publish chốt marker và revalidate giá, recommendation | Draft cũ có thể phải được xem lại trước publish | APPROVED | BD-07 |
| DL-08 | 2026-12-23 | Chốt phí và xác nhận checkout | Dùng giá hiện hành lúc checkout hoặc snapshot lúc accept | Đọc Catalog tại accept, ghi snapshot/phiên bản trong transaction Order, đối chiếu xác nhận của chủ đơn | Nếu không đủ giá hoặc pricing sai thì cần thương lượng lại hoặc retry | APPROVED | BD-09 |

| DL-09 | 2026-12-24 | Sàn phí tăng sau khi có báo giá nguồn | Kiểm lại giá nguồn theo sàn mới hoặc chỉ dùng sàn mới cho giá đề xuất | Dùng sàn gốc đã chốt để xác thực báo giá nguồn. Giá đề xuất và giá accept phải qua sàn mới | Hai bên có thể thương lượng giá mới khi vòng báo giá đã đóng mà vẫn giữ nguồn hợp lệ | IMPLEMENTED | T02–T03, BD-09 |

| DL-10 | 2026-12-24 | Khách không phản hồi báo cáo khảo sát | Chờ vô hạn/dispute thủ công hoặc deadline | 30 phút từ lưu report hợp lệ, reminder 5 phút trước, tự hủy giữ phí snapshot; cho phép hậu khiếu nại | Phải khóa race với quyết định/dispute; chưa thực thi hủy/tiền ở T04 | APPROVED | BD-02, T04–T10 |

| DL-11 | 2026-12-24 | Quyết định giá khi khảo sát tăng phụ phí và debit thất bại | Thương lượng lần hai hoặc A/B/C cố định; retry hoặc đổi C sau thất bại | BD-04 chỉ A khi retain_price, B/C khi additional_cost. BD-05 retry cùng khoản hoặc C khi chưa thu/failed xác minh; pending khóa, paid hủy riêng. T05 chỉ A/B; T06 xử lý C | Giữ reservation theo ID và tránh thêm vòng thương lượng, settlement theo BD còn mở | APPROVED | BD-04/05, T05–T09 |

Khi có quyết định mới, thêm một dòng với ID mới, ngày, bối cảnh, vấn đề, các phương án, phương án chọn, lý do, đánh đổi, trạng thái và tệp/service. Tham chiếu BD tương ứng cho chính sách nghiệp vụ. Ghi bằng chứng khi đổi trạng thái phê duyệt và giữ nguyên lịch sử.

| DL-12 | 2026-12-24 | Hủy và dispute inspection | BD-03/06 | Hủy trước báo cáo hoặc lỗi thợ không phí; khách hủy sau report hợp lệ giữ phí; thợ chuyển dispute; 24h khiếu nại sau hủy; freeze tiền khi bất định/dispute | APPROVED | BD-03/06, T06–T10 |

| DL-13 | 2026-12-24 | Giải ngân phí khảo sát | Trả ngay hoặc chờ appeal | Hoàn phần còn lại khi đủ điều kiện, phí snapshot commission 0 giải ngân sau 24h hoặc Admin giải quyết dispute | APPROVED | BD-01, T07–T08 |


## 2026-12-26 — Bổ sung từ chối sau đề xuất giữ giá

Chủ dự án chốt trực tiếp trong phiên sửa demo: khách chọn thợ → thợ chấp nhận → khách thanh toán → thợ đến khảo sát → đề xuất giữ/tăng giá → khách quyết định tiếp tục hoặc từ chối và giữ phí khảo sát. Cần popup giải thích trước thanh toán.

`reject_repair` được bổ sung cho `retain_price` chưa quyết định, cùng consent, report ID và disposition `valid_inspection_fee`. Không thay đổi fee snapshot, giải ngân/hoàn tiền, cửa sổ khiếu nại, quyền sở hữu hoặc khóa transaction. Sau khi đã accept_original, dùng luồng hủy hiện có. Fee null vẫn là hợp đồng cũ; không áp hồi tố lên đơn đã trả. Xem [báo cáo demo](15-demo-flow-audit.md).
