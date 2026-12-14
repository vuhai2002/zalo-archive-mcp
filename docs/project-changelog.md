# Changelog

Bản gọn theo tính năng. Ví dụ và số liệu chỉ mô tả hành vi, không lấy từ dữ liệu thật của ai.

## 2026-10-28 - 2026-10-29: nền tảng kho (0.1.0 - 0.4.0)

- Kho SQLite mỗi nick: tin 1-1 và nhóm (cả tin mình gửi), thu hồi, đính kèm, hội thoại; tìm toàn văn không dấu.
- Listener zca-js (`selfListen`, bản vá nhận tin 1-1 cmd 551), nhật ký JSONL thô ghi trước khi parse, `pnpm replay-journal`.
- Nối lại ở tầng app: backoff, chờ lâu khi bị phiên Zalo Web khác đá, phân biệt mất mạng với phiên chết, ghi khoảng máy ngủ.
- Tải media từ CDN Zalo: kiểm host mỗi bước redirect, trần cỡ, sha256, thử lại; ảnh JPG hỏng thì lấy bản JXL gốc đổi sang PNG.
- Xin Zalo cấp lại link media hết hạn rồi tải lại, có giãn nhịp và trần mỗi ngày.
- Lấy bù tin lỡ nhiều trang và lấy bù cảm xúc sau khi tắt máy.
- Đồng bộ lịch sử cũ từ điện thoại (giải mã bản sao lưu, đổi id điện thoại sang id web, không nhập trùng).
- Lưu cảm xúc và sự kiện nhóm (thêm, rời, đổi tên, đổi ảnh, phó nhóm...) thành tin hệ thống giữa khung chat.
- Hàng đợi gửi + cổng gửi ở daemon: tin lẻ chỉ giãn vài giây; gửi nhiều người có nhịp ngẫu nhiên, khung giờ, trần ngày,
  chỉ tới bạn bè; khóa khẩn cấp tự bật ở lỗi gửi đầu tiên, không bao giờ gửi lại.
- MCP stdio: đọc, tìm, gửi ngay, hẹn giờ, gửi nhiều người, nháp; nội dung tin bọc ranh giới chống prompt injection.
- Dashboard web (Hono + React): thiết lập hoàn toàn trên dashboard (mật khẩu lần đầu, đăng nhập Zalo bằng QR), đổi nick
  giữ dữ liệu, chế độ Chỉ đọc theo nick, chỉ nghe 127.0.0.1, chặn Host lạ.
- Tự chạy daemon ẩn khi đăng nhập Windows, lệnh dừng daemon.
- Giao diện kiểu Zalo PC: thanh icon, khung chat bong bóng, định dạng chữ, album ảnh dạng lưới, thẻ thông báo, tin cuộc gọi,
  mã biểu cảm, bảng thông tin hội thoại, ghim, tìm trong danh sách, scrollbar mảnh.

## 2026-10-30 - 2026-11-03: hiển thị và lấy lại dữ liệu

- Dashboard tự cập nhật bằng Server-Sent Events, không cần tải lại trang.
- Tìm kiếm kiểu Zalo PC: tìm trong hội thoại, lọc người gửi / ngày, Nhắc bạn / Biểu cảm, nhảy tới đúng tin.
- Tên gợi nhớ ở mọi chỗ, xem trước đủ tên + biểu tượng, thẻ cuộc gọi, mục Thành viên và Link.
- Xem ảnh / video ngay trong dashboard; icon riêng cho dashboard.
- Thông báo nhóm theo đúng mẫu câu của Zalo, lấy bù sự kiện nhóm lỡ lúc tắt máy.
- Trang Tổng quan gọn lại: khoảng mất kết nối, sự kiện kết nối.
- File Zalo đã xóa khỏi máy chủ hiện "Đã hết hạn" như Zalo, không phí lượt xin lại link.
- Lấy lại ảnh / video / file Zalo đã xóa từ bản Zalo PC trên máy (chỉ đọc thư mục Zalo PC, không sửa).
- Đồng bộ toàn bộ lịch sử từ điện thoại: thử lại khi tải bản sao lưu, nhập nhanh hơn nhiều lần.
- Tải ảnh gif chọn trong Zalo (bản chép của Zalo mất thì lấy bản Tenor gốc).
- My Documents: tin bạn xóa trên Zalo thì kho xóa theo; tin thu hồi ẩn sau nút con mắt; thẻ danh thiếp; bấm trích dẫn
  nhảy tới tin gốc.

