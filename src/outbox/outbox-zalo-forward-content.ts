import type { DatabaseSync } from "node:sqlite";
import type { OutboxItem } from "../storage/outbox-store.js";

/**
 * Nội dung một mục chuyển tiếp gửi được bằng API chuyển tiếp nhiều nơi của Zalo (zca-forward-to-many-api.ts), hoặc null =
 * gửi kiểu thường (tin chữ / tải file lên) tới từng nơi.
 *
 * - Chữ trơn (không định dạng, không nhắc tên, không trả lời): `msgType` "1", `msgInfo` = `{ message }` - đúng như Zalo Web
 *   gửi (đo 2026-12-08).
 * - Ảnh / video / file / gif / hình vẽ: Zalo không tải file lên lại mà gửi thông tin của tin gốc đã nằm trên máy chủ Zalo (đọc
 *   từ mã Zalo Web). Mã loại theo bảng của zca-js; dạng `msgInfo` (dữ liệu `content` của tin gốc) CHƯA đo được vì lần thử
 *   chuyển tiếp ảnh trên Zalo Web bị lỗi, nên đường này TẮT cho tới khi thử trên nick phụ: mục ảnh / file vẫn tải file từ kho
 *   lên như trước. Chùm nhiều ảnh luôn đi kiểu thường để vẫn thành một chùm.
 */
export const ZALO_MEDIA_FORWARD_ENABLED = false;

const TEXT_MSG_TYPE = "1";
/** Loại tin trong kho -> mã loại tin Zalo (bảng `getClientMessageType` của zca-js) */
const MEDIA_MSG_TYPES: Record<string, string> = {
  "chat.photo": "32",
  "chat.doodle": "37",
  "chat.video.msg": "44",
  "share.file": "46",
  "chat.gif": "49",
};
/** Trường chùm ảnh trong `content.params`: ảnh chuyển tiếp lẻ thì bỏ, như Zalo Web làm */
const ALBUM_PARAMS = ["group_layout_id", "id_in_group", "is_group_layout", "total_item_in_group"];

export type ZaloForwardContent = { msgType: string; msgInfo: Record<string, unknown> };

export function zaloForwardContentOf(db: DatabaseSync, item: OutboxItem, mediaEnabled = ZALO_MEDIA_FORWARD_ENABLED): ZaloForwardContent | null {
  const plain = item.styles.length === 0 && item.mentions.length === 0 && item.replyTo === null;
  if (item.files.length === 0) return plain && item.text.trim() ? { msgType: TEXT_MSG_TYPE, msgInfo: { message: item.text } } : null;
  if (!mediaEnabled || item.files.length !== 1 || item.forwardOf === null || item.text.trim()) return null;
  const row = db.prepare("SELECT msg_type, raw_json FROM messages WHERE id = ?").get(item.forwardOf) as
    | { msg_type: string; raw_json: string | null }
    | undefined;
  const msgType = row ? MEDIA_MSG_TYPES[row.msg_type] : undefined;
  if (!row?.raw_json || !msgType) return null;
  let content: unknown;
  try {
    content = (JSON.parse(row.raw_json) as { content?: unknown }).content;
  } catch {
    return null;
  }
  if (!content || typeof content !== "object" || Array.isArray(content)) return null;
  return { msgType, msgInfo: withoutAlbumParams(content as Record<string, unknown>) };
}

function withoutAlbumParams(content: Record<string, unknown>): Record<string, unknown> {
  if (typeof content.params !== "string") return content;
  try {
    const params = JSON.parse(content.params) as Record<string, unknown>;
    for (const k of ALBUM_PARAMS) delete params[k];
    return { ...content, params: JSON.stringify(params) };
  } catch {
    return content;
  }
}
