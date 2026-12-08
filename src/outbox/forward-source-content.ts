import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { linkPreviewOf } from "../archive/zalo-link-preview.js";
import type { OutboxFile, OutboxTextStyle } from "../storage/outbox-item-mapping.js";
import { isOutboxStyleCode, MAX_STYLES } from "./outbox-text-styles.js";
import { fileKind, resolveOutboxFiles } from "./resolve-outbox-files.js";

/**
 * Nội dung của các tin sẽ chuyển tiếp, lấy NGUYÊN từ kho (không qua tay model): chữ gốc kèm định dạng gốc (đậm, màu, cỡ chữ,
 * danh sách...), ảnh / video / file đã tải về kho. Ảnh / video / file đi lại đúng dạng của tin gốc (file gửi dạng file thì vẫn là
 * thẻ file). Thứ tự và cách gộp các tin thành từng phần gửi: forward-content-in-original-order.ts.
 */
export type ForwardMedia = { sourceId: number; file: OutboxFile };
/** Thư mục media của kho (đọc file đính kèm) và thư mục dữ liệu (chặn file nội bộ); không có thì chỉ chuyển tiếp chữ / link */
export type MediaDirs = { mediaRoot: string; dataDir: string };

export type SourceRow = { id: number; msg_id: string; msg_type: string; text: string | null; recalled_at: string | null; raw_json: string | null };

/** Loại tin mang ảnh / video / file chuyển tiếp được (tin chữ, link chỉ lấy chữ dù có dòng đính kèm) */
const MEDIA_MSG_TYPES = new Set(["chat.photo", "chat.doodle", "chat.gif", "chat.video.msg", "share.file"]);
const MEDIA_KINDS = new Set(["photo", "gif", "video", "file"]);
const COLOR_CODE = /^c_[0-9a-f]{6}$/;
export const NOT_FORWARDABLE_KINDS = "Kho chuyển tiếp được tin chữ, link, ảnh, video, file (chưa chuyển tiếp được sticker, tin thoại, danh thiếp, bình chọn...).";
export const TEXT_ONLY_HERE = "Chia sẻ trên dashboard chỉ chuyển tiếp được tin chữ và link.";

function contentOf(raw: string | null): unknown {
  try {
    return raw ? (JSON.parse(raw) as { content?: unknown }).content : undefined;
  } catch {
    return undefined;
  }
}

const field = (content: unknown, key: string): unknown =>
  content && typeof content === "object" ? (content as Record<string, unknown>)[key] : undefined;

/** Chữ sẽ chuyển tiếp: tin chữ thì đúng chữ gốc (tin dài Zalo lưu dạng { title }); tin link thì chữ của tin; ảnh thì chú thích */
export function forwardableText(row: Pick<SourceRow, "msg_type" | "text" | "raw_json">): string | null {
  const content = contentOf(row.raw_json);
  if (row.msg_type === "webchat") {
    const title = field(content, "title");
    const text = typeof content === "string" ? content : typeof title === "string" ? title : (row.text ?? "");
    return text.trim() ? text : null;
  }
  if (row.msg_type === "chat.recommended") return linkPreviewOf(content)?.text ?? null;
  if (row.msg_type === "chat.photo") {
    const caption = field(content, "title");
    return typeof caption === "string" && caption.trim() ? caption : null;
  }
  return null;
}

/**
 * Định dạng gốc của tin chữ (`content.params` = `{"styles":[{start,len,st}]}`, vị trí theo chữ gốc) -> định dạng gửi đi: giữ
 * nguyên mã Zalo hiểu (kể cả màu ngoài 4 màu của thanh định dạng), bỏ mã lạ và đoạn rỗng, cắt đoạn thò ra ngoài chữ.
 */
export function forwardableStyles(row: Pick<SourceRow, "msg_type" | "raw_json">, text: string): OutboxTextStyle[] {
  if (row.msg_type !== "webchat") return [];
  const params = field(contentOf(row.raw_json), "params");
  if (typeof params !== "string") return [];
  let styles: unknown;
  try {
    styles = (JSON.parse(params) as { styles?: unknown } | null)?.styles;
  } catch {
    return [];
  }
  if (!Array.isArray(styles)) return [];
  const out: OutboxTextStyle[] = [];
  for (const raw of styles.slice(0, MAX_STYLES)) {
    const s = raw as { start?: unknown; len?: unknown; st?: unknown } | null;
    const start = Number(s?.start);
    const end = Math.min(start + Number(s?.len), text.length);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || typeof s?.st !== "string") continue;
    const codes = [...new Set(s.st.split(",").map((c) => c.trim().toLowerCase()))].filter((c) => isOutboxStyleCode(c) || COLOR_CODE.test(c));
    if (codes.length > 0) out.push({ start, len: end - start, st: codes.join(",") });
  }
  return out;
}

/** Ảnh / video / file của một tin -> mục gửi, giữ dạng gốc (file gửi dạng file thì vẫn là thẻ file) */
export function mediaOf(db: DatabaseSync, row: SourceRow, dirs: MediaDirs | null): ForwardMedia[] | string {
  if (!MEDIA_MSG_TYPES.has(row.msg_type)) return [];
  if (!dirs) return TEXT_ONLY_HERE;
  const atts = db.prepare("SELECT id, kind FROM attachments WHERE msg_id = ? ORDER BY id").all(row.msg_id) as Array<{ id: number; kind: string }>;
  if (atts.length === 0 || atts.some((a) => !MEDIA_KINDS.has(a.kind))) return `tin #${row.id} (${row.msg_type}) chưa có file trong kho để chuyển tiếp.`;
  const out: ForwardMedia[] = [];
  for (const a of atts) {
    const r = resolveOutboxFiles(db, dirs, { attachmentIds: [a.id] });
    if ("error" in r) return `tin #${row.id}: ${r.error.replace(/^Không gửi: /, "").replace(/\. Không xếp tin nào\.$/, "")}`;
    const file = r.files[0]!;
    const kind = a.kind === "file" ? "file" : a.kind === "video" ? fileKind(path.basename(file.path)) : "image";
    out.push({ sourceId: row.id, file: { ...file, kind } });
  }
  return out;
}
