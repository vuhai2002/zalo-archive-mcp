import type { DatabaseSync } from "node:sqlite";
import { POLL_MSG_TYPE, pollEventFromRawJson } from "../archive/zalo-poll-notice.js";
import type { PinMessagePayload } from "../storage/pin-request-store.js";

/**
 * Ghim một tin (như bấm Ghim tin nhắn trên Zalo): Zalo lưu mục ghim loại 2 với `params` nêu tin - mã tin toàn cục + mã tin của
 * máy gửi, người gửi, và tiêu đề / ảnh nhỏ tùy loại tin để thanh ghim hiện được. Dựng từ bản tin kho đã lưu; tên field theo
 * Zalo Web. Người gửi chỉ dùng tên Zalo công khai (mục ghim ai trong hội thoại cũng thấy), không dùng tên gợi nhớ.
 */
type Row = {
  thread_id: string;
  msg_id: string;
  cli_msg_id: string | null;
  sender_id: string;
  sender_name: string | null;
  msg_type: string;
  text: string;
  recalled_at: string | null;
  raw_json: string | null;
};

/** Tiêu đề ghim: thanh ghim chỉ hiện một dòng, chữ quá dài chỉ làm nặng lệnh */
const MAX_TITLE = 500;
const clip = (v: unknown) => {
  const t = String(v ?? "").trim();
  return t.length > MAX_TITLE ? `${t.slice(0, MAX_TITLE - 3)}...` : t;
};
const obj = (v: unknown): Record<string, unknown> => {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v !== "string" || !v.trim().startsWith("{")) return {};
  try {
    return obj(JSON.parse(v) as unknown);
  } catch {
    return {};
  }
};

/** Số loại tin của Zalo (dùng trong mục ghim, trích dẫn) theo msgType kho lưu; lạ thì coi là tin chữ */
const CLIENT_TYPE: Record<string, number> = {
  "chat.voice": 31,
  "chat.photo": 32,
  "chat.sticker": 36,
  "chat.doodle": 37,
  "chat.recommended": 38,
  "chat.link": 38,
  "chat.location.new": 43,
  "chat.video.msg": 44,
  "share.file": 46,
  "chat.gif": 49,
};

export function pinMessageParams(row: Row): string {
  const raw = obj(row.raw_json);
  const content = obj(raw.content);
  const extra = obj(content.params);
  const type = CLIENT_TYPE[row.msg_type] ?? 1;
  const uidFrom = typeof raw.uidFrom === "string" && raw.uidFrom !== "0" ? raw.uidFrom : row.sender_id;
  const base = {
    client_msg_id: String(row.cli_msg_id ?? raw.cliMsgId ?? row.msg_id),
    global_msg_id: row.msg_id,
    senderUid: uidFrom,
    senderName: row.sender_name ?? (typeof raw.dName === "string" ? raw.dName : ""),
  };
  const thumb = String(content.thumb ?? "");
  switch (type) {
    case 32:
    case 37:
    case 44:
      return JSON.stringify({ ...base, thumb, title: clip(content.description ?? content.title ?? ""), msg_type: type });
    case 31:
      return JSON.stringify({ ...base, msg_type: type });
    case 36:
      return JSON.stringify({ ...base, extra: JSON.stringify({ id: content.id ?? "", catId: content.catId ?? "", type: content.type ?? "" }), msg_type: type });
    case 38:
      return JSON.stringify({ ...base, href: String(content.href ?? ""), thumb, title: clip(content.title ?? content.href ?? ""), msg_type: type });
    case 43:
      return JSON.stringify({ ...base, title: clip(content.title ?? content.description ?? row.text), msg_type: type });
    case 46:
      return JSON.stringify({
        ...base,
        title: clip(content.title ?? row.text),
        extra: JSON.stringify({
          fileSize: String(extra.fileSize ?? ""),
          checksum: String(extra.checksum ?? ""),
          fileExt: String(extra.fileExt ?? ""),
          tWidth: Number(extra.tWidth) || 0,
          tHeight: Number(extra.tHeight) || 0,
          duration: Number(extra.duration) || 0,
          fType: Number(extra.fType) || 0,
          fdata: String(extra.fdata ?? ""),
        }),
        msg_type: type,
      });
    case 49:
      return JSON.stringify({ ...base, thumb, msg_type: type });
    default: {
      // Tin chữ: chuỗi thường, hoặc { title } với tin dài / có định dạng
      const title = typeof raw.content === "string" ? raw.content : (content.msg ?? content.title ?? row.text);
      return JSON.stringify({ ...base, title: clip(title), msg_type: 1 });
    }
  }
}

/** `messageId` = số tin trong kho (#N ở read_thread). Lỗi khi tin không thuộc hội thoại này hoặc không ghim được */
export function buildPinMessage(db: DatabaseSync, threadId: string, messageId: number): { payload: PinMessagePayload } | { error: string } {
  const row = db
    .prepare("SELECT thread_id, msg_id, cli_msg_id, sender_id, sender_name, msg_type, text, recalled_at, raw_json FROM messages WHERE id = ?")
    .get(messageId) as Row | undefined;
  if (!row || row.thread_id !== threadId) return { error: `Không thấy tin #${messageId} trong hội thoại thread_id=${threadId} (lấy số tin ở read_thread).` };
  if (row.recalled_at) return { error: `Tin #${messageId} đã bị thu hồi - không ghim được.` };
  if (row.msg_type === POLL_MSG_TYPE) {
    const pollId = pollEventFromRawJson(row.raw_json)?.pollId;
    return { error: `Tin #${messageId} là dòng bình chọn${pollId ? ` (poll_id=${pollId})` : ""}: kho chưa ghim được bình chọn có sẵn - ghim trên Zalo.` };
  }
  if (row.msg_type === "group_event" || row.msg_type.startsWith("group.")) return { error: `Tin #${messageId} là thông báo nhóm - không ghim được.` };
  return { payload: { params: pinMessageParams(row), globalMsgId: row.msg_id } };
}
