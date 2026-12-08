import type { DatabaseSync } from "node:sqlite";
import type { OutboxItem } from "../storage/outbox-store.js";
import type { ForwardPhotoSource } from "../zalo/zca-forward-photo-by-renew-link-api.js";

/**
 * Nội dung một mục chuyển tiếp gửi được bằng API chuyển tiếp của Zalo, hoặc null = gửi kiểu thường (tin chữ / tải file từ kho
 * lên) tới từng nơi. Đo trên Zalo Web 2026-12-08:
 *
 * - `many` - chữ trơn (không định dạng, không nhắc tên, không trả lời): một lần gọi cho nhiều nơi, `msgType` "1", `msgInfo` =
 *   `{ message }` (zca-forward-to-many-api.ts).
 * - `photo` - MỘT ảnh lẻ của tin gốc: Zalo không tải ảnh lên lại mà cấp link mới cho từng nơi nhận rồi chuyển tiếp
 *   (zca-forward-photo-by-renew-link-api.ts). Lấy link + kích thước từ `content` của tin gốc trong kho; link gốc hết hạn thì
 *   Zalo từ chối cấp link, vòng gửi tự quay về tải ảnh từ kho lên.
 *
 * Chùm nhiều ảnh (để vẫn thành một chùm), video, file, gif, hình vẽ: luôn gửi kiểu thường.
 */
export type ZaloForwardContent =
  | { kind: "many"; msgType: string; msgInfo: Record<string, unknown> }
  | { kind: "photo"; photo: ForwardPhotoSource };

const TEXT_MSG_TYPE = "1";
const PHOTO_MSG_TYPE = "chat.photo";

export function zaloForwardContentOf(db: DatabaseSync, item: OutboxItem): ZaloForwardContent | null {
  const plain = item.styles.length === 0 && item.mentions.length === 0 && item.replyTo === null;
  if (item.files.length === 0) return plain && item.text.trim() ? { kind: "many", msgType: TEXT_MSG_TYPE, msgInfo: { message: item.text } } : null;
  if (item.files.length !== 1 || item.forwardOf === null || item.text.trim()) return null;
  const row = db.prepare("SELECT msg_type, raw_json FROM messages WHERE id = ?").get(item.forwardOf) as
    | { msg_type: string; raw_json: string | null }
    | undefined;
  if (row?.msg_type !== PHOTO_MSG_TYPE || !row.raw_json) return null;
  const photo = photoSourceOf(row.raw_json);
  return photo ? { kind: "photo", photo } : null;
}

const httpsUrl = (v: unknown): string => (typeof v === "string" && v.startsWith("https://") ? v : "");
/** Số dương (Zalo có lúc trả số dưới dạng chuỗi) */
const positive = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Ảnh trong dữ liệu gốc của tin: `content.href` (link thường), `content.thumb` (ảnh nhỏ), `content.params` là chuỗi JSON có
 * `hd`, `width`, `height`, `hdSize`. Như Zalo Web: link chính là bản HD nếu có. Thiếu link hay kích thước thì trả null.
 */
function photoSourceOf(rawJson: string): ForwardPhotoSource | null {
  try {
    const content = (JSON.parse(rawJson) as { content?: Record<string, unknown> }).content;
    if (!content || typeof content !== "object") return null;
    const params = (typeof content.params === "string" ? JSON.parse(content.params) : {}) as Record<string, unknown>;
    const href = httpsUrl(content.href);
    const hdUrl = httpsUrl(params.hd);
    const oriUrl = hdUrl || href;
    const thumbUrl = httpsUrl(content.thumb) || href;
    const width = positive(params.width);
    const height = positive(params.height);
    if (!oriUrl || !thumbUrl || width === null || height === null) return null;
    return { oriUrl, thumbUrl, hdUrl, width, height, hdSize: positive(params.hdSize) };
  } catch {
    return null;
  }
}