## 2026-11-06 - 2026-11-09: gửi tin như Zalo, quản lý dữ liệu

- Tự thử lại đăng nhập khi mạng chưa sẵn lúc bật máy; nhắc đồng bộ từ điện thoại khi phiên mới có thể thiếu tin.
- Tin link như Zalo (chữ đầy đủ, thẻ xem trước), nhắc tên (@) tô xanh, nhảy tới tin dài thấy đầu tin.
- Chùm ảnh xếp theo thuật toán của Zalo PC; khung soạn tin kiểu Zalo (hẹn giờ, lưu nháp, Enter gửi).
- Lấy từ Zalo PC thêm file bị làm nhiễu, video gửi dạng file, tin thoại; đổi JXL sang PNG ở luồng phụ.
- Gửi qua kho có nhắc tên (@), trả lời (trích dẫn), thu hồi (chỉ khi được bảo); thả cảm xúc; gửi ngay như Zalo.
- Chia sẻ (chuyển tiếp) một tin tới nhiều hội thoại trên dashboard; Xóa khỏi kho (xóa tin + file không ai dùng).
- MCP `send_file`: gửi file / ảnh / video (chặn cứng file bí mật và dữ liệu nội bộ của kho); đọc quanh một tin; thành viên
  nhóm.
- Quản lý dữ liệu kiểu Zalo: dung lượng kho, file theo hội thoại, file lớn, xem nhanh, xóa file giữ tin; Cài đặt thành cửa sổ
  như Zalo PC; trang Hàng đợi làm lại gọn như Zalo.

## 2026-11-10 - 2026-11-12: hoàn thiện như Zalo PC

- Bình chọn nhóm hiện như Zalo PC (thẻ bình chọn, xem kết quả, chỉ xem); thẻ nhắc hẹn của nhóm.
- Gửi file qua kho theo thứ tự chùm ảnh, file khác, chữ sau cùng (tin chữ luôn đi SAU ảnh / file).
- MCP `list_threads` lọc hội thoại chưa trả lời; kết quả đọc nhắc cách trả lời trích dẫn bằng `reply_to`.
- Sticker gửi liền nhau xếp hàng như Zalo; thẻ link và viên cảm xúc như Zalo PC.
- Tìm email, link, số có dấu nối khớp cả cụm liền nhau; kết quả tìm ghép avatar thành viên cho nhóm không có ảnh.
- Xem / nghe file ngay trong kho (PDF, nhạc, video, ảnh, txt), báo trước file đã hết hạn; đọc file Word (.docx) ngay
  trong kho bằng `docx-preview` (dựng trong iframe sandbox, link chỉ giữ http / https / mailto).
- Thông báo thêm người vào nhóm nối tên bằng dấu phẩy, "và N người nữa", avatar ghép; thẻ đầu nhóm.
- Chùm ảnh / video gộp chung, tách khung khi có tin chen giữa; số cảm xúc của chùm đếm theo lần bấm.
- Chế độ trình chiếu: khi chia sẻ màn hình, danh sách chỉ còn các hội thoại chọn sẵn (chọn nhanh theo thẻ Phân loại của Zalo,
  đọc bằng getLabels - chỉ đọc), ẩn Hàng đợi và Tổng quan, thêm hội thoại bằng cách gõ từ 3 chữ, thoát phải xác nhận và
  quên danh sách.
- MCP hẹn giờ gửi ảnh / file (`send_file` có `send_date` + `send_time`): file ngoài kho được chép vào kho lúc hẹn.
- Hàng đợi: nút Gửi ngay cho tin lẻ đang hẹn giờ.

## 2026-11-13: gửi ảnh / file và định dạng tin nhắn trên dashboard

- Khung soạn tin có nút Gửi hình ảnh (chùm ảnh) và Đính kèm File (menu Chọn File / Chọn Thư mục như Zalo, thư mục gói thành
  một file .zip; thẻ file kể cả ảnh / video, qua cờ `asFile` của bản vá zca-js); file chọn, dán hay kéo thả đều nằm chờ trong
  khay dưới ô nhập ("N file", ô + để thêm, X để bỏ), Enter mới gửi; icon vẽ theo dáng icon của Zalo.
