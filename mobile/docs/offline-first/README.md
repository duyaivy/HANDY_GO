# Lộ trình offline-first cho HandyGo Mobile

Bộ tài liệu này là đầu vào cho từng lượt triển khai. Mỗi phase có phạm vi, vị trí mã nguồn, thứ tự công việc và điều kiện nghiệm thu. Khi giao việc cho AI, gửi kèm README này và file của phase cần triển khai.

Mục tiêu là giữ cho người dùng tiếp tục được việc đang làm khi mạng yếu hoặc mất mạng. Catalog dùng chung cho khách và thợ. Nội dung booking được lưu thành bản nháp trên máy. Đơn hàng và chat mở lại được với dữ liệu đã lưu. Máy chủ tiếp tục quyết định giá, quyền, trạng thái đơn và kết quả các thao tác nghiệp vụ.

## Thứ tự triển khai

| Đợt | Phase | Kết quả | Phụ thuộc backend |
| --- | --- | --- | --- |
| 1 | [01. Catalog và khởi động offline](phase-01-catalog.md) | Mở lại app và tìm dịch vụ đã tải khi mất mạng. | API catalog hiện tại. Push và phiên bản catalog là phần mở rộng. |
| 1 | [02. Bản nháp booking](phase-02-booking-drafts.md) | Giữ nội dung và ảnh sau khi tắt app. Khách xác nhận gửi khi có mạng. | API booking và upload hiện tại. Tự động tạo yêu cầu sau reconnect cần hợp đồng chống trùng ở backend. |
| 2 | [03. Xem đơn hàng offline](phase-03-order-read.md) | Khách và thợ xem danh sách, tóm tắt chi tiết và timeline đã tải. | API đọc hiện tại. |
| 2 | [04. Đọc chat offline](phase-04-chat-read.md) | Mở hộp thư và lịch sử gần đây, sau đó tải bù tin mới. | API lịch sử và Socket.IO hiện tại. |
| 3 | [05. Gửi chat văn bản sau reconnect](phase-05-chat-outbox.md) | Tin chờ gửi tồn tại qua lần khởi động lại và được đối soát để tránh trùng. | Hợp đồng `message.send` và `clientMessageId` hiện tại. Kiểm chứng các trường hợp mất ACK và hội thoại chuyển chỉ đọc trước khi phát hành. |

Phase 01 tạo nền cho kết nối và phiên. Phase 02 bắt đầu dùng lưu trữ riêng theo tài khoản. Sau khi nền phiên và lưu trữ riêng đã dùng được, Phase 03 và 04 có thể triển khai độc lập. Phase 05 dựa vào kho tin nhắn và đồng bộ của Phase 04.

## Phân công lưu trữ và đồng bộ

| Thành phần | Trách nhiệm |
| --- | --- |
| MMKV công khai | Một bản danh mục dùng chung, kèm phiên bản cấu trúc và thời điểm tải thành công. Dùng namespace theo môi trường API. |
| MMKV riêng theo tài khoản | Một bản nháp booking và metadata gọn, trong instance mã hóa tách khỏi kho công khai. Khóa mã hóa lưu ở SecureStore. |
| FileSystem | Tệp ảnh nháp do app quản lý. Lưu tham chiếu và trạng thái ảnh trong bản nháp. Xóa tệp khi người dùng xóa nháp hoặc khi hoàn tất theo chính sách lưu trữ. |
| SQLite | Đề xuất từ Phase 03 cho bản sao đơn và chat có giới hạn, rồi dùng transaction cho hàng đợi chat ở Phase 05. Dùng `expo-sqlite` tương thích SDK của dự án và xác minh mã hóa cho dữ liệu riêng. |
| TanStack Query | Dữ liệu đang đọc trong phiên, trạng thái làm mới và cập nhật theo API hiện tại. Mỗi feature chỉ công bố một nguồn hiển thị danh sách để tránh bản trên máy và cache trong RAM ghi đè nhau. |
| Zustand | Phiên, vai trò, trạng thái form và tương tác giao diện. Kho feature chịu trách nhiệm giữ dữ liệu qua lần đóng app. |
| SecureStore | Token, metadata nhận diện tối thiểu của phiên từng được xác minh và khóa lưu trữ. Giữ thông tin nhạy cảm lớn trong kho dữ liệu phù hợp. |

Catalog và dữ liệu riêng cùng đi qua API Gateway. Feature dùng lại `ApiClient` và các hợp đồng DTO hiện có. Dùng local repository ở những luồng có đọc hoặc ghi bền vững. Thêm abstraction khi có ít nhất một trách nhiệm thực tế cần dùng lại.

