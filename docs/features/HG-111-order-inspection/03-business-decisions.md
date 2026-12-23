# HG-111 — Phê duyệt quyết định nghiệp vụ

**Duyệt triển khai:** PENDING. Các yêu cầu đã nêu ở [business requirements](00-business-requirements.md) là yêu cầu đầu vào. Bảng dưới chỉ chuyển sang `APPROVED` khi chủ feature xác nhận cụ thể. Ghi ngày, người duyệt, nguồn xác nhận và nội dung duyệt. Hồ sơ hiện chưa có quyết định chi tiết nào dưới đây được duyệt.

| ID | Trạng thái | Đề xuất cần chốt | Ảnh hưởng nếu chưa duyệt |
| --- | --- | --- | --- |
| BD-01 | PENDING | Thợ thực nhận đúng snapshot, commission 0 riêng cho phí kiểm tra. Chốt giải ngân ngay sau khi xác nhận refund hay sau cửa sổ khiếu nại, và thời hạn tương ứng. | T07–T08 |
| BD-02 | PENDING | Khai đã tới nơi, ảnh upload thuộc thợ, mô tả đủ và khách xác nhận việc kiểm tra đã diễn ra cùng quyết định dừng. Phản đối đưa vào Dispute. Chốt có cần bằng chứng hiện diện khác và cách xử lý vắng mặt/không phản hồi. | T04–T06 |
| BD-03 | PENDING | Trước kiểm tra hợp lệ hoặc kết luận lỗi thợ trước sửa, hoàn phần còn đủ điều kiện, phí 0. Chốt quyền hủy của khách, thợ, Admin từ lúc nộp biên bản, và cách xử lý khi đang có debit/refund. | T06–T08 |
| BD-04 | PENDING | A áp dụng khi đề xuất giữ giá, hoặc khi thợ đồng ý giữ giá sau khi đã đề xuất tăng. Chốt có cho thợ xác nhận giữ lại giá ở MVP hay chỉ cho khách chọn B/C khi có đề xuất tăng. | T05, T09 |
| BD-05 | PENDING | Thanh toán phụ phí thất bại cho retry cùng Extra Cost. Chốt B có thể đổi sang C sau một thất bại đã xác minh hay chỉ qua hủy/dispute. Khóa việc đổi khi debit còn bất định. | T05–T07 |
| BD-06 | PENDING | Khách mở dispute trước sửa. Admin có thể cho tiếp tục bước kiểm tra hoặc kết luận hủy/hoàn khi lỗi thợ, chặn complete trực tiếp. Chốt quyền, kết quả khi báo cáo hợp lệ và thời hạn khiếu nại. | T06–T08 |
| BD-07 | PENDING | Giữ request đã publish trên luồng cũ. Order snapshot null là legacy, 0 là đơn bật kiểm tra. Xác nhận phạm vi xử lý request cũ chưa chốt đơn. | T01–T03, T12 |
| BD-08 | PENDING | Bật cho request mới sau khi cấu hình dịch vụ, consumer và app đã sẵn sàng. Chốt quyền bật và cách xử lý dịch vụ chưa có phí khi tính năng bật. | T01–T03, T14 |
| BD-09 | PENDING | Catalog read phục vụ accept là mốc phí. Cập nhật sau lần đọc áp dụng lần chốt kế tiếp. Chốt nội dung chính sách được version hóa dùng ở checkout. | T02–T03, T09 |

Khi duyệt, ghi bản ghi dạng `BD-xx | APPROVED | ngày | người duyệt | nguồn | nội dung chính xác` ở mục dưới. Khi thay đổi bản đã duyệt, giữ bản ghi cũ, thêm đề xuất mới vào [decision log](11-decision-log.md) và lấy xác nhận trước khi áp dụng.

## Bằng chứng phê duyệt

Chưa có.
