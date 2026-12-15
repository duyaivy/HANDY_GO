# Phase 04 — Đọc và đồng bộ lịch sử chat offline

[Về lộ trình](README.md) · [Phase 03 — Đơn hàng](phase-03-order-read.md) · [Phase 05 — Gửi chat](phase-05-chat-outbox.md)

## Kết quả cần giao

Người dùng đã xác minh tài khoản có thể mở hộp thư và đọc các đoạn hội thoại đã lưu khi app khởi động offline. Khi app có mạng, hộp thư cập nhật và hội thoại tải bù những tin bị lỡ. Hành vi gửi online tiếp tục hoạt động như hiện tại. Tin chờ gửi qua lần khởi động lại thuộc Phase 05.

## Mã nguồn và hợp đồng cần đọc

| Vị trí | Hiện trạng |
| --- | --- |
| [Hộp thư](../../src/features/chat/conversation-list-screen.tsx), [Chat API](../../src/features/chat/chat-api.ts) | Hộp thư phân trang theo cursor. Lịch sử dùng `beforeSequence`, `afterSequence` và trả `highWaterSequence`. |
| [useChat](../../src/features/chat/use-chat.ts), [message cache](../../src/features/chat/message-cache.ts) | Đã gộp tin mới và bù sequence qua TanStack Query. Cache hiện ở RAM, lịch sử có `staleTime: Infinity`. |
| [Lifecycle](../../src/features/chat/chat-lifecycle.tsx), [socket client](../../src/features/chat/chat-socket.ts) | Socket theo phiên và foreground. Hộp thư được invalidate sau khi socket reconnect, tin mới hoặc sự kiện đã đọc. |
| [Chat media](../../src/features/chat/chat-media-card.tsx), [message backend](../../../backend/apps/message-service/src/message.service.ts) | Tệp là dữ liệu riêng và URL có thể hết hạn. Ảnh chat hiện tắt cache ở component. Backend trả lịch sử cho thành viên hội thoại và phân trang theo sequence. |

## Trình tự triển khai

