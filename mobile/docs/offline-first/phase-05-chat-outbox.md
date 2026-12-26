# Phase 05 — Hàng đợi gửi chat văn bản

[Về lộ trình](README.md) · [Phase 04 — Đọc chat](phase-04-chat-read.md)

## Kết quả cần giao

Người dùng bấm gửi tin văn bản trong một hội thoại đã biết. Nếu mất kết nối, tin hiện **Chờ gửi**, tồn tại sau khi rời màn hình hoặc tắt app. Khi app mở lại với đúng tài khoản đã xác minh và socket sẵn sàng, hàng đợi gửi tiếp. App chỉ hiện **Đã gửi** khi có bằng chứng từ server. Ảnh/video, tạo hội thoại, sửa đề xuất, chat deal và các thao tác đơn hàng dùng luồng online hiện tại.

## Mã nguồn và hợp đồng cần đọc

| Vị trí | Hợp đồng đang có |
| --- | --- |
| [Chat screen](../../src/features/chat/chat-screen.tsx), [useChat](../../src/features/chat/use-chat.ts) | `outgoing` là state của màn hình. `clientMessageId` được tạo khi gửi. Kết quả hiện merge vào lịch sử React Query. |
| [Socket client](../../src/features/chat/chat-socket.ts), [ChatLifecycle](../../src/features/chat/chat-lifecycle.tsx) | `message.send` dùng ACK với timeout. Socket dừng khi app ra nền và khởi động lại ở foreground. |
| [Realtime server](../../../backend/apps/message-service/src/realtime.ts), [MessageService](../../../backend/apps/message-service/src/message.service.ts), [Prisma](../../../backend/apps/message-service/prisma/schema.prisma) | Server nhận ID do client sinh, chống trùng theo `senderId + clientMessageId`, xác minh quyền hội thoại và trả tin đã lưu. Mã lỗi có thể cung cấp `retryable` và `retryAfterMs`. |
| [Kết quả Phase 04](phase-04-chat-read.md) | Kho tin đã xác nhận và luồng lấy bù `afterSequence` dùng để đối soát khi mất ACK. |

## Trình tự triển khai

1. **Lưu trước khi hiển thị đã xếp hàng.** Dùng SQLite cho outbox theo môi trường, tài khoản và `conversationId`. Lưu `clientMessageId`, nội dung văn bản, `replyToId` nếu đã có ID server, `createdAt`, số lần thử, thời điểm thử lại, trạng thái và mã lỗi phù hợp. Tạo ID một lần cho cùng thao tác gửi. Nếu ghi đĩa thất bại, giữ nội dung trong ô nhập và báo chưa lưu được. Chỉ cho xếp hàng vào hội thoại thuộc tài khoản hiện tại và được biết có thể gửi, trong cửa sổ phiên offline đã duyệt.
2. **Đặt worker gửi ở vòng đời chat.** Khi có phiên online đúng tài khoản và socket đang kết nối, lấy những mục đến hạn. Chạy một luồng gửi cho một lượt worker và giữ thứ tự trong từng hội thoại. Tạm dừng khi mất mạng, app ra nền hoặc phiên đổi. Khi khởi động lại, tin còn `sending` được xem là chưa có kết quả và đi qua bước đối soát. Một hội thoại đang chờ retry không giữ các hội thoại khác nếu còn mục hợp lệ để gửi.
3. **Phân biệt lỗi tạm thời, lỗi dứt khoát và chưa xác nhận.** Mất socket, lỗi tạm, timeout và rate limit dùng backoff có giới hạn và `retryAfterMs` khi server cung cấp. Nếu cần dừng retry tự động, giữ tin với hành động thử lại hoặc bỏ. Khi server báo hội thoại chỉ đọc, thiếu quyền hoặc nội dung bị từ chối, dừng gửi tự động và hiển thị lỗi phù hợp. Trường hợp hết hạn phiên chờ xác minh lại đúng tài khoản rồi mới xét gửi tiếp.
4. **Đối soát mất ACK.** Nếu app đã gửi nhưng chưa biết kết quả, bắt kịp lịch sử và tìm đúng `senderId + clientMessageId`. ACK thành công, sự kiện `message.new` có định danh khớp hoặc tin xuất hiện trong lịch sử đều cho phép ghi tin server và hoàn tất outbox trong cùng transaction. Đồng bộ lại được thực hiện kể cả khi server trả `CHAT_READ_ONLY` cho lần thử tiếp theo, vì quyền có thể đã đổi sau lần server thực sự nhận tin. Nếu chưa có bằng chứng gửi, giữ trạng thái chưa xác nhận hoặc gửi lại với cùng ID và cùng payload theo kết quả kiểm tra. Dedup cả trường hợp socket, ACK và REST về khác thứ tự.
5. **Hiển thị và xử lý từ giao diện.** Hộp thoại ghép tin trong outbox với tin đã xác nhận theo ID tương ứng. Trạng thái gợi ý gồm `Chờ gửi`, `Đang gửi`, `Chưa xác nhận`, `Không gửi được` và `Đã gửi`. Cho phép bỏ tin còn ở hàng đợi. Với tin đã thử gửi, đối soát trước khi phát sinh một lần gửi mới nếu người dùng muốn đổi nội dung. Khi phản hồi về sau khi phiên kết thúc, chặn ghi vào kho của phiên đã đóng. Dọn bản ghi hoàn tất theo giới hạn lưu riêng, tách khỏi việc cắt bớt cache lịch sử.

