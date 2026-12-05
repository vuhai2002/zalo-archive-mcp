import type { OutboxTextStyle } from "../storage/outbox-item-mapping.js";
import { markdownToZaloStyles } from "../outbox/markdown-to-zalo-styles.js";
import { checkOutboxStyles } from "../outbox/outbox-text-styles.js";

/**
 * Bản xem trước của một tin sắp gửi, viết bằng markdown mà khung chat của Claude hiện được, để người dùng duyệt ngay trong
 * khung chat trước khi gửi (người dùng duyệt mẫu 05/12/2026). Nhận chữ + định dạng Zalo (đầu ra của markdown-to-zalo-styles.ts):
 * - cả tin nằm trong khối trích dẫn `>` (đường gạch bên trái), tách khỏi lời của Claude;
 * - chữ có màu tô bằng công thức toán viết giữa câu `\(\color{#rrggbb}{\textbf{...}}\)`: cách duy nhất khung chat của
 *   Claude Desktop / claude.ai tô màu chữ (HTML, `$...$` không hiện); đậm / nghiêng của đoạn màu đi vào trong công thức;
 * - đậm / nghiêng / gạch ngang của chữ thường thành `**` / `*` / `~~`; dòng toàn chữ cỡ lớn thành dòng tiêu đề `###`;
 * - danh sách thành danh sách markdown; xuống dòng giữ như Zalo (ngắt dòng cứng).
 * Ký tự markdown trong chữ được thoát (trừ trong link), ký tự LaTeX trong đoạn màu cũng vậy, để hiện đúng như chữ gửi đi.
 * Emoji đứng ngoài công thức (font công thức không có emoji). Gạch chân, cỡ chữ nhỏ không hiện được nên bỏ qua. Module thuần.
 */
const MARK: Record<string, string> = { b: "**", i: "*", s: "~~" };
const MD_ESCAPE = new Set(["\\", "`", "*", "_", "~", "[", "]", "<", ">", "|", "#", "$"]);
const TEX_ESCAPE: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  "#": "\\#",
  $: "\\$",
  "%": "\\%",
  "&": "\\&",
  _: "\\_",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};
const URL_RE = /https?:\/\/\S+/g;
/** Emoji và các mã đi kèm emoji (nối ZWJ, chọn kiểu FE0F, khung phím 20E3); viết bằng mã số để file không chứa ký tự ẩn */
const EMOJI_JOINERS = String.fromCharCode(0x200d, 0xfe0f, 0x20e3);
const PICTOGRAPH = new RegExp(`[\\p{Extended_Pictographic}${EMOJI_JOINERS}]`, "u");
const NBSP = String.fromCharCode(0xa0);
const isSpace = (ch: string | undefined) => ch !== undefined && /\s/.test(ch);

/** Vị trí (đơn vị UTF-16) thuộc emoji: emoji là cặp hai đơn vị nên phải xét theo cả ký tự, không theo từng đơn vị */
function pictographIndexes(line: string): Set<number> {
  const out = new Set<number>();
  let i = 0;
  for (const ch of line) {
    if (PICTOGRAPH.test(ch)) for (let k = 0; k < ch.length; k++) out.add(i + k);
    i += ch.length;
  }
  return out;
}

type CharFormat = { marks: Set<string>; color: string | null; big: boolean };
type LineKind = "blank" | "text" | "heading" | "list";

function formatPerChar(text: string, styles: OutboxTextStyle[]) {
  const fmt: CharFormat[] = Array.from({ length: text.length }, () => ({ marks: new Set<string>(), color: null, big: false }));
  const list = new Map<number, string>();
  const indent = new Map<number, number>();
  for (const s of styles) {
    for (const code of s.st.split(",")) {
      if (code === "lst_1" || code === "lst_2") list.set(s.start, code);
      else if (/^ind_\d0$/.test(code)) indent.set(s.start, Number(code.slice(4, -1)));
      else
        for (let c = s.start; c < Math.min(s.start + s.len, text.length); c++) {
          if (MARK[code]) fmt[c]!.marks.add(code);
          else if (/^c_[0-9a-f]{6}$/.test(code)) fmt[c]!.color = code.slice(2);
          else if (code === "f_18" || code === "f_20") fmt[c]!.big = true;
        }
    }
  }
  return { fmt, list, indent };
}

/** Khóa của đoạn màu: màu + đậm / nghiêng; khoảng trắng nằm giữa hai ký tự cùng khóa thì thuộc luôn đoạn đó */
function colorKeys(line: string, fmt: CharFormat[]): Array<string | null> {
  const pict = pictographIndexes(line);
  const own = fmt.map((f, i) =>
    f.color && !isSpace(line[i]) && !pict.has(i) ? `${f.color}|${f.marks.has("b") ? "b" : ""}${f.marks.has("i") ? "i" : ""}` : null,
  );
  return own.map((k, i) => {
    if (k || !isSpace(line[i])) return k;
    let p = i - 1;
    while (p >= 0 && isSpace(line[p])) p--;
    let n = i + 1;
    while (n < line.length && isSpace(line[n])) n++;
    return p >= 0 && n < line.length && own[p] && own[p] === own[n] ? own[p]! : null;
  });
}

function texOf(chars: string, key: string): string {
  const [color, flags] = key.split("|") as [string, string];
  let body = [...chars].map((ch) => TEX_ESCAPE[ch] ?? ch).join("");
  body = `\\text${flags.includes("b") ? "bf" : ""}{${body}}`;
  if (flags.includes("i")) body = `\\textit{${body}}`;
  return `\\(\\color{#${color}}{${body}}\\)`;
}

