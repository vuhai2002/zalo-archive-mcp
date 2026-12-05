import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { markdownToZaloStyles } from "../outbox/markdown-to-zalo-styles.js";
import type { TextStyleSpan } from "../storage/message-text-styles.js";
import { textWithListMarkers } from "./format-rich-text-for-model.js";
import { textWithFormatMarkup } from "./zalo-styles-to-markup.js";

const span = (start: number, end: number, extra: Partial<TextStyleSpan>): TextStyleSpan => ({
  start,
  end,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  color: null,
  size: null,
  ...extra,
});
const RED = "#db342e";
const GREEN = "#15a85f";

describe("read_thread hiện định dạng của tin bằng cú pháp lệnh gửi hiểu", () => {
  it("tin không định dạng (hay chỉ có chỗ nhắc tên) giữ nguyên chữ, không thoát dấu", () => {
    assert.equal(textWithFormatMarkup("a_b *c* <b>", []), "a_b *c* <b>");
    assert.equal(textWithFormatMarkup("@Lan xem nhé", [span(0, 4, { mention: true, color: "#0068ff" })]), "@Lan xem nhé");
  });

  it("thư mời mẫu: tiêu đề lớn đỏ đậm, đoạn đậm dính khoảng trắng, dòng màu, danh sách; dòng '• ' gõ tay giữ là chữ", () => {
    const text = "THƯ MỜI NGẮM CÒ\nNội dung: xem cò\nĐem trà\nÝ thứ A\nMục hai\n• Lan: 0900000000";
    const spans = [
      span(0, 15, { size: "big", bold: true, color: RED }),
      span(16, 26, { bold: true }),
      span(26, 32, { color: GREEN }),
      span(41, 48, { list: "bullet" }),
      span(49, 56, { list: "bullet" }),
      span(57, 58, { bold: true }),
    ];
    const markup = textWithFormatMarkup(text, spans);
    assert.equal(
      markup,
      [
        "<big><red><b>THƯ MỜI NGẮM CÒ</b></red></big>",
        "<b>Nội dung: </b><green>xem cò</green>",
        "Đem trà",
        "- Ý thứ A",
        "- Mục hai",
        "<b>•</b> Lan: 0900000000",
      ].join("\n"),
    );
    // Chép nguyên vào lệnh gửi: ra đúng chữ gốc
    assert.equal(markdownToZaloStyles(markup).text, text);
  });

  it("thoát dấu dễ hiểu nhầm (*, _, ~~, thẻ, \\, dòng trông như danh sách); dấu giữa hai chữ thì để nguyên", () => {
    const text = "Giá 2*3 = 6, ten_file\n*sao* ~~x~~ <b> a\\*\n2. không phải danh sách\n- vẫn là chữ";
    const markup = textWithFormatMarkup(text, [span(0, 3, { bold: true })]);
    assert.equal(
      markup,
      "<b>Giá</b> 2*3 = 6, ten_file\n\\*sao\\* \\~\\~x\\~\\~ \\<b> a\\\\\\*\n2\\. không phải danh sách\n\\- vẫn là chữ",
    );
    const back = markdownToZaloStyles(markup);
    assert.equal(back.text, text);
    assert.deepEqual(back.styles, [{ start: 0, len: 3, st: "b" }]);
  });

  it("màu ngoài 4 màu của Zalo không thể hiện được (bỏ màu, giữ phần còn lại); đánh số và bậc con như cũ", () => {
    const text = "Đầu mục\nKhâu đầu\nKhâu phụ\nKhâu kết";
    const spans = [
      span(0, 7, { color: "#123456", bold: true }),
      span(8, 16, { list: "number" }),
      span(17, 25, { list: "bullet" }),
      span(17, 25, { indent: 1 }),
      span(26, 34, { list: "number" }),
    ];
    assert.equal(textWithFormatMarkup(text, spans), "<b>Đầu mục</b>\n1. Khâu đầu\n  - Khâu phụ\n2. Khâu kết");
  });

  it("định dạng ngẫu nhiên: luôn chép lại ra đúng chữ gốc, hoặc về cách cũ (chỉ thêm dấu danh sách)", () => {
    const text = "Hẹn *họp* lúc 9h_00 nhé\n- dòng kẻ ngang\n<u>thẻ</u> và \\ cuối\n3. mục\nhết ~~";
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
    let fallbacks = 0;
    for (let k = 0; k < 300; k++) {
      const spans = Array.from({ length: 1 + rnd(5) }, () => {
        const start = rnd(text.length);
        const end = Math.min(text.length, start + 1 + rnd(20));
        const colors = [null, RED, GREEN, "#f27806"];
        const sizes = [null, "small", "big", "xbig"] as const;
        return span(start, end, { bold: rnd(2) === 1, italic: rnd(3) === 0, strike: rnd(4) === 0, underline: rnd(4) === 0, color: colors[rnd(4)]!, size: sizes[rnd(4)]! });
      });
      const out = textWithFormatMarkup(text, spans);
      if (out === textWithListMarkers(text, spans)) fallbacks++;
      else assert.equal(markdownToZaloStyles(out).text, text, out);
    }
    assert.ok(fallbacks < 15, `về cách cũ ${fallbacks} lần`);
  });
});