- Thanh Định dạng tin nhắn như Zalo (Ctrl+Shift+X): đậm, nghiêng, gạch chân, gạch ngang, cỡ chữ, màu chữ, bỏ định dạng, gạch
  đầu dòng, đánh số, thụt lề, hoàn tác, mở rộng ô soạn; bật thì dán giữ định dạng, tắt thì dán chữ trơn.
- Tin trong kho hiện thêm cỡ Rất lớn, danh sách gạch đầu dòng / đánh số và thụt lề; cỡ chữ đúng px của Zalo.
- Test Hàng đợi không còn phụ thuộc năm của máy.
- MCP: chữ gửi đi định dạng được bằng markdown + thẻ ngắn (đậm, nghiêng, gạch, màu, cỡ, danh sách, thụt lề); `send_file` có
  `as_file` gửi ảnh / video thành thẻ file; `read_thread` / `search_messages` hiện lại dấu danh sách cho tin có danh sách.
- Repo chuẩn bị public: gỡ dữ liệu thật khỏi toàn bộ lịch sử; luật "KHÔNG đưa dữ liệu thật vào repo" trong `CLAUDE.md`.
  Nhật ký thay đổi chi tiết chỉ giữ trên máy (`plans/`, không lên git).

## 2026-11-14: tra số điện thoại và nhắn người chưa kết bạn

- MCP `lookup_phones`: tra một danh sách số điện thoại trên Zalo như ô Tìm kiếm (daemon tra dần theo nhịp, trần ngày, khung giờ
  lô; mỗi số tra một lần rồi giữ kết quả), trả ai có Zalo (tên Zalo + mã hội thoại), ai không có; tự nghỉ khi Zalo trả mã lạ hoặc
  khi một chuỗi dài "không có Zalo" mà số mốc cũng không ra; `recheck` / `cancel`.
- `send_batch` gửi được tới người chưa kết bạn và định dạng chữ từng tin; luật cũ "lô chỉ bạn bè" bỏ.
- Gửi tới người chưa kết bạn hỏng chỉ hỏng tin đó; 3 người liền hỏng mới bật khóa khẩn cấp.
- Cài đặt: thêm mục Tra số điện thoại (tối đa mỗi ngày, nhịp ngắn nhất / dài nhất).
- Khoảng listener không nghe ghi rõ Zalo đã gửi bù đủ chưa: mỗi lượt lấy bù lưu kết quả (đủ / dừng dở kèm lý do / đăng nhập lại
  bằng QR); `sync_status` và thẻ "Khoảng mất kết nối" ở Tổng quan hiện "Đã lấy bù đủ", "Có thể thiếu tin" (kèm cách lấy lại)
  hay "Chưa rõ", kèm số tin kho có trong khoảng - không còn gọi chung mọi khoảng là "có thể thiếu".
- Máy thức mà kết nối không đứt thì kho vẫn chủ động xin Zalo gửi bù, để khoảng ngủ ngắn cũng có kết quả; lượt lấy bù dừng dở
  thì lần kết nối sau xin lại ngay. Đồng bộ từ điện thoại phủ trọn một khoảng thì khoảng đó hiện "Đã đồng bộ từ điện thoại";
  nhãn "Chưa rõ" chỉ cách làm cho chắc (đồng bộ điện thoại ngày đó).

## 2026-11-16: lấy lại video gửi dạng file từ thư mục Zalo PC kiểu cũ

- Lấy lại media từ Zalo PC: file đính kèm (cả video gửi dạng file) giờ dò thêm bản ở thư mục video kiểu cũ (`video/<mã tin>`,
  `video/group/<mã tin>`), trước đây chỉ dò thư mục `resource` của hội thoại; bản tìm thấy vẫn phải khớp MD5 ghi trong tin.
- Cài đặt > Đồng bộ và sao lưu: nút chọn thư mục Zalo PC lưu file (`Zalo Received Files`) theo từng nick, bấm là mở hộp thoại
  chọn thư mục của Windows (daemon mở trên chính máy này, mở sẵn ở thư mục đang chọn); kho dò thư mục này trước các chỗ tự
  đoán khi lấy lại file. Bỏ chọn được; mỗi lúc chỉ một hộp thoại.

