# Phase 02 — Lưu và khôi phục bản nháp booking

[Về lộ trình](README.md) · [Phase 01 — Catalog](phase-01-catalog.md) · [Phase 03 — Đơn hàng](phase-03-order-read.md)

## Kết quả cần giao

Khách có thể chọn dịch vụ đã tải, nhập mô tả, chọn lịch, lưu địa chỉ và đính kèm ảnh khi offline. Một bản nháp đang làm được khôi phục sau khi tắt hẳn app. Sau khi có mạng và xác minh đúng tài khoản, app xác nhận lại các dữ kiện rồi khách chủ động gửi yêu cầu. Radar tìm thợ chỉ xuất hiện khi server xác nhận đã publish.

## Mã nguồn và hợp đồng cần đọc

| Vị trí | Điểm cần giữ hoặc thay |
| --- | --- |
| [Booking store](../../src/features/orders/stores/use-booking-draft-store.ts), [màn booking](../../src/features/orders/customer/screens/customer-booking-screen.tsx) | Store chứa cả dữ liệu form, ảnh, giá AI và trạng thái request. Màn hiện hủy upload và có thể gọi `resetDraft` khi unmount. |
| [Chọn địa chỉ](../../src/app/customer/booking/select-address.tsx), [xác nhận](../../src/app/customer/booking/summary.tsx), [radar](../../src/app/customer/booking/radar.tsx) | Geocoding cần mạng. Màn xác nhận có thể dùng địa chỉ mặc định và tự dời lịch; radar dùng `createdRequestId`. |
| [Orders API](../../src/features/orders/api/orders.api.ts) | `POST /service-requests`, `PATCH /service-requests/:id`, `GET /service-requests/:id`, `POST /service-requests/:id/publish`, estimate price và upload ảnh đã có. |
| [Service request backend](../../../backend/apps/order-service/src/service-requests/service-requests.service.ts) | `createDraft` tạo bản ghi mới. `publish` kiểm tra chủ sở hữu, trạng thái, trường bắt buộc và catalog trước khi chuyển trạng thái và bắt đầu tìm thợ. |

## Trình tự triển khai

