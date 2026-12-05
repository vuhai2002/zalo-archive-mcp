import { LIST_LINE_RE, markdownToZaloStyles, type ZaloFormatted } from "./markdown-to-zalo-styles.js";

/**
 * Chữ Claude viết cho các lệnh gửi của MCP -> chữ + định dạng Zalo, kèm một bước dọn khoảng cách: Zalo tự chừa khoảng trống
 * phía trên và dưới mỗi danh sách (khoảng 15px), nên dòng trống nằm sát danh sách làm tin thưa gần gấp đôi chỗ khác. Bỏ mọi
 * dòng trống nằm ngay trên / dưới / giữa các dòng danh sách ('- ', '1. ') trước khi đổi (người dùng chốt 05/12/2026).
 * Chỉ dùng cho chữ Claude soạn (và bản xem trước của nó); tin người dùng tự gõ trên dashboard và phép kiểm của read_thread
 * vẫn đi thẳng markdownToZaloStyles. Module thuần.
 */
export function withoutBlankLinesAroundLists(input: string): string {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const isBlank = (l: string | undefined) => l !== undefined && l.trim() === "";
  const isList = (l: string | undefined) => l !== undefined && LIST_LINE_RE.test(l);
  const near = (from: number, step: 1 | -1) => {
    let i = from;
    while (isBlank(lines[i])) i += step;
    return lines[i];
  };
  return lines.filter((l, i) => !(isBlank(l) && (isList(near(i, -1)) || isList(near(i, 1))))).join("\n");
}

export function formatOutgoingText(input: string): ZaloFormatted {
  return markdownToZaloStyles(withoutBlankLinesAroundLists(input));
}
