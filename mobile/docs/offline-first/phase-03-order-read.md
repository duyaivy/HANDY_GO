# Phase 03 — Xem đơn hàng offline

[Về lộ trình](README.md) · [Phase 02 — Booking](phase-02-booking-drafts.md) · [Phase 04 — Đọc chat](phase-04-chat-read.md)

## Kết quả cần giao

Khách và thợ xem được các đơn đã tải gần đây sau khi mở lại app. Giao lịch sử trước, rồi mở rộng sang tóm tắt đơn đang thực hiện và timeline đã tải. Màn hình cho biết thời điểm dữ liệu được cập nhật. Nhận/chấp nhận đề xuất, bắt đầu, hủy, hoàn thành, tranh chấp và thanh toán sử dụng trạng thái mới do server xác nhận.

## Mã nguồn và hợp đồng cần đọc

| Vị trí | Hiện trạng |
| --- | --- |
| [Lịch sử khách](../../src/features/orders/hooks/use-customer-order-history.ts), [lịch sử thợ](../../src/features/orders/hooks/use-worker-job-history.ts) | Khách dùng cả đơn và yêu cầu đã hủy/hết hạn. Hai vai trò có bộ lọc riêng. Kết quả tìm kiếm online có phân trang theo server. |
| [Đơn khách](../../src/features/orders/hooks/use-customer-orders.ts), [đơn thợ](../../src/features/orders/hooks/use-worker-jobs.ts) | Đơn đang chạy và các đề xuất có polling. Chi tiết thường tải thêm hồ sơ, tracking, review hoặc trạng thái thanh toán. |
| [Query keys](../../src/features/orders/hooks/orders-query-keys.ts), [types](../../src/features/orders/types/order.types.ts) | Nhiều key chưa có `userId`. Response chứa địa chỉ, tọa độ, media và thông tin thanh toán. |
| [Orders controller](../../../backend/apps/order-service/src/orders/orders.controller.ts), [Orders API mobile](../../src/features/orders/api/orders.api.ts) | Có `GET /orders`, `/orders/:id`, `/orders/:id/status-history`, `/orders/summary` và API yêu cầu dịch vụ. |

## Trình tự triển khai

