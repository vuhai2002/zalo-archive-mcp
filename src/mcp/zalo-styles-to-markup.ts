import { ESCAPABLE, FORMAT_TAG_RE, LIST_LINE_RE, markdownToZaloStyles } from "../outbox/markdown-to-zalo-styles.js";
import type { TextStyleSpan } from "../storage/message-text-styles.js";
import { textWithListMarkers } from "./format-rich-text-for-model.js";

/**
 * Chữ của tin có định dạng (đậm, màu, cỡ chữ, danh sách) đưa cho model, viết bằng ĐÚNG cú pháp mà lệnh gửi hiểu
 * (markdown-to-zalo-styles.ts): `<big><red><b>Tiêu đề</b></red></big>`, dòng danh sách "- " / "1. ". Model chép nguyên chữ
 * vào send_message / send_file là ra lại đúng định dạng của tin gốc. Dùng thẻ cho cả đậm / nghiêng / gạch ngang vì thẻ không
 * vướng luật "dấu đứng đúng chỗ" của `**` (đoạn đậm hay dính khoảng trắng ở cuối).
 *
 * Luôn tự kiểm: đổi chữ vừa dựng ngược lại bằng bộ đổi của lệnh gửi, phải ra đúng chữ gốc và đúng định dạng thể hiện được.
 * Thoát dấu ít trước (chỉ chỗ dễ bị hiểu nhầm), không khớp thì thoát mọi dấu, vẫn không khớp thì về cách cũ (chỉ thêm dấu
 * danh sách). Không thể hiện được: màu ngoài 4 màu của Zalo, thụt lề của dòng không phải danh sách, chỗ nhắc tên.
 */
const COLOR_TAG: Record<string, string> = { db342e: "red", f27806: "orange", f7b503: "yellow", "15a85f": "green" };
const SIZE_TAG = { small: "small", big: "big", xbig: "huge" } as const;
/** Thứ tự mở thẻ khi nhiều thẻ cùng mở một chỗ: cỡ, màu ngoài cùng */
const ORDER = ["small", "big", "huge", "red", "orange", "yellow", "green", "b", "i", "u", "s"];

type Mode = "minimal" | "full";

/** Thẻ đang có ở từng ký tự (tên thẻ: b, i, u, s, red..., small...) */
function tagsPerChar(text: string, spans: TextStyleSpan[]): Array<Set<string>> {
  const out = Array.from({ length: text.length }, () => new Set<string>());
  const color: Array<string | null> = Array(text.length).fill(null);
  const size: Array<string | null> = Array(text.length).fill(null);
  for (const s of spans) {
    if (s.mention) continue;
    for (let c = Math.max(0, s.start); c < Math.min(s.end, text.length); c++) {
      if (s.bold) out[c]!.add("b");
      if (s.italic) out[c]!.add("i");
      if (s.underline) out[c]!.add("u");
      if (s.strike) out[c]!.add("s");
      const col = s.color ? COLOR_TAG[s.color.slice(1).toLowerCase()] : undefined;
      if (s.color) color[c] = col ?? null;
      if (s.size) size[c] = SIZE_TAG[s.size];
    }
  }
  return out.map((set, c) => {
    if (color[c]) set.add(color[c]!);
    if (size[c]) set.add(size[c]!);
    return set;
  });
}

/** Mỗi dòng: là mục danh sách nào, thụt mấy bậc (chỉ tính cho mục danh sách - dòng thường thụt lề không thể hiện được) */
function lineBlocks(text: string, spans: TextStyleSpan[]): Array<{ start: number; line: string; list: "bullet" | "number" | null; indent: number }> {
  let start = 0;
  return text.split("\n").map((line) => {
    const at = start;
    start += line.length + 1;
    const list = spans.find((s) => s.list && s.start === at)?.list ?? null;
    const indent = list ? Math.max(0, ...spans.filter((s) => s.indent && s.start === at).map((s) => s.indent!)) : 0;
    return { start: at, line, list, indent };
  });
}

const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);

/** Một ký tự chữ thường -> chữ viết ra, thoát dấu nếu bộ đổi có thể hiểu nhầm */
function escapeChar(line: string, i: number, mode: Mode): string {
  const ch = line[i]!;
  if (ch === "<") return FORMAT_TAG_RE.test(line.slice(i)) || mode === "full" ? "\\<" : ch;
  if (ch === "\\") return mode === "full" || ESCAPABLE.has(line[i + 1] ?? "") ? "\\\\" : ch;
  if (ch === "*" || ch === "_") return mode === "full" || !(isWordChar(line[i - 1]) && isWordChar(line[i + 1])) ? `\\${ch}` : ch;
  if (ch === "~") return mode === "full" || line[i - 1] === "~" || line[i + 1] === "~" ? "\\~" : ch;
  return ch;
}

