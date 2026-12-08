# Song Kỳ

Trang tài khoản nằm ở `/`. Sau khi đăng nhập, người chơi vào sảnh tại `/lobby`. Bàn tập luyện và luật chơi nằm ở `/play` và có thể mở với tư cách khách.

## Chạy trên máy local

Yêu cầu Node.js 22 trở lên.

```sh
npm ci
npm run db:check
npm run db:init
npm start
```

Mở [localhost:3000](http://localhost:3000). `db:init` tạo hoặc cập nhật các bảng `songky_*` và có thể chạy lại.

## Cấu hình máy chủ

Dùng [.env.example](.env.example) làm mẫu và điền giá trị vào `.env` hoặc biến môi trường của máy chủ.

| Biến | Giá trị |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL của Neon. Máy chủ cũng đọc `URL_DATABASE` và định dạng cũ `URL_DATABASE: …` trong `.env`. |
| `APP_ORIGIN` | Địa chỉ truy cập chính xác của trang, ví dụ `http://localhost:3000` hoặc `https://cosongky.mtsoft.id.vn`. |
| `PORT` | Cổng Node.js lắng nghe, mặc định `3000`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Thông tin OAuth client loại **Web application** trong Google Cloud. |
| `SMTP_URL` | URL SMTP của nhà cung cấp email giao dịch. Mã hóa phần tên người dùng và mật khẩu theo URL nếu chúng chứa ký tự đặc biệt. Ví dụ `smtps://user:password@smtp.example.com:465` hoặc `smtp://user:password@smtp.example.com:587` với STARTTLS. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Cấu hình thay cho `SMTP_URL`. Dùng cổng 465 cho TLS trực tiếp hoặc 587 cho STARTTLS. |
| `MAIL_FROM` | Địa chỉ gửi đã được nhà cung cấp SMTP cho phép. Nếu để trống, ứng dụng dùng `SMTP_USER` khi giá trị đó là một địa chỉ email. |
| `TRUST_PROXY` | Dùng `1` khi có đúng một reverse proxy tin cậy trước Node.js. Proxy phải thay thế header chuyển tiếp từ client. |

Trong cấu hình Google, thêm redirect URI `http://localhost:3000/auth/google/callback` khi thử local. Khi triển khai, thêm `https://cosongky.mtsoft.id.vn/auth/google/callback` nếu đó là tên miền dùng để chạy ứng dụng. Nếu màn hình đồng ý của Google đang ở chế độ thử nghiệm, thêm tài khoản cần thử vào danh sách test users. [Hướng dẫn Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect?hl=vi)

Chạy ứng dụng bằng Node.js trên máy chủ hỗ trợ Node hoặc dịch vụ tương đương. Nếu tên miền hiện phục vụ trang tĩnh, cấu hình tên miền trỏ tới dịch vụ Node để các URL `/api/auth/*` và `/auth/google/*` hoạt động. Chạy `npm run db:init` trước khi đưa phiên bản mới vào sử dụng.

Trên Vercel, đặt `APP_ORIGIN=https://cosongky.mtsoft.id.vn`, `DATABASE_URL`, `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` trong **Settings → Environment Variables → Production**. Thêm callback của tên miền vào Google Cloud và redeploy sau khi cập nhật biến. Chạy `npm run db:init` với cùng cơ sở dữ liệu mà Production sử dụng để tạo các bảng tài khoản.

Thêm cấu hình SMTP vào cùng môi trường Production để bật đăng ký bằng email. Trong Google Auth Platform, dùng trang chủ của ứng dụng và URL `https://cosongky.mtsoft.id.vn/privacy` cho thông tin Branding.

## Sử dụng tài khoản

- **Đăng ký bằng email.** Nhập tên, email và mật khẩu từ 12 ký tự. Email xác nhận ghi địa chỉ tài khoản và chứa liên kết dùng một lần, có hiệu lực 30 phút. Khi mở liên kết, nhập lại mật khẩu đã đặt rồi đăng nhập. Mật khẩu được lưu dưới dạng băm và được nhập trên trang Song Kỳ.
- **Đăng nhập Google.** Có thể tạo tài khoản bằng Gmail hoặc Google Workspace. Google xác thực địa chỉ email trong luồng này.
- **Dùng Google với tài khoản đã đăng ký.** Đăng nhập bằng mật khẩu, chọn **Liên kết Google** trên trang chơi và chọn tài khoản Google có cùng email. Lần sau có thể dùng nút Google trên trang đăng nhập.

## Chơi trong sảnh

1. Chọn trò chơi, dùng **Lọc theo đồng hồ** để chọn bàn phù hợp hoặc bấm **Tạo bàn**. Người tạo bàn ngồi ghế Đỏ.
2. Ở bàn đấu người, người thứ hai mở bàn và chọn **Ngồi ghế Lam**. Chủ bàn có thể sao chép mã hoặc mời một người trong danh sách **Đang online**. Người nhận mở lời mời từ sảnh hoặc bàn đang xem.
3. Mở **Tập luyện** để chọn loại cờ, cấp độ máy và phe bạn cầm.

Sảnh chia nhóm cờ tướng các nước, chiếm đất và nối điểm, cờ đam và cờ nhảy, cờ gieo hạt. Mỗi loại có bàn online hai ghế, chế độ xem và tập luyện với máy. Với **Cờ nhảy Trung Quốc**, chọn **Cùng thiết bị** trong Tập luyện để chơi từ 2 đến 6 người.

- **Cờ vây 19 × 19.** Tính diện tích kiểu Trung Quốc, Trắng được cộng 7,5 điểm, áp dụng luật cấm lặp lại thế bàn. Sau hai lượt bỏ liên tiếp, đồng hồ dừng và hai bên đánh dấu nhóm quân chết, xác nhận điểm hoặc tiếp tục đánh. [Đối chiếu luật Cờ vây](https://britgo.org/rules/compare.html).
- **Caro, Gomoku và Renju.** Caro cần đúng năm quân và tối thiểu một đầu mở. Gomoku cho phép chuỗi dài hơn năm. Renju dùng khai cuộc tự do, áp dụng các nước cấm cho Đen. [Luật Renju](https://www.renju.se/rif/rifrules.htm).
- **Ô ăn quan và Bao.** Ô ăn quan tính một quan bằng mười dân. Bao dùng biến thể la kujifunza với hai hạt mỗi hố lúc bắt đầu. [Luật Ô ăn quan](https://colorvietnam.com/o-an-quan), [luật Bao](https://en.wikipedia.org/wiki/Bao_(game)#Rules).

Neon lưu ghế, thế cờ, lịch sử nước đi và lời mời. Trình duyệt cập nhật trạng thái định kỳ để ứng dụng có thể chạy trên Vercel. Làm mới hoặc mở lại bàn bằng mã để tiếp tục ván. Chạy `npm run db:init` để tạo bảng bàn chơi và danh sách online khi cập nhật từ phiên bản cũ.

## Hồ sơ ván và đồng hồ

Mỗi ván trong bàn online có mã ván riêng. Đấu lại tạo hồ sơ mới và giữ hồ sơ cũ. Mở **Ván đấu của bạn** trong sảnh để tải hồ sơ Word hoặc tải PGN cho ván cờ vua có đủ SAN. Chỉ người tham gia mới truy cập được hồ sơ.

**Hồ sơ kỳ thủ** cho phép đổi tên hiển thị, ảnh đại diện và lời giới thiệu, đồng thời xem Elo và thứ hạng theo loại cờ. Khi ngồi chơi, dùng nút **Ẩn hồ sơ trong ván** hoặc **Hiện hồ sơ trong ván** để thay đổi hiển thị tại riêng bàn đó.

- **Phân loại.** Hồ sơ ghi loại cờ, biến thể luật, đối thủ, chế độ thường/xếp hạng/máy, phe, người chơi, phiên bản luật và cấp máy. Xếp hạng Elo áp dụng cho bàn hai người có đồng hồ, khởi điểm 1200. Cấu hình thời gian ghi tốc độ như Blitz hoặc Bullet.
- **Đồng hồ.** Có các cấu hình không giới hạn, Fischer, trễ giờ và byo-yomi. Máy chủ tính thời điểm bắt đầu, kết thúc, hết giờ, thời gian suy nghĩ và thời gian còn lại. Hồ sơ dùng thời gian UTC và số mili giây. Kết quả hết giờ được ghi tại hạn thực tế của đồng hồ khi máy chủ nhận yêu cầu tiếp theo.
- **Nước đi và kết quả.** Hồ sơ ghi SAN và FEN cho cờ vua, FEN cho cờ tướng và ký hiệu tọa độ hoặc trạng thái lưới cho biến thể tương ứng. Trận đấu ghi phong cấp, chiếu, ăn quân và lý do kết thúc theo bộ luật đang chạy. Đấu thường hai người có thể đề nghị đi lại hoặc tạm dừng đồng hồ. Cả hai dạng yêu cầu đều cần đối thủ đồng ý. Khi đi lại, hồ sơ giữ nước đã thu hồi trong sự kiện và khôi phục đồng hồ về thời điểm bắt đầu lượt đó.
- **Phân tích cờ vua.** Tên khai cuộc và mã ECO lấy từ [bộ dữ liệu Lichess CC0](https://github.com/lichess-org/chess-openings), khớp theo chuỗi SAN. Hồ sơ ván đã kết thúc hiển thị điểm vật chất/vị trí, tỷ lệ nước đạt điểm cao nhất và nhãn chất lượng từ bộ đánh giá một nước. Đây là phân tích nông của engine hiện có. Ván không khớp khai cuộc và nước cờ cũ thiếu ký hiệu có thể để trống.
- **Dữ liệu trình duyệt.** Số lần ẩn trang, độ trễ đo từ trình duyệt, sự kiện mất mạng/có mạng và thống kê thời gian suy nghĩ là số liệu quan sát. Website ghi nền tảng Web. Các tín hiệu này không được dùng để tự động phạt hay kết luận gian lận.

Chạy `npm run db:init` trước khi cập nhật ứng dụng. Bàn từ phiên bản trước được chuyển khi mở lại. Những mốc thời gian và trạng thái cũ chưa từng được lưu sẽ trống trong hồ sơ.
