# Bảng phân công nhiệm vụ báo cáo HandyGo

Phân công theo `HandyGo_arc42_KhungBaoCao_PhanCong.docx` ngày 15/11/2026, cập nhật số mục và phạm vi theo `KTHDV.docx`.

## Bảng đưa vào báo cáo

| Sinh viên thực hiện | Các nhiệm vụ |
| --- | --- |
| **Nguyễn Quốc Duy** | Soạn **Chương 4 – Giải pháp kiến trúc**, gồm phân chia dịch vụ, chiến lược giao tiếp và dữ liệu, giao tiếp thời gian thực, AI và triển khai. Soạn **mục 6.7 – Chat thời gian thực giữa khách và thợ**, gồm sơ đồ khởi tạo hội thoại, kết nối, gửi và nhận tin nhắn. Soạn **Chương 9 – Quyết định kiến trúc**. Rà soát toàn bộ báo cáo và sơ đồ, đối chiếu với mã nguồn và Jira, thống nhất thuật ngữ và tổng hợp bản nộp. |
| **Trần Tâm Như** | Soạn **Chương 1 – Giới thiệu và mục tiêu**, gồm yêu cầu cốt lõi, các bên liên quan và sơ đồ ca sử dụng. Soạn **Chương 3 – Phạm vi và ngữ cảnh hệ thống** và **mục 5.1 – Kiến trúc tổng thể**, gồm sơ đồ C4 System Context và C4 Container. Soạn **mục 6.3 – Tra cứu danh mục và tìm kiếm dịch vụ**, gồm sơ đồ tuần tự. Biên soạn **Chương 12 – Thuật ngữ nghiệp vụ, kỹ thuật và kiến trúc**. |
| **Huỳnh Đức Thịnh** | Soạn **Chương 2 – Ràng buộc kiến trúc**, **mục 5.3 – Cấu trúc dịch vụ** với sơ đồ thành phần Auth Service, **mục 6.1 – Đăng ký, đăng nhập và làm mới phiên**, **mục 8.1 – Xác thực và phân quyền** và **Chương 10 – Yêu cầu chất lượng**, gồm cây chất lượng và các kịch bản kiểm chứng. Rà soát phần tạo đơn và bảng trạng thái đơn hàng trong **mục 6.5** cùng Nguyễn Sĩ Nghĩa. |
| **Nguyễn Sĩ Nghĩa** | Soạn **mục 5.2 – Các dịch vụ chính** và **mục 5.4 – Quan hệ và hợp đồng giao tiếp giữa các dịch vụ**. Soạn các luồng và sơ đồ tuần tự tại **mục 6.2 – Đăng ký thợ, xác minh KYC và đăng ký dịch vụ**, **mục 6.4 – Tạo yêu cầu dịch vụ và ghép thợ** và **mục 6.5 – Báo giá, chọn thợ và xác lập đơn hàng**. Soạn **mục 8.2 – Giao tiếp giữa các dịch vụ**. |
| **Võ Tiến Đạt** | Soạn **mục 5.5 – Nguyên tắc sở hữu dữ liệu và tích hợp** và **mục 6.6 – Thanh toán, ví điểm và hoàn tiền**, gồm sơ đồ luồng thanh toán và cập nhật sổ cái ví. Soạn **Chương 7 – Triển khai hệ thống**, gồm sơ đồ hạ tầng, môi trường, CI/CD, chi phí và giới hạn. Soạn **mục 8.3 – Quản lý dữ liệu** và phụ trách hoàn thiện **Chương 11 – Rủi ro, hạn chế kỹ thuật và hướng cải tiến**. |

## Đối chiếu các mục thay đổi

| Trong bản khung ngày 15/11 | Trong báo cáo hiện tại |
| --- | --- |
| **3.3 – Giao diện và luồng dữ liệu với bên ngoài** | Mục riêng đã bỏ. Nội dung giao tiếp với hệ thống ngoài xuất hiện ở **2.3.2** (Huỳnh Đức Thịnh) và **3.2** (Trần Tâm Như). |
| **5.3 – Phân rã Order Service** | Chuyển sang **sơ đồ thành phần Auth Service**. Giữ Huỳnh Đức Thịnh theo phân công **5.3** của bản khung. |
| **6.6 – Theo dõi tiến độ, hoàn thành và hủy đơn** | Mục riêng đã bỏ. Bảng trạng thái đơn hàng hiện ở **6.5**. Nguyễn Sĩ Nghĩa chủ trì mục này, Huỳnh Đức Thịnh rà soát phần Order theo vai trò trong bản khung. |
| **6.7 – Thanh toán, ví điểm và hoàn tiền** và **6.8 – Chat thời gian thực** | Đổi thành **6.6** (Võ Tiến Đạt) và **6.7** (Nguyễn Quốc Duy). |
| **6.9 – Quản trị catalog, đơn và khiếu nại** | Mục riêng đã bỏ. Phần phân công của Trần Tâm Như giữ các mục về phạm vi, ngữ cảnh, kiến trúc tổng thể, danh mục và thuật ngữ. |
| **Chương 7** có ba mục | Bổ sung **7.4 – Chi phí và giới hạn**. Xếp vào phạm vi Chương 7 do Võ Tiến Đạt phụ trách. |
| **8.4 – Xử lý lỗi, logging và quan sát hệ thống** và **8.5 – Media, bảo mật dữ liệu và lưu vết** | Hai mục riêng đã bỏ. Bảng phân công dùng ba mục hiện có **8.1–8.3**. |
| **12.1 – Thuật ngữ nghiệp vụ và kỹ thuật** | Tách thành **12.1 – Thuật ngữ nghiệp vụ** và **12.2 – Thuật ngữ kỹ thuật và kiến trúc**. Cả hai thuộc phạm vi Trần Tâm Như. |

**Nhóm xác nhận trước khi điền cột Đánh giá.** Hai DOCX xác định được phạm vi phân công theo bản khung và nội dung hiện có. Người thực tế biên soạn các phần đã đổi hoặc mới thêm, đặc biệt **5.3 (Auth Service)** và **7.4 (Chi phí và giới hạn)**, cần được nhóm xác nhận. Chương 11 hiện còn ghi chú soạn thảo, nên bảng ghi đây là nhiệm vụ cần hoàn thiện.
