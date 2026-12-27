# Kiểm tra luồng demo ngày 26/12/2026

## Kết luận từ log và dữ liệu thật

Đã đọc ADB emulator-5554/5556, log Docker Order/Payment/Gateway, truy vấn DB chỉ đọc và xem hai màn chi tiết trên thiết bị.

| Hiện tượng | Nguyên nhân xác minh được | Xử lý |
| --- | --- | --- |
| Thiếu khảo sát và popup phí | Đơn `ORD-20261226-5A2H`, request gốc và dịch vụ “Bảo trì hệ hệ thống nước” có policy/fee `null`. Cờ `ORDER_INSPECTION_ENABLED=true` không tự gán phí cho dịch vụ. | Chọn dịch vụ đã cấu hình phí rồi tạo/publish request mới. Không áp phí hồi tố lên đơn đã trả tiền. |
| Chưa thanh toán vẫn bấm bắt đầu | Order trả 409 lúc 22:30:03 giờ Việt Nam. | Mobile đã khóa nút đến khi base payment là paid; giữ tương thích legacy_postpaid. |
| Thanh toán rồi vẫn bị chặn | Order trả 409 lúc 22:30:32 và các lần sau: tài khoản thợ còn đơn `ORD-20261226-LRWF` đang thi công. | Guard BE đúng. Cần nghiệm thu/hoàn tất đơn đang làm hoặc dùng thợ rảnh để demo. Không tự sửa trạng thái đơn/tài chính. |
| 500 và lỗi nền hàng loạt | Order ghi EMAXCONNSESSION: session pool_size 20; Payment ghi P2039 khi retry inbox/outbox/reconciliation. | Order hiện giới hạn pool 1. Log Payment gần lượt kiểm tra không còn lỗi này và đơn demo đã thanh toán thành công. Chưa kết luận xử lý triệt để pool chung; cần tính tổng kết nối của các môi trường cùng dùng DB. |
| 404 nền / lỗi bản đồ | Internal chat-state hỏi request không tồn tại; ADB có lỗi kết nối Mapbox. | Phân biệt với lỗi khảo sát và thanh toán; không bypass guard. |

## Phần đã có ở BE và Mobile

- Khách chọn thợ, gửi proposal; assigned worker chấp nhận để tạo Order và xác nhận sẵn sàng. Đơn trả trước phải paid trước khi khảo sát/thi công.
- Snapshot phí và policy: `null` giữ luồng cũ, `0` khảo sát miễn phí, số dương là phí nằm trong tổng giá. Chốt chính sách tại publish và snapshot tại accept theo hợp đồng hiện có.
- Popup thanh toán hiện phí cụ thể, điều kiện giữ/hoàn phí, deadline phản hồi 30 phút, khiếu nại 24 giờ và checkbox bắt buộc. Lưu acknowledgement đúng version/snapshot trước debit; BE chặn terms thiếu/sai.
- Worker gửi xác nhận đến nơi, mô tả hiện trạng, 1–5 ảnh có receipt đúng owner; chọn giữ giá hoặc tăng giá có hạng mục, lý do và số tiền.
- Khách đồng ý giữ giá thì được thi công; đồng ý tăng giá phải trả đúng extra cost liên kết trước thi công. Pending/unknown khóa thay đổi quyết định để tránh sai tiền.
- Từ chối sau khảo sát hợp lệ: hủy có cấu trúc, giữ phí snapshot, hoàn phần còn lại theo dữ liệu tài chính. Một resolution ID chống xử lý trùng; phí giữ trong cửa sổ khiếu nại 24h, không commission riêng phần phí khảo sát. Tranh chấp/lỗi thợ dùng kết luận BE hiện có.

## Sửa trong lượt này

1. Mobile khóa bắt đầu khi thanh toán trả trước chưa thành công, hiển thị lý do chờ khách thanh toán.
2. Mobile có nút “Khảo sát tại nhà khách”; chỉ mở form khi đơn confirmed/paid.
3. Khách có lựa chọn từ chối trực tiếp cả báo cáo giữ giá và tăng giá, kèm xác nhận chỉ rõ số phí giữ lại. BE bổ sung reject_repair cho retain_price chưa quyết định, dùng nguyên cơ chế giữ phí/hoàn tiền hiện có. Đã chấp nhận giá gốc thì dùng luồng hủy hiện có, không đổi quyết định bằng endpoint này.
4. Popup trước thanh toán giải thích trả tiền → khảo sát → đề xuất giữ/tăng giá → khách quyết định tiếp tục; không thu phí khảo sát lần hai.

