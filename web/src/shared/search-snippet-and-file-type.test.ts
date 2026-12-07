import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileTypeOfName } from "./file-type-of-name";
import { firstMatchIndex, matchRanges, snippetAround } from "./search-snippet";

describe("đoạn trích quanh chữ khớp", () => {
  it("chữ khớp gần đầu: giữ nguyên câu (gộp xuống dòng)", () => {
    assert.equal(snippetAround("Hẹn ở quán\nQuế Lư nhé", "que lu"), "Hẹn ở quán Quế Lư nhé");
  });

  it("chữ khớp nằm xa: cắt phía trước tại ranh giới từ, mở đầu bằng ...", () => {
    assert.equal(snippetAround("một hai ba bốn năm sáu bảy tám chín mười Quế Lư ở Bàu Lý", "que lu", 10), "... chín mười Quế Lư ở Bàu Lý");
  });

  it("vị trí khớp không dấu / không hoa thường, lấy chỗ khớp sớm nhất trong các từ; không khớp thì -1", () => {
    assert.equal(firstMatchIndex("Quán Quế Lư", "LƯ quan"), 0);
    assert.equal(firstMatchIndex("Đi Bàu Lý", "bau ly"), 3);
    assert.equal(firstMatchIndex("abc", "xyz"), -1);
    assert.equal(snippetAround("không khớp gì cả", "xyz"), "không khớp gì cả");
  });

  it("từ có dấu nối: khớp các mẩu liền nhau với dấu nào ở giữa cũng được, như server và Zalo PC", () => {
    const q = "admin@example.com";
    assert.deepEqual(matchRanges("Hỏi admin@example.com để", q), [[4, 21]]);
    assert.deepEqual(matchRanges("https://admin.example.com/login", q), [[8, 25]]);
    assert.deepEqual(matchRanges("nguyen@example.com rồi admin", q), [], "các mẩu không liền nhau thì không tô");
    const long = `${"chữ đệm ".repeat(8)}xem admin.example.com nhé`;
    assert.ok(snippetAround(long, q).startsWith("... "), "chỗ khớp xa đầu: đoạn trích bắt đầu gần chỗ khớp");
    assert.ok(snippetAround(long, q).includes("admin.example.com"));
  });

  it("tìm nguyên cụm (ô Tìm kiếm như Zalo): tô trọn cụm liền nhau, không tô mẩu chữ nằm trong chữ khác, đảo thứ tự thì không tô", () => {
    assert.deepEqual(matchRanges("Có con đò đi qua", "có con đ", "phrase"), [[0, 8]], "chữ cuối gõ dở: tô đúng phần đã gõ");
    assert.deepEqual(matchRanges("Có con đò đi qua", "o", "phrase"), [], "một chữ cái lẻ khớp nguyên chữ, không tô giữa chữ");
    assert.deepEqual(matchRanges("Có con đò đi qua", "ó con", "phrase"), [], "phải bắt đầu ở đầu một chữ");
    assert.deepEqual(matchRanges("Có con đò đi qua", "co", "words"), [[0, 2], [3, 5]], "kiểu từng từ (tên người) vẫn như cũ");
    assert.deepEqual(matchRanges("Hẹn ở quán\nQuế Lư nhé", "quán quế lư", "phrase"), [[6, 17]], "xuống dòng giữa các chữ vẫn liền cụm");
    assert.deepEqual(matchRanges("Lư quế", "quế lư", "phrase"), []);
    const long = "dê một hai ba bốn năm sáu bảy tám chín mười rồi dắt con dê qua đồi nhé";
    assert.equal(snippetAround(long, "dắt con dê qua đồi", 10, "phrase"), "... mười rồi dắt con dê qua đồi nhé", "đoạn trích bám đúng chỗ cả cụm khớp");
  });

  it("gõ dở từng ký tự (như ô tìm gửi đi sau mỗi lần ngừng gõ): mọi bước từ 2 ký tự đều tô đúng phần đã gõ", () => {
    const text = "Chiều nay dắt con dê qua đồi nhé";
    assert.deepEqual(matchRanges(text, "C", "phrase"), [], "một chữ cái lẻ không khớp giữa chữ");
    for (let i = 2; i <= text.length; i++) {
      const q = text.slice(0, i).trim();
      assert.deepEqual(matchRanges(text, q, "phrase"), [[0, q.length]], `gõ "${q}"`);
    }
  });
});

describe("loại file theo tên", () => {
  it("nén / nhạc / video / ảnh có biểu tượng; văn phòng có chữ viết tắt; lạ thì file xám", () => {
    assert.deepEqual(fileTypeOfName("Ảnh sự kiện.zip"), { icon: "zip", label: null, tone: "purple" });
    assert.equal(fileTypeOfName("Quán Quế Lư.M4A").icon, "audio");
    assert.equal(fileTypeOfName("1005(4).mp4").icon, "video");
    assert.equal(fileTypeOfName("ChatGPT Image.png").tone, "teal");
    assert.equal(fileTypeOfName("2020 Tai lieu.pdf").label, "PDF");
    assert.equal(fileTypeOfName("2020.01.15. Khung mau 7.psd").label, "Ps");
    assert.equal(fileTypeOfName("Kế hoạch.xlsx").label, "X");
    assert.deepEqual(fileTypeOfName("tai-lieu-khong-duoi"), { icon: "file", label: null, tone: "gray" });
    assert.equal(fileTypeOfName(null).icon, "file");
  });
});