/** Một dòng: chữ + thẻ, đóng thẻ đúng thứ tự lồng (trong ra ngoài) vì bộ đổi ghép cặp theo ngăn xếp */
function renderLine(line: string, tags: Array<Set<string>>, mode: Mode): string {
  const runEnd = (tag: string, from: number) => {
    let j = from;
    while (j < line.length && tags[j]!.has(tag)) j++;
    return j;
  };
  let out = "";
  const stack: string[] = [];
  for (let i = 0; i <= line.length; i++) {
    const want = i < line.length ? tags[i]! : new Set<string>();
    let keep = 0;
    while (keep < stack.length && want.has(stack[keep]!)) keep++;
    for (let j = stack.length - 1; j >= keep; j--) out += `</${stack[j]}>`;
    stack.length = keep;
    if (i === line.length) break;
    const open = [...want]
      .filter((t) => !stack.includes(t))
      .sort((a, b) => runEnd(b, i) - runEnd(a, i) || ORDER.indexOf(a) - ORDER.indexOf(b));
    for (const t of open) {
      out += `<${t}>`;
      stack.push(t);
    }
    out += escapeChar(line, i, mode);
  }
  return out;
}

function render(text: string, spans: TextStyleSpan[], mode: Mode): string {
  const tags = tagsPerChar(text, spans);
  const counters = new Map<number, number>();
  return lineBlocks(text, spans)
    .map(({ start, line, list, indent }) => {
      const body = renderLine(line, tags.slice(start, start + line.length), mode);
      for (const level of [...counters.keys()]) if (level > indent || !list) counters.delete(level);
      if (list === "number") {
        const n = (counters.get(indent) ?? 0) + 1;
        counters.set(indent, n);
        return `${"  ".repeat(indent)}${n}. ${body}`;
      }
      if (list === "bullet") {
        counters.delete(indent);
        return `${"  ".repeat(indent)}- ${body}`;
      }
      // Dòng thường mà trông như dòng danh sách ("• ...", "2. ...") thì thoát dấu để không thành danh sách
      const m = LIST_LINE_RE.exec(body);
      if (!m) return body;
      const markAt = m[1]!.length + (m[2] ? 0 : m[3]!.length);
      return `${body.slice(0, markAt)}\\${body.slice(markAt)}`;
    })
    .join("\n");
}

/** Chữ dựng ra đổi ngược bằng bộ đổi của lệnh gửi có ra đúng chữ gốc + đúng định dạng thể hiện được không */
function roundTrips(text: string, spans: TextStyleSpan[], markup: string): boolean {
  const back = markdownToZaloStyles(markup);
  if (back.text !== text) return false;
  const want = tagsPerChar(text, spans);
  const got = tagsPerChar(text, []);
  const blocks = new Map<number, { list: string | null; indent: number }>();
  const CODE_TAG: Record<string, string> = { c_db342e: "red", c_f27806: "orange", c_f7b503: "yellow", c_15a85f: "green", f_13: "small", f_18: "big", f_20: "huge" };
  for (const s of back.styles) {
    for (const code of s.st.split(",")) {
      if (code === "lst_1" || code === "lst_2") blocks.set(s.start, { ...(blocks.get(s.start) ?? { indent: 0 }), list: code === "lst_1" ? "bullet" : "number" });
      else if (code.startsWith("ind_")) blocks.set(s.start, { ...(blocks.get(s.start) ?? { list: null }), indent: Number(code.slice(4, -1)) });
      else for (let c = s.start; c < s.start + s.len; c++) got[c]!.add(CODE_TAG[code] ?? code);
    }
  }
  for (let c = 0; c < text.length; c++) {
    if (text[c] === "\n") continue;
    const a = [...want[c]!].sort().join();
    const b = [...got[c]!].sort().join();
    if (a !== b) return false;
  }
  return lineBlocks(text, spans).every((l) => {
    const b = blocks.get(l.start);
    return (b?.list ?? null) === l.list && (l.list ? (b?.indent ?? 0) === l.indent : true);
  });
}

const hasFormat = (spans: TextStyleSpan[]) =>
  spans.some((s) => !s.mention && (s.bold || s.italic || s.underline || s.strike || s.color || s.size || s.list || s.indent));

export function textWithFormatMarkup(text: string, spans: TextStyleSpan[]): string {
  if (!hasFormat(spans)) return text;
  for (const mode of ["minimal", "full"] as const) {
    const markup = render(text, spans, mode);
    if (roundTrips(text, spans, markup)) return markup;
  }
  return textWithListMarkers(text, spans);
}
