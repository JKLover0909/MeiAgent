# Sử dụng MeiAgent

MeiAgent làm việc trên các tệp trong thư mục bạn chọn. Bạn có thể thử ngay bằng công cụ cục bộ, sau đó kết nối mô hình để giao việc bằng tiếng Việt, tiếng Anh hoặc tiếng Nhật.

![MeiAgent phân tích bảng chi phí mẫu](../packaging/download-page/workspace-vi.png)

## Mở ứng dụng

Nếu đã nhận bộ cài, chạy tệp cài đặt cho hệ điều hành của bạn. Trên Windows, mở MeiAgent từ menu Start. Trên Linux, có thể dùng gói Debian hoặc cấp quyền chạy cho AppImage. Lần đầu, dùng một thư mục riêng và vài tài liệu mẫu.

Để chạy từ mã nguồn, dùng Node.js theo phiên bản ghi trong `.nvmrc` và pnpm 11.4.0.

```sh
git clone https://github.com/JKLover0909/MeiAgent.git
cd MeiAgent
npm install -g pnpm@11.4.0
pnpm install --frozen-lockfile
pnpm dev
```

Dùng `pnpm web` nếu bạn muốn mở bằng trình duyệt. Mở liên kết cục bộ được in ở terminal và giữ riêng liên kết đó vì nó cấp quyền vào phiên làm việc. Trên Linux, `pnpm dev` cũng có thể chuyển sang chế độ này nếu máy thiếu màn hình hoặc Electron gặp lỗi sandbox.

Phiên trình duyệt và bản desktop mặc định dùng hai hồ sơ riêng. Thư mục tệp ban đầu là `MeiAgent/Workspace` trong thư mục cá nhân. Bản desktop cho phép chọn thêm thư mục có sẵn bằng hộp thoại hệ điều hành. Trong trình duyệt, dùng **Tệp dự án** để tải tệp vào dự án, hoặc kéo vào khung soạn tin để đính kèm riêng cho cuộc trò chuyện.

## Thử tính số liệu tại máy

Chọn **Công cụ cục bộ** dưới ô soạn tin. Dán cả khối vào một tin nhắn và nhấn Enter. Xem trước rồi chọn **Cho phép một lần**.

```text
/excel thang-1.xlsx
MatHang,SoLuong,DonVi
A,5,kg
B,3,cai
A,2,kg
```

Tạo tệp thứ hai trong một tin mới.

```text
/excel thang-2.xlsx
MatHang,SoLuong,DonVi
A,4,kg
A,2,cai
B,7,cai
```

Dùng lệnh sau để gộp hai tháng theo mặt hàng và đơn vị. Nhấn Shift+Enter nếu cần xuống dòng khi nhập tay.

```text
/sum thang-1.xlsx | SoLuong | MatHang | tong-hop.xlsx | DonVi
thang-2.xlsx
```

Kết quả gồm **A với 11 kg**, **A với 2 cái** và **B với 10 cái**. Mở **Kiểm tra phép tính** để xem số dòng đã dùng từ từng nguồn. Trong `tong-hop.xlsx`, trang `Results` chứa mọi nhóm và trang `Sources` ghi nguồn, cột và số dòng.

