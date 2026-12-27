# Phase 01 — Catalog và khởi động offline

[Về lộ trình](README.md) · [Phase 02 — Bản nháp booking](phase-02-booking-drafts.md)

## Kết quả cần giao

Sau một lần tải thành công, người dùng có thể đóng app, bật chế độ máy bay rồi mở lại để duyệt và tìm trong toàn bộ danh mục đã lưu. Trang chủ khách, màn danh mục và phần chọn nhóm/dịch vụ của thợ đọc chung dữ liệu. Khi phiên chưa xác minh được, người dùng vẫn có lối vào danh mục công khai. Các bước ghi của thợ tiếp tục dùng quyền và dữ liệu online.

## Mã nguồn cần đọc

| Vị trí | Hiện trạng trước Phase 01 |
| --- | --- |
| [Catalog API](../../src/features/catalog/api/catalog.api.ts), [types](../../src/features/catalog/types/index.ts), [repository](../../src/features/catalog/catalog-repository.ts), [hook danh mục](../../src/features/catalog/hooks/use-catalog.ts) | Hai endpoint phân trang, nhiều query key phụ thuộc màn hình hoặc bộ lọc. Cần rà tất cả caller khi đổi nguồn. |
| [Màn danh mục](../../src/features/catalog/screens/category-screen.tsx), [trang chủ khách](../../src/features/home/customer/screens/customer-home-screen.tsx), [đăng ký dịch vụ của thợ](../../src/features/profile/worker/screens/worker-register-service-screen.tsx) | Màn danh mục đọc một trang cố định, trang chủ lấy 8 dịch vụ, màn thợ gọi qua `WorkersApi`. |
| [Storage wrapper](../../src/services/storage/storage-service.ts), [MMKV](../../src/lib/storage.tsx), [API provider](../../src/lib/api/provider.tsx) | Tận dụng MMKV. Wrapper hiện ghi lỗi vào log và trả về `void`, nên thao tác commit bản danh mục cần nhận biết được lỗi ghi. |
| [Auth store](../../src/stores/use-auth-store.ts), [màn khởi động](../../src/app/index.tsx), [RoleGuard](../../src/lib/auth/role-guard.tsx) | Khởi động cần xác minh phiên online, màn gốc chặn điều hướng khi việc đó lỗi vì mạng. |
| [Gateway policy](../../../backend/apps/api-gateway/src/auth/gateway-auth-route.policy.ts), [pagination DTO](../../../backend/apps/catalog-service/src/common/dto/pagination-query.dto.ts) | Catalog đọc công khai qua Gateway. Backend hỗ trợ `limit` tối đa 100 và trả `totalPages`. |

## Trình tự triển khai

1. **Định nghĩa một bản danh mục lưu trên máy.** Lưu `schemaVersion`, `syncedAt`, nhóm và dịch vụ đang hoạt động, gồm các trường cần cho ảnh, phân nhóm và `suggestionGroups` của booking. Chọn key theo môi trường API và version cấu trúc. Khôi phục một lần qua repository, kiểm tra shape và tham chiếu cần thiết khi đọc. Nếu dữ liệu lưu bị hỏng, dùng đường tải lại và hiện trạng thái chưa có dữ liệu khi offline.
2. **Lấy đủ các trang và ghi bản hoàn chỉnh.** Dùng API hiện tại, đi theo `totalPages`, gộp theo ID và giữ thứ tự cần thiết cho các màn. Gom lần làm mới đang chạy để khách và thợ cùng dùng kết quả. Chỉ ghi một bản hoàn chỉnh khi cả hai bộ dữ liệu đủ và hợp lệ. Khi timeout, lỗi giữa trang, dữ liệu thiếu hoặc ghi MMKV thất bại, giữ bản đã commit trước đó và giữ nguyên `syncedAt`. Phản hồi cũ về muộn không được ghi đè lần tải mới hơn.
3. **Chuyển các màn sang repository.** Trang chủ lấy danh sách rút gọn theo thứ tự hiện tại. Màn danh mục lọc bằng dữ liệu local, hỗ trợ tên có dấu/không dấu như backend và giữ cách chọn dịch vụ vào booking. Màn thợ lọc dịch vụ theo nhóm từ cùng bản lưu. Rà các màn hoặc hook dùng chi tiết dịch vụ để giữ các trường và semantics mà caller đang dựa vào. `KNOWN_SERVICES_BY_ID` vẫn có thể phục vụ resolve tên cũ, với các lựa chọn đặt dịch vụ lấy từ bản danh mục hiện hành. [Tìm kiếm backend](../../../backend/apps/catalog-service/src/common/catalog-search.ts)
4. **Bổ sung lối mở app khi mạng lỗi.** Root/guard cho vào luồng công khai với phạm vi chỉ đọc khi chưa xác minh phiên được vì mạng. Giữ token để xác minh lại, xử lý riêng trường hợp server từ chối phiên. Người chưa từng tải danh mục thấy thông báo cần kết nối lần đầu và nút thử lại. Có thể dùng placeholder cho ảnh chưa từng tải, ưu tiên hiển thị tên và nội dung chữ ngay.
5. **Làm mới có kiểm soát.** Tải khi chưa có bản lưu. Khi app active hoặc trở lại từ offline, kiểm tra theo chính sách độ mới và gộp các trigger đến sát nhau. Đề xuất dùng 24 giờ làm ngưỡng tự động ban đầu, với lần reconnect sau thời gian offline và kéo để làm mới là các cơ hội kiểm tra cập nhật. Kéo làm mới bỏ qua ngưỡng tuổi dữ liệu nhưng vẫn dùng chung request đang chạy. Catalog hết ngưỡng làm mới vẫn xem được khi mất mạng. Phân biệt “đang làm mới”, “đang xem dữ liệu đã lưu” và “chưa tải danh mục”.