## Chính sách phiên và lưu trữ riêng

- Tách trạng thái khởi động thành đang khôi phục, khách, phiên đã được máy chủ xác minh và phiên chỉ có quyền đọc offline. Phiên chỉ đọc cần đúng tài khoản từng xác minh trên thiết bị. Khi chưa thể xác minh, catalog công khai vẫn mở theo luồng khách.
- Dùng thời điểm xác minh thành công gần nhất để tính thời hạn đọc riêng offline. **Mốc đề xuất để duyệt là 24 giờ**. Đây là quyết định sản phẩm, độc lập với thời hạn làm mới catalog và thời gian giữ bản nháp. Khi cửa sổ đọc hết hạn, giữ dữ liệu đã bảo vệ trên máy để phục hồi sau khi xác minh lại cùng tài khoản.
- Khi lỗi timeout, mất mạng hoặc backend tạm lỗi, giữ phiên cục bộ theo chính sách trên. Khi máy chủ đã từ chối phiên dứt khoát, chặn truy cập riêng và áp dụng cleanup thống nhất với logout. Phản hồi thiếu quyền với một tài nguyên chỉ xử lý tài nguyên tương ứng theo hợp đồng API.
- Khóa dữ liệu riêng theo môi trường và `userId`. Thêm vai trò vào dữ liệu đơn nếu API trả tập kết quả theo vai trò. Khi logout hoặc sang tài khoản khác, hủy hoặc bỏ qua kết quả request cũ, đóng quyền đọc, dọn cache/nháp/tệp/hàng đợi của phiên đã kết thúc theo chính sách đã chốt. Đổi vai trò trong cùng tài khoản chỉ đổi phạm vi hiển thị.
- Giữ dữ liệu ở mức đủ cho màn đã cam kết. Thời hạn giữ, giới hạn dung lượng, ảnh nháp và xử lý dữ liệu chưa gửi khi logout là những quyết định cần ghi trong thiết kế phase tương ứng. Loại dữ liệu riêng khỏi log và kiểm tra cách hệ điều hành sao lưu dữ liệu, tệp và khóa.
- Phase 01 dùng sự kiện kết nối và `AppState` cho luồng đồng bộ catalog. Trước khi nối bộ theo dõi mạng vào toàn bộ QueryClient, rà soát mutation nhạy cảm vì TanStack Query có thể tiếp tục mutation đã bị tạm dừng khi reconnect. Thanh toán, nhận/hủy/hoàn thành đơn và publish booking phải được khởi tạo khi người dùng đang thực hiện thao tác online. [TanStack Query trên React Native](https://tanstack.com/query/latest/docs/framework/react/react-native) · [Retry mutation](https://tanstack.com/query/latest/docs/framework/react/guides/mutations#retry)

## Cách kiểm tra từng phase

1. Chạy kiểm tra TypeScript, lint và các test liên quan tại thư mục `mobile`. Dùng script có trong [`package.json`](../../package.json) và test hiện có trước khi mở rộng coverage.
2. Thử trên native build với mạng bình thường, chế độ máy bay, mạng chập chờn và trường hợp Wi-Fi vẫn kết nối nhưng API timeout. Phân biệt app đang mở với việc tắt tiến trình rồi mở lại.
3. Kiểm tra tài khoản A → đăng xuất → tài khoản B và case đổi Customer ↔ Worker trong cùng tài khoản trước khi duyệt phase chứa dữ liệu riêng. Kiểm tra request cũ về muộn cả ở giao diện lẫn dữ liệu trên đĩa.
4. Ghi các hành vi còn mở, cách lưu trữ đã chọn, kiểm tra đã chạy và kết quả trên thiết bị. Khi có thay đổi native như thêm SQLite hoặc module theo dõi mạng, xác minh trên binary mới phù hợp runtime. [Quy trình native build](../../README.md#7-khi-nào-phải-build-lại-android)

```sh
cd mobile
pnpm run type-check
pnpm run lint
pnpm exec jest --runInBand --runTestsByPath <đường-dẫn-test>
```

Các ngưỡng trong tài liệu là đề xuất để duyệt. Chưa có benchmark thiết bị hoặc kiểm chứng hợp đồng trên backend đang triển khai. Tài liệu tham khảo chung gồm [Android offline-first](https://developer.android.com/topic/architecture/data-layer/offline-first), [Expo SQLite SDK 54](https://github.com/expo/expo/blob/sdk-54/docs/pages/versions/v54.0.0/sdk/sqlite.mdx) và [OWASP MASVS Storage](https://mas.owasp.org/MASVS/controls/MASVS-STORAGE-1/).