Nếu dùng các tệp đính kèm, nhập `/sum | SoLuong | MatHang | tong-hop.xlsx | DonVi`. Nếu muốn đối chiếu hai bảng có mã duy nhất, dùng `/compare ke-hoach.xlsx | thuc-te.xlsx | Ma | GiaTri | doi-chieu.xlsx`. Bấm vào số liệu ở bảng đối chiếu để xem dòng gốc. Xem thêm [quy tắc chọn cột, đơn vị và xử lý mã trùng](configuration.md#combining-tables).

## Làm việc với tài liệu

| Việc cần làm | Cách thực hiện |
| --- | --- |
| Xem tệp hoặc tìm nội dung | Gửi `/list`, `/read ten-tep.docx` hoặc `/search hạn giao hàng`. Dùng `/read` để xem phần đầu các tệp đính kèm. |
| Tạo Word | Nhập `/word bien-ban.docx` ở dòng đầu, sau đó nhập tiêu đề, đoạn văn và các dòng bắt đầu bằng `-`. |
| Tạo PowerPoint | Nhập `/slides cuoc-hop.pptx` ở dòng đầu. Mỗi trang có một dòng tiêu đề và các dòng ý chính. Đặt `---` trên một dòng riêng giữa hai trang. |
| Sửa tệp | Mở tệp và chọn **Chỉnh sửa** để thay chữ hoặc bấm ô Excel để sửa giá trị. Xem lại trong chương trình Office khi cần kiểm tra bố cục bản in. |
| Lấy lại tệp | Dùng **Phiên bản trước** trên tệp đã sửa hoặc **Thùng rác** trong bảng **Tệp dự án**. Lịch sử có tối đa 12 phiên bản đã thay thế trên mỗi đường dẫn. |
| Mở mô hình 3D | Chọn tệp `.scene.json` của MeiAgent, kéo để xoay, cuộn để thu phóng hoặc chuyển sang nhìn từ trên xuống. |

## Kết nối AI

Vào **Cài đặt → Mô hình**. Điền địa chỉ API tương thích OpenAI, chẳng hạn `http://localhost:11434/v1` nếu bạn đã chạy dịch vụ ở đó. Nhập khóa khi dịch vụ yêu cầu, bấm **Lấy danh sách**, chọn mô hình hỗ trợ gọi công cụ rồi **Lưu**. Chọn mô hình dưới ô soạn tin. Mô hình cần hỗ trợ hình ảnh để đọc bản quét.

Có thể thử yêu cầu sau với hai tệp mẫu vừa tạo.

> Đọc hai tệp thang-1.xlsx và thang-2.xlsx. Tính số lượng theo từng mặt hàng và từng đơn vị. Tạo báo cáo Word một trang kèm bảng số liệu và tên tệp nguồn.

Mô hình nhận yêu cầu, phần lịch sử liên quan, nội dung tệp được chọn và kết quả công cụ. Nếu tổ chức của bạn dùng [cổng đăng nhập](model-gateway.md), nhập địa chỉ email đã được cấp quyền và mã xác minh trên màn hình đăng nhập.

**Meibook** có mục kết nối riêng trong **Cài đặt → Mô hình**. Điền địa chỉ dịch vụ, chọn cách đăng nhập, lưu rồi chọn chế độ cần dùng ở ô soạn tin. Chat và Work nhận tệp đính kèm. Với Nghiên cứu, chọn chủ đề khả dụng. Kết quả WMS suy luận từ SQL do mô hình tạo có cảnh báo độ tin cậy thấp. Đối chiếu số liệu với nguồn trước khi sử dụng.

Trong mục **Nguồn** dưới câu trả lời Meibook, bấm tên tệp kèm số trang để xem ảnh trang gốc hoặc chọn báo cáo HTML để đọc tại chỗ. Chọn **Kích thước thật** để đọc chữ nhỏ. Dùng đúng máy chủ, tài khoản và chủ đề của cuộc trò chuyện. Báo cáo có thể hết hạn trên máy chủ. Với QA, ứng dụng hiển thị tên các view dữ liệu được dịch vụ trích dẫn.

## Duyệt thao tác và điều chỉnh yêu cầu

- **Chỉ đọc** dành cho tra cứu và tính toán. Chuyển sang chế độ hỏi trước để lưu kết quả.
- Khi thấy đề xuất sửa, có thể lưu bản sao, duyệt một lần hoặc cấp quyền ghi tài liệu thông thường trong cuộc trò chuyện. **Đổi cách làm** gửi hướng dẫn mới cho mô hình và bỏ các thao tác còn chờ trong cùng lượt đề xuất.
- Nếu mô hình hỏi thêm, chọn gợi ý hoặc nhập trả lời rồi bấm **Gửi câu trả lời**. Việc cấp quyền thực hiện diễn ra riêng.
- **Kỹ năng** cho phép chọn bộ hướng dẫn chuyên môn, chỉnh sửa, nhập tệp Markdown hoặc TXT và xuất ra Markdown. Kỹ năng tùy chỉnh và ghi nhớ gắn với từng dự án.
- Chương trình trên máy và máy chủ MCP cần được cấu hình và duyệt riêng. Kiểm tra lệnh cùng đối số trước khi đồng ý. Các chương trình đó chạy với quyền của tài khoản đang mở MeiAgent và có thể thay đổi tệp bên ngoài dự án.

## Phím tắt

| Phím | Tác dụng |
| --- | --- |
| Enter hoặc Shift+Enter | Gửi tin, xếp hàng khi đang bận, hoặc xuống dòng với Shift |
| Ctrl+Enter | Ngắt tác vụ đang chạy để gửi ngay |
| Esc hai lần | Dừng tác vụ và xóa hàng chờ |
| Ctrl+U | Chọn tệp đính kèm |
| Ctrl+N hoặc Ctrl+Shift+F | Tạo cuộc trò chuyện hoặc tìm trong lịch sử |
| Ctrl+Shift+T hoặc Ctrl+Shift+E | Trở về cuộc trò chuyện trước hoặc lưu trữ và khôi phục |
| Ctrl+Shift+M | Chọn kết nối tiếp theo |
| Ctrl+B | Ẩn hoặc hiện thanh bên |

Sau khi dịch vụ khởi động lại, xem các tin còn chờ rồi khôi phục thành bản nháp để kiểm tra trước khi gửi. Mở [cấu hình và giới hạn](configuration.md) để xem cách đặt thư mục mặc định, giới hạn tệp và thiết lập kết nối.