Danh mục được tải qua hai endpoint phân trang, vì vậy app không thể bảo đảm mọi trang thuộc cùng một phiên bản nếu admin chỉnh sửa giữa lúc tải. Phase này phát hiện các bất thường nhìn thấy được như tham chiếu sai hoặc trang lỗi và giữ bản gần nhất. Nếu sản phẩm cần nhất quán theo một revision, xem phần backend dưới đây.

## Phần backend tùy chọn

- **`ETag` hoặc revision** phù hợp khi số request và byte tải lại đáng kể. Xác minh Gateway truyền header/`304` và client đọc được metadata. Revision dùng chung cho cả nhóm và dịch vụ phù hợp nếu cần đối chiếu toàn danh mục.
- **API snapshot có phiên bản** phù hợp nếu cần một bản nhất quán hoặc dữ liệu tăng vượt khả năng tải toàn bộ hợp lý. Khi đo, ghi số trang, kích thước JSON và thời gian parse/ghi trên thiết bị mục tiêu.
- **Push đánh dấu catalog thay đổi** có thể tận dụng event outbox của catalog. Mobile chỉ ghi nhận cần làm mới rồi lấy lại dữ liệu authoritative từ API. App vẫn kiểm tra theo các trigger đã mô tả khi hệ điều hành bỏ lỡ push. [Event catalog back end](../../../backend/apps/catalog-service/src/services/services.service.ts) · [Listener hiện tại](../../src/features/notifications/notification-lifecycle.tsx) · [Expo push nền](https://docs.expo.dev/push-notifications/what-you-need-to-know/#headless-background-notifications)

## Nghiệm thu

- [x] Cài sạch online, tải catalog, tắt hẳn app rồi mở lại bằng chế độ máy bay. Duyệt được trang chủ, danh mục và tìm được một dịch vụ chưa từng mở riêng.
- [x] Bản test có hơn 100 dịch vụ. Một dịch vụ ở trang sau xuất hiện trong kết quả tìm kiếm. Tìm từ khóa có dấu và không dấu cho kết quả nhất quán.
- [x] Giả lập timeout ở trang giữa hoặc lỗi ghi MMKV. Bản cũ vẫn hiện, timestamp không tiến và UI có thể thử lại.
- [x] Cài sạch offline có trạng thái rõ ràng. Khi có mạng, tải thành công mà không cần khởi động lại app.
- [x] Dịch vụ bị tắt ở server được loại sau lần đồng bộ thành công tiếp theo khi không có push. Khách và thợ nhìn cùng một bản danh mục.
- [x] Lỗi xác minh phiên vì mất mạng vẫn vào được catalog công khai; các route riêng và thao tác ghi vẫn cần phiên hợp lệ.
- [x] Ghi baseline và kết quả cho thời gian mở đến khi thấy danh mục, số request và tổng byte tải trong cold start, warm start và một lần làm mới.

Test tham chiếu gồm [màn danh mục](../../src/features/catalog/__tests__/category-screen.test.tsx) và [auth/role guard](../../src/lib/auth/__tests__/auth-store-and-role-guard.test.tsx).

## Kết quả triển khai

App lưu một bản catalog MMKV theo địa chỉ API và phiên bản cấu trúc. Trang chủ lấy 8 dịch vụ đầu tiên theo thứ tự server. Danh mục và màn đăng ký dịch vụ của thợ đọc cùng bản lưu. Khi một nhóm bị tắt, lần đồng bộ kế tiếp loại nhóm đó và các dịch vụ thuộc nhóm khỏi các lựa chọn. Foreground tự kiểm tra sau 24 giờ. Reconnect và kéo làm mới kiểm tra ngay, dùng chung lần tải đang chạy.

Khi chưa xác minh được phiên, app mở trang chủ công khai và cho tìm trong danh mục ở chế độ chỉ đọc. Token được giữ để xác minh lại khi có mạng. Khi phiên bị từ chối, dữ liệu truy vấn riêng được dọn và bản catalog công khai vẫn dùng được. Bản cài Android/iOS cần build lại để có module `expo-network`.

### Đo trên Android

So sánh bản trước Phase 01 (`aeaed860`) với bản sau thay đổi trên emulator Pixel 9, bản debug qua Metro, cùng một tài khoản fixture và cùng API cục bộ với 1 nhóm, 106 dịch vụ. Cold start được đo từ lúc chạy lệnh mở app sau khi dừng tiến trình đến khi ADB thấy tên dịch vụ đầu tiên. Warm start là đưa app từ nền trở lại. Thời gian là số xấp xỉ từ một lượt quan sát, với khoảng 2 giây giữa các lần đọc UI. Byte là tổng kích thước JSON trả từ hai endpoint catalog.

| Kịch bản | Trước Phase 01 | Sau Phase 01 |
| --- | --- | --- |
| Cold start online, mở trang chủ có phiên | 11,86 giây · 1 request · 3.083 byte | 9,99 giây · 0 request · 0 byte, dùng bản lưu còn mới |
| Warm start, mở lại trang chủ | 2,11 giây · 0 request · 0 byte | 2,05 giây · 0 request · 0 byte |
| Kéo làm mới | Danh mục vẫn hiển thị · 2 request · 37.693 byte · 100 dịch vụ | Danh mục vẫn hiển thị · 3 request · 40.046 byte · 106 dịch vụ |
| Cài sạch offline, sau đó có mạng | — | Thấy dịch vụ sau khoảng 4,03 giây khi bật lại mạng · 3 request · 40.046 byte |
| Cold start ở chế độ máy bay sau khi đã tải | — | Thấy dịch vụ sau khoảng 8,75 giây · 0 request · 0 byte |

Trên emulator, tìm `sua den mau 106` sau khi mở lại ở chế độ máy bay vẫn trả về **Sửa đèn mẫu 106**. Phiên fixture chưa xác minh được vẫn mở danh mục công khai. Deep link vào màn đăng ký dịch vụ của thợ bị chặn. Khi bật lại mạng, app xác minh lại phiên và hiện nút về trang chủ. Sau khi tắt dịch vụ 106 ở fixture, kéo làm mới một lần đã loại dịch vụ khỏi cả hai màn khách và thợ. Màn thợ mở lại dùng cùng dữ liệu và phát sinh thêm 0 request catalog.

Jest kiểm tra dùng dịch vụ đang hoạt động để mở booking, phục hồi từ storage, dữ liệu lưu có tham chiếu sai, đồng bộ nhiều trang, timeout ở trang giữa, lỗi ghi, phản hồi cũ về muộn, tìm kiếm có dấu/không dấu và chặn gửi hồ sơ thợ khi offline. [Test repository](../../src/features/catalog/__tests__/catalog-repository.test.ts) · [Test màn danh mục](../../src/features/catalog/__tests__/category-screen.test.tsx) · [Test đăng ký dịch vụ](../../src/features/profile/worker/__tests__/worker-register-service-screen.test.tsx)

Số đo dùng API fixture và bản debug. Cần đo bản release trên thiết bị mục tiêu và xác nhận với Gateway triển khai trước khi dùng số liệu để đánh giá hiệu năng phát hành.