## 2026-11-22: đổi nick không còn sót dữ liệu nick cũ

- "Tìm gần đây" ở ô tìm kiếm lưu riêng cho từng nick (trước đây trình duyệt nhớ chung một danh sách, đổi nick vẫn hiện hội thoại
  của nick kia); danh sách chung kiểu cũ bị bỏ vì không biết thuộc nick nào.
- Đổi nick lúc đang mở một hội thoại thì về danh sách hội thoại, không mở lại mã hội thoại của nick cũ (nick mới không có).

## 2026-11-24: báo có bản mới, cập nhật bằng agent

- Daemon hỏi GitHub Release (mặc định mỗi giờ một lần, lỗi mạng thì bỏ qua): có bản mới hơn thì thanh bên dashboard hiện nút
  "Có bản mới"; bấm mở hộp có prompt soạn sẵn (nút Sao chép) để dán cho agent tự cập nhật, kèm ghi chú phát hành và link
  GitHub. `sync_status` của MCP cũng ghi một dòng có bản mới. Tắt bằng `UPDATE_CHECK_ENABLED=false`.
- README có mục "Cập nhật": các bước agent làm theo (dừng khi có file sửa tay, không đụng `data/`, dừng daemon, `git pull
  --ff-only`, cài lại thư viện, build giao diện, bật lại daemon, nối lại MCP).
- `pnpm release X.Y.Z` cho người phát triển: đổi version, commit, tag, đẩy lên GitHub và tạo Release.
- Cài đặt > Giới thiệu: phiên bản đang chạy, nút "Kiểm tra cập nhật" (hỏi GitHub ngay, tối đa một lần thật mỗi phút), kết quả
  bản mới nhất / có bản mới / chưa kiểm tra được, link mã nguồn, changelog, giấy phép và tác giả. Hỏi GitHub kèm ETag để lần
  hỏi lại khi Release chưa đổi không tốn lượt.

## 2026-11-25: tìm và đọc tin qua MCP có phân trang, lọc người gửi ở ô tìm chung

- `search_messages` báo tổng số tin khớp và đang ở tin thứ mấy; `offset` để lấy trang tiếp, hết thì nói "Đã hết kết quả".
- `search_messages` lọc người gửi bằng `sender_id`, `sender_name` (tên gợi nhớ / tên Zalo, không dấu; trùng nhiều người thì
  liệt kê để chọn lại bằng `sender_id`) hoặc `from_me` (tin của chính mình); mỗi lần chỉ dùng một kiểu.
- `read_thread` báo hội thoại có bao nhiêu tin, trang đang đọc còn bao nhiêu tin cũ hơn / mới hơn kèm mốc `before_id` /
  `after_id` để đọc tiếp.
- Dashboard, ô tìm chung: tab Tin nhắn và File có "Lọc theo: Người gửi / Ngày gửi" như Zalo PC. Người gửi có "Bạn" ở đầu, gõ
  tên để tìm người khác trong cả kho (`GET /api/senders?q=`), kèm số tin mỗi người.

## 2026-11-26: lấy bù tin lỡ không mất mốc khi mạng yếu

- Máy vừa thức Zalo trả chậm, mở máy chỗ chưa có wifi, wifi chập chờn: trang lấy bù không về thì hỏi lại cùng mốc, giãn
  dần, trang về trễ vẫn nhận; hết lần hỏi thì giữ mốc, lần nối sau xin tiếp. Trước đây trang đầu không về trong 8 giây là
  bỏ mốc, lần sau xin lại từ đầu hàng chờ (khoảng 2 tuần) và tin 1-1 mới bị kẹt phía sau, thành "Có thể thiếu tin".
- Còn nhiều trang thì lấy theo đợt (30 trang, nghỉ 1 phút) tới khi hết ngay trong lần nối đó, không bỏ dở chờ lần nối sau.
- Nhãn "Khoảng mất kết nối" ở Tổng quan / `sync_status`: lượt lấy bù đủ đến sau (tới 7 ngày, vd lần nối sau mới lấy hết)
  cũng tính cho khoảng trước, khoảng đó chuyển "Đã lấy bù đủ"; trước đây chỉ xét 30 phút sau lúc nối lại.