1. **Chốt payload offline.** Bắt đầu với mã đơn/yêu cầu, tên dịch vụ, vai trò, trạng thái lần cuối, các mốc thời gian, nhãn giá nếu màn cần và `fetchedAt`. Timeline giữ các mốc cần cho hiển thị. Chỉ lưu địa chỉ chi tiết hoặc thông tin cá nhân nếu có yêu cầu sử dụng rõ ràng và kho riêng đã được bảo vệ. Bản đầu ưu tiên placeholder cho ảnh, chứng cứ và phần tracking trực tiếp. Chỉ hiện số liệu tổng hợp nếu đã lưu từ đúng API, đúng vai trò và kèm thời điểm cập nhật.
2. **Thêm kho riêng có giới hạn.** Đề xuất `expo-sqlite` với migration rõ ràng nếu app đã chọn SQLite cho các phase dữ liệu riêng. Khóa theo môi trường, `userId`, vai trò và ID. Phân biệt yêu cầu dịch vụ, đơn hàng và đề xuất để tránh trộn trạng thái hoặc tạo bản ghi trùng. Dùng một điểm quản lý session/cleanup đã thiết kế ở [README](README.md#chính-sách-phiên-và-lưu-trữ-riêng). Đề xuất ban đầu lưu tối đa 30 đơn/yêu cầu gần nhất mỗi vai trò và tối đa 30 ngày đối với lịch sử, có thể điều chỉnh sau khi đo dung lượng và nhu cầu.
3. **Nối luồng đọc online và offline.** Giữ phân trang online. Ghi các mục đơn giản từ những trang và chi tiết đã tải thành công. Đọc snapshot ngay khi mở màn, rồi cập nhật khi API có dữ liệu mới. Khi app offline, tìm và lọc trong tập đã lưu, có thông báo rõ nếu dữ liệu cục bộ chỉ là một phần. Phân biệt “chưa tải dữ liệu cho mục này” với “tập đã lưu không có kết quả”. Một trang thành công không thay toàn bộ lịch sử. Khi làm mới danh sách, thay membership của phần đã làm mới, giữ các mục thuộc phần chưa có dữ liệu mới theo chính sách cache có giới hạn.
4. **Chuyển các đường dẫn đã cam kết.** Làm lịch sử khách/thợ trước. Chi tiết chỉ mở những trường đã lưu có thật, rồi ghép màn tóm tắt đơn đang chạy và status timeline. Nếu một phần chưa có dữ liệu, hiển thị trạng thái của phần đó và giữ phần đã lưu. Xác minh quyền bằng API sau khi nối mạng. Nếu server xác nhận tài nguyên đã bị xóa hoặc người dùng không còn quyền, ẩn và loại bản lưu liên quan khi áp dụng được theo hợp đồng API.
5. **Rà polling, phân vùng query và các nút thao tác.** Thêm session scope cho key riêng mà không bỏ sót invalidate từ push, SSE, wallet hoặc mutation. Tắt polling của luồng đọc khi offline hoặc không mở màn theo mục đích từng query. Khi reconnect, cập nhật theo nhóm đang hiển thị, gom trigger đến sát nhau và để server quyết định trạng thái sau cùng. Không dùng trạng thái đơn đã lưu để bật các nút đòi hỏi trạng thái hiện hành. Các mutation nhạy cảm cần phiên online, trạng thái vừa được lấy và thao tác xác nhận từ người dùng.

Nếu backend hoặc phiên bản API chưa support loại dữ liệu cần offline, ghi rõ phần nào hiện được từ bản đã tải. Hướng tối ưu tiếp theo có thể là endpoint đọc delta hoặc snapshot gọn khi xác định được chi phí phân trang và polling qua đo đạc.

## Nghiệm thu

- [ ] Online tải lịch sử của cả hai vai trò, đơn đang chạy và timeline. Tắt app, bật chế độ máy bay rồi mở lại. Các mục đã tải hiển thị cùng thời điểm cập nhật.
- [ ] Tìm/lọc offline chỉ trả kết quả trong dữ liệu đã lưu và báo rõ phạm vi. Đơn chưa từng tải chi tiết hiện trạng thái phù hợp.
- [ ] Kết nối lại trong lúc đơn đã chuyển trạng thái trên server. Danh sách, chi tiết và timeline cập nhật theo kết quả server khi các API tương ứng thành công.
- [ ] Có Wi-Fi nhưng API timeout vẫn xem được bản lưu. Nút thanh toán, hủy, bắt đầu và hoàn thành không tự gửi khi nối mạng lại.
- [ ] Đổi vai trò trong cùng tài khoản không trộn lịch sử. Đổi tài khoản, logout hoặc request cũ về muộn không làm lộ dữ liệu riêng.
- [ ] Refresh một trang hoặc một loại dữ liệu lỗi vẫn giữ các trang/loại khác đã được lưu đúng. Giới hạn lịch sử được áp dụng nhưng không xóa nháp booking hoặc hàng đợi chat.

Test tham chiếu gồm [lịch sử khách](../../src/features/orders/hooks/__tests__/use-customer-order-history.test.tsx), [lịch sử thợ](../../src/features/orders/hooks/__tests__/use-worker-job-history.test.tsx), [chi tiết khách](../../src/features/orders/customer/__tests__/customer-order-detail-screen.test.tsx) và [chi tiết thợ](../../src/features/orders/worker/__tests__/worker-job-detail-screen.test.tsx).

## Kết quả triển khai

- Lịch sử và đơn đang thực hiện của Khách và Thợ mở từ dữ liệu đã tải khi mất mạng hoặc API tạm thời không phản hồi. Màn lịch sử cho tìm theo mã hoặc tên dịch vụ và lọc theo trạng thái. Khi xem chi tiết, app hiển thị thời điểm lưu và các mốc tiến trình đã tải.
- Kho MMKV mã hóa dùng chung cơ chế bảo vệ tệp và SecureStore của Phase 02. Kho đơn được tách khỏi kho bản nháp, phân theo môi trường API, tài khoản và vai trò. Mỗi vai trò giữ tối đa 30 đơn/yêu cầu gần nhất, lịch sử tối đa 30 ngày và tối đa 50 mốc tiến trình mỗi đơn. Phiên đọc offline dùng cửa sổ 24 giờ kể từ lúc xác minh gần nhất.
- Bản sao giữ mã, tên dịch vụ, trạng thái, mốc thời gian và giá đã lưu. Địa chỉ, tọa độ, ghi chú, hồ sơ, ảnh, chứng cứ, thông tin thanh toán và số liệu tổng hợp cần tải trực tiếp. Đề xuất chờ nhận việc cũng cần kết nối.
- Luồng online giữ phân trang theo API. Trang làm mới cập nhật tập mục tương ứng. App làm mới dữ liệu khi nối mạng, chỉ chạy polling khi màn liên quan đang mở và lấy lại trạng thái trước thao tác nghiệp vụ. Khi đăng xuất hoặc đổi tài khoản, app dọn kho đơn phiên cũ và bỏ kết quả request về muộn.

## Kiểm tra đã chạy

- TypeScript, ESLint và 1.277 test Jest đạt. Test Phase 03 kiểm tra phân vai khi mở lại kho, dữ liệu trả về muộn sau khi đổi tài khoản, cập nhật từng trang, lọc và tìm kiếm offline, fallback khi API timeout, thu hồi quyền và chặn hủy đơn khi mất mạng.
- Bản debug trên Pixel 9 với API fixture đã mở lại lịch sử, đơn đang thực hiện và tiến trình của cả Khách lẫn Thợ sau khi tắt app và bật chế độ máy bay. Luồng Khách hiển thị bản lưu khi API trả 503 và tải trạng thái mới khi kết nối lại.
- Còn nghiệm thu trên iOS và bản release với Gateway triển khai.
