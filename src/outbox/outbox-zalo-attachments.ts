import fs from "node:fs/promises";
import path from "node:path";
import type { AttachmentSource, MessageContent, SendMessageResponse } from "zca-js";
import { imageSize } from "../media/image-dimensions.js";
import type { OutboxFile } from "../storage/outbox-item-mapping.js";
import { PartlySentError, ZaloNoMsgIdError } from "./outbox-send-failure-kinds.js";

/**
 * File của một mục hàng đợi -> dạng zca-js gửi được. Luôn đưa DỮ LIỆU + tên file thay vì đường dẫn: zca-js lấy tên file
 * từ đường dẫn bằng cách tách theo "/" nên đường dẫn Windows ra tên sai, và ảnh theo đường dẫn còn đòi bộ đọc cỡ ảnh riêng.
 * Tên hiển thị là tên gốc (file trong kho cất theo mã băm). Đọc lúc gửi: file bị xóa / đổi từ lúc xếp hàng thì báo lỗi rõ.
 * Mục loại `file` có đuôi ảnh / video / gif mang cờ `asFile` (bản vá zca-js): chọn bằng nút Đính kèm File thì Zalo hiện thẻ
 * file như gửi tay, không bị zca-js đoán theo đuôi thành ảnh / video. File đuôi khác vốn đã đi đường file, không cần cờ.
 */
const GUESSED_BY_ZCA = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".mp4"]);

export async function toAttachmentSources(files: OutboxFile[]): Promise<AttachmentSource[]> {
  const out: AttachmentSource[] = [];
  for (const f of files) {
    let data: Buffer;
    try {
      data = await fs.readFile(f.path);
    } catch {
      throw new Error(`Không đọc được file "${f.name}" (${f.path}) - đã bị xóa hoặc di chuyển?`);
    }
    const size = f.kind === "image" ? imageSize(data) : null;
    // `asFile` không có trong kiểu của zca-js (chỉ bản vá đọc), nên ép kiểu metadata
    const asFile = f.kind === "file" && GUESSED_BY_ZCA.has(path.extname(f.name).toLowerCase());
    const metadata = { totalSize: data.length, ...(size ?? {}), ...(asFile ? { asFile: true } : {}) };
    out.push({ data, filename: f.name as `${string}.${string}`, metadata } as AttachmentSource);
  }
  return out;
}

/**
 * Thứ tự gửi một mục có file, như gửi tay trên Zalo: (1) mọi ẢNH trong một lần - zca-js gắn chung mã chùm nên Zalo hiện thành
 * một chùm ảnh, (2) các file còn lại theo đúng thứ tự người gửi đưa: mỗi VIDEO một lần riêng (video xem trước gửi từng cái,
 * nên nhiều video tới đúng thứ tự), các file thường đứng liền nhau thì chung một lần. Tin chữ (nếu có) gửi riêng SAU CÙNG -
 * luật người dùng chốt 2026-11-10: chữ luôn đi sau ảnh / file. Tách ảnh khỏi file vì gửi chung thì zca-js đếm cả file vào số
 * món của chùm ảnh (chùm "4 món" mà chỉ có 3 ảnh). Bỏ nhóm rỗng.
 */
export function splitFilesForSending(files: OutboxFile[]): OutboxFile[][] {
  const groups: OutboxFile[][] = [files.filter((f) => f.kind === "image")];
  for (const f of files) {
    if (f.kind === "image") continue;
    const last = groups[groups.length - 1]!;
    if (f.kind === "video" || groups.length === 1 || last[0]?.kind === "video") groups.push([f]);
    else last.push(f);
  }
  return groups.filter((g) => g.length > 0);
}

/** Gửi một video thành video xem trước; trả `null` khi không dựng được (chưa gửi gì) để gửi video đó thành thẻ file */
export type SendVideoPreviewFn = (file: OutboxFile) => Promise<{ msgId: string | null } | null>;

/**
 * Gửi một mục có file theo thứ tự trên (`send` = một lần gọi zca-js sendMessage cho hội thoại của mục): từng nhóm file với chữ
 * rỗng, rồi tin chữ (đã kèm nhắc tên / trả lời qua `textContent`) nếu có. Video (mp4 không gửi dạng file) đi qua
 * `sendVideoPreview` để thành khung video bấm xem ngay; không dựng được (hoặc không có hàm này) thì gửi thành thẻ file.
 * Trả mã tin chữ, không có chữ thì mã file đầu tiên.
 *
 * Hỏng sau khi một phần đã gửi được thì ném `PartlySentError` (không được gửi lại cả mục). Phần chữ mà Zalo không trả mã tin
 * thì ném `ZaloNoMsgIdError`: Zalo có thể đã bỏ phần chữ (gặp khi gửi dồn dập), không lấy mã ảnh thế vào để báo "Đã gửi".
 */
export async function sendFilesThenText(
  item: { files: OutboxFile[]; text: string },
  send: (content: MessageContent) => Promise<SendMessageResponse>,
  textContent: (text: string) => string | MessageContent,
  sendVideoPreview?: SendVideoPreviewFn,
): Promise<{ msgId: string | null; raw?: unknown }> {
  let sentParts = 0;
  const part = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      const result = await run();
      sentParts++;
      return result;
    } catch (err) {
      throw sentParts > 0 ? new PartlySentError(err) : err;
    }
  };
  let firstFileMsgId: string | null = null;
  let lastRaw: unknown;
  for (const group of splitFilesForSending(item.files)) {
    // Gửi trước, ghi mã sau: viết gộp "??=" thì nhóm sau không được gửi (vế phải bị bỏ qua khi đã có mã)
    const msgId = await part(async () => {
      const video = group[0]!.kind === "video" && sendVideoPreview ? await sendVideoPreview(group[0]!) : null;
      if (video) return video.msgId;
      const res = await send({ msg: "", attachments: await toAttachmentSources(group) });
      lastRaw = res;
      return sentMsgIdOf(res);
    });
    firstFileMsgId ??= msgId;
  }
  if (!item.text.trim()) return firstFileMsgId ? { msgId: firstFileMsgId } : { msgId: null, raw: lastRaw };
  const content = textContent(item.text);
  const res = await part(() => send(typeof content === "string" ? { msg: content } : content));
  const textMsgId = sentMsgIdOf(res);
  if (!textMsgId) throw new ZaloNoMsgIdError(sentParts > 1 ? "phần chữ (ảnh / file đã tới, chữ có thể không tới)" : "phần chữ", res);
  return { msgId: textMsgId };
}

/** Mã tin để đánh dấu đã gửi (và thu hồi được sau): tin chữ nếu có, không thì file đầu tiên */
export function sentMsgIdOf(res: SendMessageResponse): string | null {
  const id = res.message?.msgId ?? res.attachment?.[0]?.msgId;
  return id === undefined || id === null ? null : String(id);
}