- `pnpm release` tự viết ghi chú phát hành từ các commit kể từ bản trước (Tính năng mới / Sửa lỗi / Khác) thay cho ghi chú
  GitHub tự sinh, vốn chỉ liệt kê pull request nên repo commit thẳng lên main chỉ còn dòng "Full Changelog". Hộp "Đã có
  bản mới" ẩn mục "Có gì mới" khi ghi chú không có dòng nào để hiện.

## 2026-11-26: mở thư mục chứa file

- Thẻ file trong khung chat và mục File của bảng thông tin hội thoại có nút thư mục: bấm là Explorer mở thư mục
  "File đã mở" của kho và chọn sẵn đúng file với tên thật. Kho lưu file theo mã nên tạo bản tên thật bằng hard link (cùng ổ,
  không tốn thêm dung lượng, tức thì kể cả file lớn), đặt chỉ đọc để lỡ lưu đè từ app khác không sửa bản trong kho; xóa file
  khỏi kho thì xóa luôn bản này.
- Xóa file media dùng unlink thay vì `fs.rmSync`: trên Windows, Node 24 `rmSync` gặp đường dẫn có chữ có dấu thì lặng lẽ
  không xóa.
- Mọi chỗ xóa file / thư mục (file tạm khi tải, file chờ gửi, bản sao lưu điện thoại, cookie khi đăng xuất, khóa daemon...)
  dùng `removePathSync` thay cho `fs.rmSync`, để kho cài trong thư mục có chữ có dấu (vd thư mục người dùng tên tiếng Việt)
  vẫn dọn được.

## 2026-11-27: tìm người bằng số điện thoại, nút Nhắn tin trên danh thiếp

- Ô Tìm kiếm của dashboard: gõ số di động (0xxx, 84xxx, +84..., có dấu cách cũng được) thì hiện mục "Tìm qua số điện thoại"
  như Zalo PC. Số kho đã tra (kể cả qua `lookup_phones`) có ngay; chưa thì daemon hỏi Zalo một lần bằng phiên đang chạy, cùng
  đường tra với ô Tìm kiếm của Zalo, ghi chung bảng tra số và tính vào số lần tra trong ngày. Số không có Zalo nhớ một ngày.
  Bấm người tìm ra là mở hội thoại để nhắn, kể cả khi chưa kết bạn. Chỉ đọc hay chưa kết nối Zalo thì không hỏi Zalo.
- Danh thiếp có nút "Nhắn tin" như Zalo: mở hội thoại với người trên danh thiếp; chưa có trong kho thì thêm vào trước (đọc từ
  chính tin danh thiếp). Không có "Gọi điện" vì kho không gọi được.

## 2026-11-29: Quản lý dữ liệu dễ xem hơn

- Lưới file (Cài đặt > Quản lý dữ liệu): mỗi ô có thêm người gửi + ngày gửi; ảnh / video gửi dạng file (theo đuôi tên) cũng
  hiện hình xem trước như ảnh / video Zalo, trình duyệt không giải được thì lùi về biểu tượng file.
- Cửa sổ xem file: đầu cửa sổ ghi người gửi, hội thoại, dung lượng, ngày giờ; PDF và văn bản thuần xem ngay trong cửa sổ.
  Chỉ file trong kho được nhúng vào khung, và chỉ trong chính dashboard; trang khác vẫn cấm nhúng.
- "Xem tin gốc" mở tab mới, tab đang dùng giữ nguyên lưới file.
- Giữ Shift bấm để chọn cả khoảng như File Explorer, ở lưới file và danh sách hội thoại của Quản lý dữ liệu: bấm mục đầu, giữ
  Shift bấm mục cuối là chọn hết ở giữa; Shift bấm vào mục đang chọn thì bỏ chọn cả khoảng.