## Kiểm chứng backend trước khi phát hành

- Gửi cùng ID và cùng payload sau khi mô phỏng mất ACK. Xác nhận backend chỉ có một bản ghi và client chỉ vẽ một tin. Thử lại cả sau lần khởi động mới để bao phủ đường chống trùng ở DB.
- Kiểm tra tình huống hội thoại chuyển chỉ đọc sau lần gửi đầu. Backend có thể kiểm tra quyền trước khi trả kết quả chống trùng ở một số nhánh. Khi còn đọc được lịch sử, dùng API lịch sử để xác nhận tin nào đã lưu. Khi quyền đọc cũng bị thu hồi, giữ trạng thái phù hợp với bằng chứng còn có và dừng retry.
- Kiểm tra rate limit và lỗi xác minh phiên bằng môi trường thử nghiệm. Nếu API hiện tại còn tình huống chưa thể đối soát mà sản phẩm cần trạng thái gửi chắc chắn, cân nhắc một API tra cứu kết quả bằng client ID, giới hạn theo đúng tài khoản và quyền hội thoại.

## Nghiệm thu

- [ ] Gõ và gửi nhiều tin offline, rời màn hình rồi tắt app. Đúng tài khoản mở lại vẫn thấy tin chờ theo thứ tự trong hội thoại.
- [ ] Khi có mạng và phiên hợp lệ, gửi đúng một lần về mặt nghiệp vụ. Giả lập mất ACK, socket replay và app bị đóng giữa gửi để kiểm tra nhiều đường nhận kết quả.
- [ ] Nếu server đã lưu tin rồi chuyển hội thoại sang chỉ đọc, client nhận ra tin đã gửi qua đối soát. Nếu server chưa lưu và quyền bị thu hồi, tin nhận trạng thái phù hợp, dừng gửi lại tự động.
- [ ] Mạng chập chờn, rate limit và hết hạn phiên giữ trạng thái có thể phục hồi. Nhấn thử lại dùng cùng ID cho cùng nội dung.
- [ ] Đăng xuất hoặc đăng nhập tài khoản khác trong lúc đang chờ hoặc đang gửi, app thực hiện cleanup theo chính sách đã duyệt và không gửi bằng tài khoản mới.
- [ ] Các luồng gửi ảnh/video online, đọc lịch sử, typing và read receipt vẫn hoạt động theo hành vi hiện tại.

Test tham chiếu gồm [chat screen](../../src/features/chat/__tests__/chat-screen.test.tsx), [socket client](../../src/features/chat/__tests__/chat-socket.test.ts), [backend realtime](../../../backend/apps/message-service/src/realtime.spec.ts) và [backend message](../../../backend/apps/message-service/src/message-optimization.spec.ts). Tham khảo thêm [Socket.IO về bảo đảm gửi](https://socket.io/docs/v4/delivery-guarantees/).