Nguồn nghiệp vụ bổ sung: chủ dự án chốt trực tiếp ngày 26/12/2026 trong phiên sửa demo, yêu cầu khách được quyết định tiếp tục hoặc từ chối sau đề xuất giữ giá/tăng giá.

## Kiểm chứng

- Baseline trước sửa: Mobile 49 test và Order inspection 20 test pass.
- Sau sửa: toàn bộ Order service **719 pass / 5 skipped**, 53 suite pass / 3 skipped. Lần đầu sandbox chặn mở cổng HTTP; chạy lại có quyền mở cổng localhost đã pass.
- Payment inspection resolution: **9 test pass** (hồi quy cơ chế xử lý phí/hoàn tiền hiện có).
- Mobile: **116 test pass / 6 suite**, gồm inspection panel, payment popup, worker detail, customer detail, Orders API, offline order read.
- TypeScript Mobile, backend build config và Prisma config pass. ESLint các file Mobile thay đổi pass. Backend Oxlint exit 0, còn warning có sẵn ngoài phạm vi sửa. Build Order service pass.
- Đã nạp build vào riêng container Order local; kiểm tra `/health` trả 200 và Docker báo healthy.
- Test mới kiểm chứng từ chối giữ giá với phí 0/50.000, consent, replay không nhân đôi cancel event, chặn đổi sau accept_original, nút thanh toán/khảo sát, legacy payment và cho thi công khi đủ điều kiện.

## Demo lại

- Chốt phí dịch vụ trước khi tạo request mới. DB hiện có “Thợ tiện” đặt 50.000đ; dịch vụ hệ thống nước chưa có phí. Chưa tự đặt mức phí mới hoặc chuyển hợp đồng đơn cũ.
- Dùng thợ không có đơn in_progress. Tạo request mới sau cấu hình, khách chọn thợ và thợ nhận. Mở popup, xác nhận phí, trả bằng ví.
- Thợ khảo sát, thêm bằng chứng và gửi giữ/tăng giá. Khách xác nhận hoặc từ chối; nhánh tăng giá cần trả phụ phí. Nhánh từ chối kiểm tra Order cancelled và trạng thái hoàn tiền từ Payment.
- Chưa thực hiện giao dịch ví, thu/hoàn tiền thật hoặc hoàn tất đơn hiện tại để mô phỏng end-to-end. Ảnh thiết bị và DB đơn cũ xác minh nguyên nhân runtime; chưa chứng minh toàn luồng mới đã chạy thật trên thiết bị.


## Bổ sung sau ảnh chụp của chủ dự án

Kiểm tra lại đúng Order `ORD-20261226-5A2H`: đã `in_progress`, `paid`, bắt đầu lúc 22:36:33 ngày 26/12; `inspectionPolicyVersion`, `inspectionFeeSnapshot` và báo cáo đều null. Thiếu khảo sát của đơn này là do hợp đồng không bật khảo sát, không phải report đã nộp nhưng Mobile làm mất.

Phát hiện thêm thiếu sót UI: component timeline chỉ hiển thị các milestone hiện có từ Tracking, chưa có mốc inspection ngay cả khi Order bật policy. Đã bổ sung “Khảo sát & xác nhận giá” trước `order_execution` trên cả màn khách và thợ, lấy dữ liệu Order hiện tại để thể hiện chờ thanh toán, chờ báo cáo, chờ khách quyết định, chờ phụ phí và đã đủ điều kiện thi công. Không thêm giả bước khảo sát vào đơn legacy.

Hai màn truyền cùng Order snapshot vào timeline. Trạng thái thi công/thanh toán được đối chiếu Order trực tiếp, tránh projection Tracking cập nhật chậm khiến khách thấy “chờ thợ bắt đầu” hoặc “chờ thanh toán” khi BE đã paid/in_progress. Bảo vệ identity bằng cả serviceRequestId và orderId trước khi áp dữ liệu. Đã xem lại màn khách thật trên emulator: thi công và thanh toán khớp Order; chưa tạo giao dịch thật của đơn inspection mới.

Kiểm chứng bổ sung: 108/108 test thuộc 6 suite Tracking và hai màn chi tiết pass; TypeScript và ESLint các file sửa pass. Bao gồm milestone từ server, đặt khảo sát trước thi công, phí 0, lệch Order/request ID, quyết định giữ/tăng giá và payment projection cũ.
