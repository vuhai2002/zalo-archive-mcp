import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatOutgoingText, withoutBlankLinesAroundLists } from "./outgoing-text-format.js";

describe("chữ Claude soạn để gửi: bỏ dòng trống sát danh sách (Zalo tự chừa khoảng quanh danh sách)", () => {
  it("bỏ dòng trống ngay trên và dưới danh sách; đoạn chữ khác giữ nguyên dòng trống", () => {
    const input = "Đoạn mở đầu thử\n\nĐồ mang theo:\n\n1. Mang bút chì\n2. Giấy nháp kẻ ô\n\n\nHẹn gặp ở cổng nhé\n\nĐoạn kết thử";
    assert.equal(
      withoutBlankLinesAroundLists(input),
      "Đoạn mở đầu thử\n\nĐồ mang theo:\n1. Mang bút chì\n2. Giấy nháp kẻ ô\nHẹn gặp ở cổng nhé\n\nĐoạn kết thử",
    );
    const f = formatOutgoingText(input);
    assert.equal(f.text, "Đoạn mở đầu thử\n\nĐồ mang theo:\nMang bút chì\nGiấy nháp kẻ ô\nHẹn gặp ở cổng nhé\n\nĐoạn kết thử");
    assert.deepEqual(
      f.styles.map((s) => [f.text.slice(s.start, s.start + s.len), s.st]),
      [
        ["Mang bút chì", "lst_2"],
        ["Giấy nháp kẻ ô", "lst_2"],
      ],
    );
  });

  it("dòng trống giữa hai mục danh sách cũng bỏ; dòng thoát dấu '\\-' không phải danh sách nên giữ dòng trống", () => {
    assert.equal(withoutBlankLinesAroundLists("- Ý thứ nhất thử\n\n- Ý thứ hai thử"), "- Ý thứ nhất thử\n- Ý thứ hai thử");
    assert.equal(withoutBlankLinesAroundLists("Đoạn mở đầu thử\n\n\\- Dòng thoát dấu"), "Đoạn mở đầu thử\n\n\\- Dòng thoát dấu");
  });
});