/** Một dòng: chữ thường mang dấu markdown, đoạn màu thành công thức. Dấu `**` không đứng sát khoảng trắng (markdown không nhận) */
function renderInline(line: string, fmt: CharFormat[]): string {
  const inUrl = new Set<number>();
  for (const m of line.matchAll(URL_RE)) for (let i = m.index; i < m.index + m[0].length; i++) inUrl.add(i);
  const keys = colorKeys(line, fmt);
  const lead = line.length - line.trimStart().length;
  const own = fmt.map((f, i) => (keys[i] ? new Set<string>() : f.marks));
  const marks = own.map((m, i) => {
    if (keys[i] || !isSpace(line[i])) return m;
    let p = i - 1;
    while (p >= 0 && isSpace(line[p])) p--;
    let n = i + 1;
    while (n < line.length && isSpace(line[n])) n++;
    return p >= 0 && n < line.length ? new Set([...own[p]!].filter((x) => own[n]!.has(x))) : new Set<string>();
  });
  const runEnd = (mark: string, from: number) => {
    let j = from;
    while (j < line.length && marks[j]!.has(mark)) j++;
    return j;
  };
  let out = "";
  const stack: string[] = [];
  for (let i = 0; i <= line.length; ) {
    const want = i < line.length ? marks[i]! : new Set<string>();
    let keep = 0;
    while (keep < stack.length && want.has(stack[keep]!)) keep++;
    for (let j = stack.length - 1; j >= keep; j--) out += MARK[stack[j]!];
    stack.length = keep;
    if (i === line.length) break;
    if (keys[i]) {
      let j = i;
      while (j < line.length && keys[j] === keys[i]) j++;
      out += texOf(line.slice(i, j), keys[i]!);
      i = j;
      continue;
    }
    for (const m of [...want].filter((x) => !stack.includes(x)).sort((a, b) => runEnd(b, i) - runEnd(a, i))) {
      out += MARK[m];
      stack.push(m);
    }
    const ch = line[i]!;
    out += i < lead ? NBSP : !inUrl.has(i) && MD_ESCAPE.has(ch) ? `\\${ch}` : ch;
    i++;
  }
  return out;
}

/** Dòng chữ thường mà markdown hiểu thành dấu khối (gạch đầu dòng, đánh số, gạch ngang dòng) thì thoát ký tự đầu */
function escapeLineStart(s: string): string {
  if (/^[-+=](\s|[-+=]*$)/.test(s)) return `\\${s}`;
  const num = /^(\d{1,9})([.)])(\s|$)/.exec(s);
  return num ? `${num[1]}\\${s.slice(num[1]!.length)}` : s;
}

export function chatPreviewOf(text: string, styles: OutboxTextStyle[]): string {
  const { fmt, list, indent } = formatPerChar(text, styles);
  const lines: Array<{ md: string; kind: LineKind }> = [];
  const counters = new Map<number, number>();
  let start = 0;
  for (const line of text.split("\n")) {
    const at = start;
    start += line.length + 1;
    const f = fmt.slice(at, at + line.length);
    const prev = lines.at(-1)?.kind ?? "blank";
    if (!line.trim()) {
      lines.push({ md: "", kind: "blank" });
      counters.clear();
      continue;
    }
    const inline = renderInline(line, f);
    const lst = list.get(at);
    if (lst) {
      const level = indent.get(at) ?? 0;
      for (const k of [...counters.keys()]) if (k > level) counters.delete(k);
      // Danh sách được phép ngay sau đoạn chữ vì luôn bắt đầu bằng "-" hoặc "1." (markdown cho hai dấu này cắt ngang đoạn)
      const n = (counters.get(level) ?? 0) + 1;
      if (lst === "lst_2") counters.set(level, n);
      else counters.delete(level);
      lines.push({ md: `${"   ".repeat(level)}${lst === "lst_2" ? `${n}.` : "-"} ${inline}`, kind: "list" });
      continue;
    }
    counters.clear();
    // Dòng chữ ngay sau danh sách: chèn dòng trống, không thì markdown nhập dòng đó vào mục cuối của danh sách
    if (prev === "list") lines.push({ md: "", kind: "blank" });
    const pict = pictographIndexes(line);
    const big = f.every((x, i) => isSpace(line[i]) || pict.has(i) || x.big);
    lines.push(big ? { md: `### ${inline}`, kind: "heading" } : { md: escapeLineStart(inline), kind: "text" });
  }
  while (lines.at(-1)?.kind === "blank") lines.pop();
  // Hai dòng chữ liền nhau: ngắt dòng cứng (hai khoảng trắng cuối dòng), không thì markdown nối thành một dòng
  return lines
    .map((l, i) => (l.kind === "text" && lines[i + 1]?.kind === "text" ? `${l.md}  ` : l.md))
    .map((md) => (md ? `> ${md}` : ">"))
    .join("\n");
}

/** Chữ Claude viết cho lệnh gửi (cú pháp markdown / thẻ của kho) -> bản xem trước, đúng như tin sẽ ra sau khi kho đổi định dạng */
export function chatPreviewOfMarkup(input: string): string {
  const f = markdownToZaloStyles(input);
  // Hàng đợi cắt khoảng trắng hai đầu rồi dời định dạng theo: xem trước cũng vậy
  const checked = checkOutboxStyles(f.styles, f.text);
  return chatPreviewOf(f.text.trim(), "styles" in checked ? checked.styles : []);
}