- Quản lý dữ liệu quay lại màn trước tức thì: trình duyệt nhớ dữ liệu từng màn (kể cả các trang đã tải, vị trí cuộn) và hiện
  ngay, hỏi máy chủ ở nền rồi chỉ cập nhật khi có đổi. Máy chủ đếm file theo loại trong một lượt thay vì bốn, và nhớ kết quả
  các phép đếm nặng tới khi kho có file mới tải xong / bị xóa. Hình xem trước video ở lưới chỉ tải khi ô hiện trên màn hình
  và dừng tải khi rời màn, không còn chiếm hết kết nối của trình duyệt.

## 2026-12-05: chuyển tiếp giữ nguyên định dạng

- Lệnh MCP mới `forward_message`: chuyển tiếp nguyên tin trong kho như nút Chia sẻ của Zalo, tới tối đa 100 hội thoại (bạn
  bè, nhóm, người chưa kết bạn). Kho lấy thẳng chữ, định dạng (đậm, màu, cỡ chữ, danh sách) và ảnh / video / file của tin gốc,
  Claude không phải chép lại. Chọn nhiều tin thì mỗi nơi nhận: ảnh / file trước (chùm ảnh), rồi chữ theo thời gian (chú thích
  ảnh trùng tin chữ chỉ gửi một lần, lấy bản có định dạng), rồi lời nhắn nếu có.
- Nút Chia sẻ của dashboard giữ định dạng: tin chữ có định dạng đi bằng tin thường kèm định dạng gốc (API chuyển tiếp của
  Zalo chỉ mang chữ trơn); tin không định dạng vẫn đi bằng API chuyển tiếp.