1. **Tách dữ liệu bền vững khỏi state tạm.** Dùng một bản nháp Customer theo tài khoản, gồm `schemaVersion`, `localDraftId`, `updatedAt`, `serviceId`, metadata hiển thị, mô tả, `scheduledAt`, địa chỉ/tọa độ nếu đã có, trạng thái xác minh địa chỉ và danh sách ảnh. Lưu riêng `createdRequestId` khi server đã trả về, cùng mốc hoặc nội dung đã đồng bộ cần cho việc phục hồi. Abort controller, tiến độ tạm và cờ `isUploading`/`isPriceConfirmed` được dựng lại theo trạng thái thực khi mở app. Khóa kho theo chính sách phiên ở [README](README.md#chính-sách-phiên-và-lưu-trữ-riêng).
2. **Bổ sung lưu, mở lại và bỏ nháp.** Ghi dữ liệu khi trường thay đổi với cơ chế gộp phù hợp, có ghi ngay tại các điểm chuyển bước và sau khi thêm/xóa ảnh. Hiện lối “Tiếp tục bản nháp” khi mở luồng booking. Nếu người dùng chọn dịch vụ khác mà đã có nháp, cho họ quyết định tiếp tục nháp hay bắt đầu nháp mới. Rà mọi nơi gọi `resetDraft`. Xóa nháp khi khách chủ động bỏ hoặc khi kết quả publish đã được xác nhận và app đã lưu đủ thông tin để điều hướng/phục hồi.
3. **Quản lý ảnh như tệp của bản nháp.** Sao chép ảnh từ picker sang thư mục bền vững riêng của app trước khi hoàn tất ghi tham chiếu. Mỗi ảnh có ID ổn định, đường dẫn app quản lý và trạng thái có thể phục hồi. Dùng đường dẫn tệp để preview khi offline. Khi upload thành công, lưu metadata hoặc URL server trả về ngay để lần mở sau biết ảnh nào đã hoàn tất. Thử lại lỗi upload theo ảnh. Dọn bản sao khi bỏ ảnh/nháp. Kiểm tra tình huống tệp mất và dữ liệu mồ côi sau lỗi lưu. Trước khi đưa ảnh vào bản phát hành, xác minh bảo vệ tệp riêng, đường dẫn ghi, dung lượng và hành vi sao lưu trên các nền tảng hỗ trợ. [Expo FileSystem SDK 54](https://github.com/expo/expo/blob/sdk-54/docs/pages/versions/v54.0.0/sdk/filesystem.mdx)
4. **Khôi phục mà giữ nguyên ý định người dùng.** Nếu dịch vụ đã tắt, hiển thị yêu cầu chọn lại dịch vụ và giữ phần khách đã nhập. Nếu lịch đã qua, yêu cầu chọn giờ mới. Với địa chỉ gõ offline chưa có tọa độ đã xác minh, giữ nội dung chữ và yêu cầu xác minh khi online. Giá AI hoặc báo giá cũ chỉ là tham khảo cho tới khi định giá lại. Bỏ lối fallback nhập địa chỉ giả hoặc tự đổi lịch trong đường submit bản nháp được khôi phục.
5. **Gửi khi khách xác nhận và có phiên online.** Xác minh lại các trường, upload ảnh còn thiếu, dùng create/update theo `createdRequestId` và giữ UI xác nhận giá của luồng hiện tại. Bảo vệ khỏi bấm lặp trong cùng lượt gửi. Nếu publish lỗi mạng sau khi đã có ID, kiểm tra trạng thái bằng GET trước khi cho thử lại. Nếu server xác nhận đã publish, chuyển sang trạng thái tương ứng hoặc radar theo dữ liệu trả về.
6. **Xử lý tạo nháp chưa rõ kết quả.** Nếu `POST` có thể đã tới server nhưng app mất phản hồi và chưa có ID, giữ nháp với trạng thái “Chưa xác nhận được yêu cầu”. Cho người dùng kiểm tra danh sách yêu cầu sau khi online. Tránh suy ra hai bản ghi trùng chỉ từ mô tả/địa chỉ và tránh tự gửi lại create. Nếu phạm vi sau này cần retry hoặc auto-submit an toàn, backend cần nhận một khóa ổn định theo `userId` và thao tác, trả lại cùng kết quả khi gửi lặp, đồng thời xác định cách xử lý khi cùng khóa nhưng khác nội dung.

## Nghiệm thu

- [ ] Nhập mô tả, chọn lịch, gõ địa chỉ và đính kèm ảnh trong chế độ máy bay. Tắt tiến trình rồi mở lại bằng đúng tài khoản. Nội dung và ảnh vẫn mở được.
- [ ] Địa chỉ chưa xác minh hoặc lịch đã qua hiện rõ việc cần làm. App giữ nguyên nội dung khác. Giá offline không được hiển thị như giá server vừa xác nhận.
- [ ] Bỏ một ảnh và bỏ cả nháp đều cập nhật giao diện và dọn đúng tệp. Mất một tệp trên máy cho phép bỏ hoặc chọn lại ảnh cụ thể.
- [ ] Có mạng trở lại, khách kiểm tra lại và chủ động gửi. Ảnh đã upload được phục hồi theo metadata. Các ảnh còn thiếu được xử lý trước khi gửi.
- [ ] Ngắt kết nối sau khi server tạo nháp hoặc publish. Khi đã có ID, app đối soát đúng yêu cầu trước khi gửi lại. Khi create chưa có ID, app giữ nháp và báo trạng thái chưa xác nhận.
- [ ] Tài khoản khác hoặc vai trò Worker không thấy nháp Customer. Logout và phản hồi upload về muộn không thể tái tạo dữ liệu vừa dọn.

Test tham chiếu gồm [booking store](../../src/features/orders/stores/__tests__/use-booking-draft-store.test.ts), [mô tả và tên dịch vụ](../../src/features/orders/customer/__tests__/customer-booking-service-name-and-description.test.tsx) và [upload booking](../../src/features/orders/customer/__tests__/customer-booking-upload-progress.test.tsx).

## Ghi chú triển khai

- Khách có thể mở và chỉnh sửa bản nháp offline trong 24 giờ kể từ lần xác minh gần nhất trên thiết bị. Hết thời hạn thì app khóa bản nháp cho tới khi xác minh lại cùng tài khoản. Đổi vai trò sang Worker ẩn bản nháp. Đăng xuất hoặc đổi tài khoản dọn dữ liệu booking của phiên cũ trên máy.
- Mỗi tài khoản có một bản nháp cho mỗi môi trường API. Nội dung và trạng thái gửi nằm trong MMKV mã hóa với khóa SecureStore. Mỗi bản nháp giữ tối đa 5 ảnh đã sao chép, mỗi ảnh tối đa 10 MiB. Android có quy tắc loại thư mục bản nháp khỏi sao lưu và chuyển thiết bị. iOS đánh dấu thư mục riêng của app để loại khỏi sao lưu và áp dụng chế độ bảo vệ tệp của hệ điều hành.
- Nếu mất phản hồi lúc tạo yêu cầu, màn hình cho khách mở mục Hoạt động để kiểm tra. Nếu đã nhận mã yêu cầu, app đọc lại trạng thái từ máy chủ trước khi thử publish. Sau khi xác nhận publish, app giữ mã và trạng thái để mở lại yêu cầu.
- TypeScript, ESLint và bộ Jest mobile đã qua. Expo prebuild đã sinh quy tắc sao lưu Android và Gradle đã biên dịch module bảo vệ tệp.
- Cần bản dựng native có module bảo vệ tệp. Trước khi phát hành, kiểm tra chế độ máy bay qua lần tắt tiến trình, ảnh mất trên máy, giới hạn dung lượng, hành vi sao lưu và chuyển thiết bị, và ngắt mạng đúng thời điểm tạo hoặc publish trên Android và iOS.