1. **Thêm kho chat riêng và giới hạn.** Dùng SQLite nếu đã đưa vào ở Phase 03, hoặc thêm ở phase này khi Phase 04 được làm trước. Lưu inbox đã tải, thông tin hội thoại tối thiểu, tin đã xác nhận, metadata tệp mức đủ cho placeholder và các cursor/mốc đồng bộ. Khóa dữ liệu theo môi trường và tài khoản. Có thể bắt đầu với 30 hội thoại gần đây và 50 tin gần nhất mỗi hội thoại, rồi điều chỉnh sau khi đo. Giữ nơi cất metadata quyền cục bộ và đánh dấu đó là trạng thái đã biết gần nhất. Chốt cách mã hóa, xử lý hết hạn phiên và cleanup theo [README](README.md#chính-sách-phiên-và-lưu-trữ-riêng).
2. **Khôi phục đủ cho inbox và màn chat.** Hộp thư có dữ liệu đã lưu thì hiện ngay, gồm preview, tên và thời gian phù hợp. Hội thoại đã lưu thì đọc được tin văn bản. Khi thiếu phần lịch sử cũ hơn, báo cần kết nối để tải thêm. Dùng placeholder cho ảnh/video khi offline. Xin URL mới theo luồng hiện tại khi online. Kho lâu dài lưu metadata cần thiết thay vì URL tạm hoặc tệp tải kín tự động.
3. **Đồng bộ tiếp từ mốc đã ghi an toàn.** Tận dụng logic `afterSequence`, `beforeSequence` và merge hiện tại. Lần đầu có thể lấy trang gần nhất làm cửa sổ đọc. Khi tải bù, merge theo định danh server, sắp theo sequence và chỉ tiến mốc đã đồng bộ qua phần dữ liệu đã lưu thành công. Ghi tin và mốc đồng bộ trong cùng transaction. Sự kiện realtime đến trước có thể được vẽ, nhưng khoảng trống còn thiếu phải được bù trước khi tiến mốc liên tục. Giữ `beforeSequence` độc lập để tải tin cũ. Bảo toàn độ chính xác sequence bằng chuỗi/`BigInt` ở biên JavaScript, kể cả khi prune lịch sử.
4. **Xử lý vòng đời màn hình và phiên.** Khi reconnect, cập nhật inbox và đồng bộ phần thiếu của hội thoại đang mở. Hội thoại khác bắt kịp khi người dùng mở hoặc khi được lên lịch tải có giới hạn. Dùng cùng mục tiêu hợp nhất cho REST và socket để tránh trùng khi hai nguồn trả cùng tin. Không dùng `staleTime: Infinity` làm điều kiện bỏ qua bước bắt kịp sau khi khôi phục từ đĩa. Hủy hoặc bỏ qua merge của phiên cũ sau logout/đổi tài khoản. Khi server trả kết quả xác thực về việc mất quyền truy cập, dọn bản sao hội thoại theo hợp đồng.
5. **Giữ semantics đã đọc.** Không đánh dấu đã đọc cho hội thoại chỉ vừa được hydrate hoặc tải nền. Nếu hỗ trợ đồng bộ read receipt sau reconnect, lưu mốc cao nhất người dùng thật sự đã xem, rồi gửi khi đúng phiên online. Một cửa sổ lịch sử đang đọc offline vẫn hiện tin đã lưu, kể cả một lượt cập nhật read receipt thất bại.

## Nghiệm thu

- [ ] Sau một lần mở online, tắt tiến trình rồi mở app offline. Hộp thư và các đoạn đã tải đọc được. Hội thoại chưa tải và đoạn cũ chưa có đều hiện thông báo phù hợp.
- [ ] Gửi nhiều tin từ thiết bị khác trong khi app offline. Khi nối mạng, các tin mới xuất hiện đúng thứ tự và đúng một lần, kể cả khi socket báo tin mới trước khi REST tải bù.
- [ ] Dừng app giữa một lần tải bù rồi mở lại. Mốc lần trước vẫn cho phép lấy hết tin còn thiếu. Sequence lớn không bị làm tròn.
- [ ] Mở inbox hoặc hydrate trong nền không đánh dấu đã đọc. Nếu hội thoại đang hiện thật, luồng read receipt của app vẫn hoạt động.
- [ ] Ảnh/video offline có placeholder rõ ràng. Khi có mạng, URL hết hạn được làm mới theo luồng mở tệp hiện tại.
- [ ] Logout, chuyển tài khoản hoặc server thu hồi quyền đọc không làm lộ cache của hội thoại cũ. Giới hạn lưu trữ không xóa bản nháp hoặc bản ghi outbox của Phase 05.

Test tham chiếu gồm [useChat](../../src/features/chat/__tests__/use-chat.test.tsx), [merge message cache](../../src/features/chat/__tests__/message-cache.test.ts), [hộp thư](../../src/features/chat/__tests__/conversation-list-screen.test.tsx) và [chat lifecycle](../../src/features/chat/__tests__/chat-lifecycle.test.tsx).

## Cấu hình triển khai

- Hộp thư lưu trang đầu tối đa 30 hội thoại. Kho giữ tối đa 50 tin đã xác nhận cho mỗi cửa sổ lịch sử và tối đa 30 cửa sổ. Nội dung xem trước đến từ tin gần nhất đã tải. Khi chưa tải lịch sử, hộp thư hiện trạng thái tin chưa đọc hoặc trạng thái hội thoại.
- SQLite dùng SQLCipher và khóa riêng theo môi trường API và tài khoản. Khóa nằm trong SecureStore. Tệp SQLite nằm trong thư mục dữ liệu riêng đã được cấu hình loại khỏi bản sao lưu hệ điều hành. Quyền đọc offline dùng cửa sổ xác minh 24 giờ hiện có. Khi nhận xác nhận thu hồi quyền, app xóa bản sao hội thoại.
- Hình ảnh và video cần kết nối để lấy URL. Read receipt chỉ gửi khi hội thoại đang hiển thị và phiên đã xác minh online. Bản ghi đang gửi qua lần khởi động lại thuộc Phase 05.
- Cần bản build Android hoặc iOS mới có SQLCipher để nghiệm thu trên thiết bị. Các ca tắt tiến trình, chế độ máy bay, kết nối lại giữa hai thiết bị và kiểm tra bản sao lưu cần được chạy trên bản build đó. [Cấu hình SQLCipher của Expo SDK 54](https://github.com/expo/expo/blob/sdk-54/docs/pages/versions/v54.0.0/sdk/sqlite.mdx#sqlcipher)

## Kiểm tra đã chạy

- TypeScript, ESLint và toàn bộ 1.285 test Jest của mobile đã qua. Bộ test chat và xác thực đã chạy lại sau các kiểm tra bổ sung về hết hạn phiên.
- Bản debug Android arm64 đã build và Metro đã xuất bundle Android. Kiểm tra SQLCipher độc lập đã xác nhận tệp mã hóa, truy vấn cần khóa, tiến trình bị dừng giữa giao dịch giữ nguyên mốc đã commit và bản sao hội thoại có thể được xóa.
