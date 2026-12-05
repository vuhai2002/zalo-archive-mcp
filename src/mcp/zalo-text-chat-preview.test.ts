import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { markdownToZaloStyles } from "../outbox/markdown-to-zalo-styles.js";
import { chatPreviewOf } from "./zalo-text-chat-preview.js";

/** Chữ Claude viết cho lệnh gửi -> bản xem trước trong khung chat */
const preview = (input: string) => {
  const f = markdownToZaloStyles(input);
  return chatPreviewOf(f.text, f.styles);
};

describe("bản xem trước tin trong khung chat của Claude", () => {
  it("tin mẫu đã duyệt: khối gạch trái, tiêu đề lớn có màu, màu giữa câu, danh sách, xuống dòng giữ như Zalo", () => {
    const input = [
      "📣 <big><red>**THÔNG BÁO ĐỔI LỊCH BUỔI HỌP**</red></big>",
      "",
      "Kính gửi cả nhóm,",
      "",
      "Buổi họp chuyển sang <red>**9h00 Thứ Bảy, ngày 14/03/2026**</red> tại phòng 2.",
      "",
      "📌 <green>**VIỆC MANG THEO**</green>",
      "1. Báo cáo tiến độ của từng tổ",
      "2. **Danh sách việc còn tồn** (gửi trước <orange>17h Thứ Sáu</orange>)",
      "Link tài liệu:",
      "https://example.com/lich-hop",
      "",
      "Cần hỗ trợ, nhắn @Lan nhé.",
      "**Cảm ơn cả nhóm!**",
    ].join("\n");
    assert.equal(
      preview(input),
      [
        String.raw`> ### 📣 \(\color{#db342e}{\textbf{THÔNG BÁO ĐỔI LỊCH BUỔI HỌP}}\)`,
        ">",
        "> Kính gửi cả nhóm,",
        ">",
        String.raw`> Buổi họp chuyển sang \(\color{#db342e}{\textbf{9h00 Thứ Bảy, ngày 14/03/2026}}\) tại phòng 2.`,
        ">",
        String.raw`> 📌 \(\color{#15a85f}{\textbf{VIỆC MANG THEO}}\)`,
        "> 1. Báo cáo tiến độ của từng tổ",
        String.raw`> 2. **Danh sách việc còn tồn** (gửi trước \(\color{#f27806}{\text{17h Thứ Sáu}}\))`,
        ">",
        "> Link tài liệu:  ",
        "> https://example.com/lich-hop",
        ">",
        "> Cần hỗ trợ, nhắn @Lan nhé.  ",
        "> **Cảm ơn cả nhóm!**",
      ].join("\n"),
    );
  });

  it("thoát ký tự: markdown trong chữ thường (trừ link), LaTeX trong đoạn màu; dòng trông như danh sách giữ là chữ", () => {
    const text = "Giá a*b [x] #1 $5 https://example.com/a_b\n- không phải danh sách\n2. cũng vậy\nGiảm 50% & A_B";
    const styles = [{ start: text.indexOf("50%"), len: 9, st: "c_db342e" }];
    assert.equal(
      chatPreviewOf(text, styles),
      [
        String.raw`> Giá a\*b \[x\] \#1 \$5 https://example.com/a_b  `,
        String.raw`> \- không phải danh sách  `,
        String.raw`> 2\. cũng vậy  `,
        String.raw`> Giảm \(\color{#db342e}{\text{50\% \& A\_B}}\)`,
      ].join("\n"),
    );
  });

  it("đậm / nghiêng / gạch ngang lồng nhau; dấu không đứng sát khoảng trắng; nghiêng trong đoạn màu; emoji ra ngoài công thức", () => {
    assert.equal(preview("<b>Đặc biệt: </b>xem ~~cũ~~ ***mới***"), "> **Đặc biệt:** xem ~~cũ~~ ***mới***");
    assert.equal(preview("<green>*nhẹ nhàng* 🌿 thôi</green>"), String.raw`> \(\color{#15a85f}{\textit{\text{nhẹ nhàng}}}\) 🌿 \(\color{#15a85f}{\text{thôi}}\)`);
  });

  it("danh sách lồng: bậc con thụt vào; dòng chữ sau danh sách tách bằng dòng trống", () => {
    assert.equal(preview("1. Một\n  - Con\n2. Hai\nHết"), ["> 1. Một", ">    - Con", "> 2. Hai", ">", "> Hết"].join("\n"));
  });
});