- `read_thread` / `search_messages` hiện định dạng của tin bằng đúng cú pháp lệnh gửi hiểu (`<b>`, `<red>`, `<big>`..., dòng
  `- ` / `1. `, dấu `\` trước ký tự thường dễ bị hiểu nhầm). Chép nguyên vào `send_message` là ra đúng định dạng; mỗi lần hiện
  đều tự kiểm đổi ngược phải ra đúng chữ gốc, không khớp thì hiện như cũ.
- Lệnh gửi hiểu thêm thẻ `<b>` `<i>` `<s>` (đậm, nghiêng, gạch ngang không vướng luật dấu đứng đúng chỗ) và `\-`, `\•`,
  `1\.` ở đầu dòng để dòng đó không thành danh sách.

## 2026-12-05: xem trước tin ngay trong khung chat

- Lệnh MCP mới `preview_message`: kho dựng sẵn bản xem trước của một tin (không gửi, không lưu) để Claude dán vào khung chat
  cho người dùng duyệt, gần như tin sẽ hiện trên Zalo: cả tin trong khối có đường gạch trái, chữ màu tô thật ngay giữa câu
  (khung chat tô màu được bằng công thức toán), đậm / nghiêng / gạch ngang, dòng chữ lớn thành tiêu đề, danh sách, xuống dòng
  giữ nguyên. `draft_message` trả kèm bản xem trước này.
- MCP có lời dặn chung (server instructions) mà ứng dụng Claude đọc mỗi khi nối vào kho: đưa tin cho người dùng duyệt thì dán
  bản xem trước, sửa thì dán lại, duyệt mới gửi; kèm cách trình bày tin thông báo / thư mời cho dễ đọc. Claude ở phiên, máy nào
  cài kho cũng làm như vậy mà không phải cấu hình thêm.
- Tin Claude soạn không còn thưa ở quanh danh sách: Zalo tự chừa khoảng trống trên dưới mỗi danh sách, nên kho bỏ dòng trống
  nằm sát danh sách trước khi gửi (và trong bản xem trước). Tin tự gõ trên dashboard giữ nguyên.

## 2026-12-07: ô Tìm kiếm tìm nguyên cụm như Zalo

- Ô Tìm kiếm của dashboard (tìm chung và tìm trong một hội thoại) coi cả câu gõ vào là một cụm: các chữ phải đứng liền nhau
  đúng thứ tự, không phân biệt dấu / hoa thường. Trước đây chỉ cần mỗi chữ có mặt ở đâu đó trong tin, nên một câu ngắn ra
  rất nhiều tin không liên quan và tin đúng bị đẩy xuống dưới.
- Đang gõ dở chữ cuối vẫn ra như Zalo ("dắt con d" ra tin có "dắt con dê"); chỉ gõ đúng một chữ cái thì khớp nguyên chữ để
  không quét cả kho.
- Tô xanh và đoạn trích bám đúng cụm khớp (kể cả phần chữ cuối đang gõ dở), bắt đầu ở đầu chữ. Câu dài cũng vậy: máy chủ
  và trình duyệt dùng chung luật khớp và giới hạn số chữ, tin nào tìm ra là tô được.
- Lệnh MCP `search_messages` giữ cách tìm theo từng từ khóa.

## 2026-12-07: dashboard tự nhận ra giao diện mới

- Tab dashboard mở từ trước khi cập nhật / dựng lại web không còn chạy giao diện cũ với máy chủ mới: tab hỏi máy chủ bản
  giao diện hiện tại (`GET /api/web-build`) lúc mở trang, khi nối lại daemon, khi quay lại tab và vài phút một lần.
- Khác bản thì hiện thanh nhỏ "Kho vừa có giao diện mới" + nút Tải lại. Tab đang ẩn thì tự tải lại luôn, trừ khi đang có chữ
  soạn dở (khi đó chỉ hiện nút, không làm mất chữ).

## 2026-12-07: mp4 gửi thành video xem trước

- Lệnh MCP `send_file` và chuyển tiếp video từ kho gửi mp4 thành khung video bấm xem ngay trong khung chat (như kéo video vào
  Zalo), không còn thành thẻ file phải tải về. Kho tự đọc khung hình + thời lượng của video và lấy ảnh bìa bằng Windows, không
  cần cài thêm gì.
- Nhiều video trong một lệnh gửi lần lượt nên tới đúng thứ tự đưa vào.
- Máy không lấy được ảnh bìa hoặc không đọc được khung hình thì video đó vẫn gửi, dạng thẻ file như trước.
- Muốn người nhận tải bản gốc thì gửi với `as_file: true` (hoặc nút Đính kèm File trên dashboard): vẫn là thẻ file.

## 2026-12-08: khóa khẩn cấp không còn bật oan khi mạng chưa lên

- Lỗi mạng mà yêu cầu chưa rời máy (chưa phân giải được tên miền, không nối được tới Zalo) và chưa phần nào của tin được gửi:
  tin trở về đầu hàng đợi, cả hàng tạm dừng ít giây rồi gửi lại đúng tin đó, không đánh hỏng, không bật khóa khẩn cấp.
  Lỗi đứt giữa chừng (không rõ Zalo đã nhận chưa) vẫn đánh hỏng + khóa như cũ.
- Máy vừa ngủ dậy: vòng gửi chờ khoảng 30 giây cho mạng và kết nối Zalo ổn định rồi mới gửi các tin đến hạn trong lúc ngủ.
- Tin kèm ảnh / file mà Zalo không trả mã tin cho phần chữ: đánh hỏng và khóa (trước đây lấy mã của ảnh thế vào nên báo "Đã
  gửi" dù phần chữ có thể không tới). Hỏng sau khi ảnh / file đã đi thì lời lỗi nói rõ đã gửi được một phần.
- Zalo không trả mã tin: lời lỗi và lý do khóa nói rõ đây thường là dấu hiệu gửi dồn dập, nên nghỉ một lúc rồi mới mở khóa;
  phản hồi gốc của Zalo được ghi vào log daemon.

## 2026-12-08: gửi lô nhiều tin mỗi người, chuyển tiếp đúng thứ tự và một lượt nhiều nơi

- `send_batch`: mỗi người nhận được một chuỗi tin theo đúng thứ tự đưa vào (chữ, ảnh / video / file, chữ...). Kho gửi hết chuỗi
  của một người (các tin cách nhau vài giây) rồi mới nghỉ theo nhịp lô và sang người kế tiếp, nên người nhận không phải chờ giữa
  chừng. File ngoài kho được chép một lần cho cả lô. Một tin trong chuỗi hỏng thì các tin sau tới người đó không gửi nữa.
- Bỏ trần ngày của lô (cả trong Cài đặt). Vẫn giữ khung giờ của lô và luật nhiều người chưa kết bạn hỏng liền nhau thì tự khóa.
- Chuyển tiếp nhiều tin giữ đúng thứ tự gốc: mỗi tin gốc đi đúng vị trí, ảnh cùng một chùm gốc vẫn thành một chùm, chú thích
  ảnh đi ngay sau ảnh. Trước đây mọi ảnh / file đi trước rồi mới tới chữ.
- Chuyển tiếp tới nhiều nơi gửi như hộp Chia sẻ của Zalo: mỗi tin gửi tới mọi nơi trong một lượt (chữ trơn qua API chuyển tiếp
  nhiều nơi của Zalo, tối đa 100 nơi một lần), tin sau chỉ đi khi tin trước xong ở mọi nơi. Nơi Zalo từ chối thì gửi lại một lần
  thành tin thường.
- Chuyển tiếp một ảnh lẻ không còn tải ảnh lên lại cho từng nơi: kho làm như Zalo, xin Zalo cấp link ảnh mới cho nơi nhận rồi
  chuyển tiếp, nên nhanh và nhẹ hơn nhiều khi gửi tới nhiều nơi. Link ảnh gốc đã hết hạn thì tự quay về tải ảnh từ kho lên.
  Chùm nhiều ảnh, video, file vẫn tải từ kho lên.
- Lệnh mới `pnpm restart-daemon` (Windows): dừng rồi chạy lại daemon ẩn, nhờ Explorer mở hộ nên daemon không tắt theo cửa sổ lệnh
  hay ứng dụng đã gọi lệnh. Từ chối khi có tin đang gửi dở (`--force` để bỏ qua).

## 2026-12-08: nhắc cả nhóm (@All)

- Các lệnh gửi của MCP (`send_message`, `schedule_message`, `draft_message`, `send_file`) nhắc được cả nhóm như chọn "Báo cho cả
  nhóm" của Zalo: viết `@All` trong tin và khai báo `{ user_id: "all", text: "@All" }` trong `mentions`. Mỗi tin một lần, vẫn nhắc
  thêm từng người trong cùng tin được.

## 2026-12-11: kho tự chạy lại sau khi bật máy

- Sau khi tắt / bật máy, daemon tự chạy có lúc không lên: file khóa của lần chạy trước còn lại, Windows cấp lại đúng số tiến
  trình đó cho chương trình khác, daemon tưởng đã có daemon đang chạy nên thoát. Giờ khóa ghi trước lần bật máy hiện tại được
  coi là khóa cũ; `pnpm stop` / `pnpm restart-daemon` cũng không còn có thể tắt nhầm chương trình khác.
- Lỗi làm daemon không chạy được được ghi vào `daemon.log` trước khi thoát (trước đây daemon chạy ẩn thoát mà log trống).

## 2026-12-14: bình chọn nhóm

- MCP có lệnh bình chọn như mục Bình chọn của Zalo: `create_poll` (chọn nhiều phương án, cho thêm phương án, ẩn kết quả tới khi
  bình chọn, ẩn người bình chọn, hạn kết thúc), `vote_poll`, `add_poll_options`, `share_poll`, `lock_poll`, và
  `list_polls` / `get_poll` để đọc kết quả (số phiếu, ai chọn gì). `read_thread` ghi mã bình chọn ở dòng bình chọn.
- Dashboard: nút Tạo bình chọn ở khung soạn của nhóm; cửa sổ Bình chọn cho chọn phương án rồi Xác nhận, thêm phương án, Chia sẻ,
  Khóa (người tạo).
- Ghim trên Zalo là lệnh MCP riêng, không gộp vào lúc tạo bình chọn: `list_pins` (đang ghim gì), `pin` (ghim một tin, nhóm hoặc 1-1;
  chưa ghim được bình chọn có sẵn - Zalo không cho), `unpin`. Hội thoại ghim được tối đa vài mục; ghim thêm khi đã đủ thì Zalo tự bỏ ghim mục cũ, kho báo rõ
  mục nào vừa bị bỏ. Ô Ghim trong cửa sổ Tạo bình chọn của dashboard cũng được kiểm như vậy.
- Daemon làm trên Zalo rồi lấy lại kết quả ngay. Khóa khẩn cấp và chế độ Chỉ đọc chặn mọi việc bình chọn; Zalo từ chối (vd nhóm
  chỉ cho trưởng nhóm tạo bình chọn) thì báo lỗi nguyên văn, không bật khóa khẩn cấp.
