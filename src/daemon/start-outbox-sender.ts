import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import { ThreadType, type API } from "zca-js";
import type { AppEnv } from "../config/env-schema.js";
import { OutboxSender } from "../outbox/outbox-sender-loop.js";
import { sendFilesThenText } from "../outbox/outbox-zalo-attachments.js";
import { forwardedMsgId, toZaloMessage } from "../outbox/outbox-zalo-message-content.js";
import { sendVideoWithPreview } from "../outbox/outbox-zalo-video-preview.js";
import { makeWindowsVideoPoster } from "../shared/windows-video-poster-image.js";
import type { RenewLinkReplyWaiter } from "../zalo/renew-link-control-listener.js";
import { installForwardPhotoApi } from "../zalo/zca-forward-photo-by-renew-link-api.js";
import { installForwardToManyApi } from "../zalo/zca-forward-to-many-api.js";

const toZaloType = (t: "user" | "group") => (t === "group" ? ThreadType.Group : ThreadType.User);

/**
 * Vòng gửi của daemon nối với zca-js: tin chữ (nhắc tên, trả lời), tin kèm file (mp4 thành video xem trước), tin chuyển tiếp
 * (một nơi, hay nhiều nơi một lượt), "đang soạn". Trả hàm dừng.
 */
export function startOutboxSender(d: {
  api: API;
  db: DatabaseSync;
  env: AppEnv;
  log: Logger;
  /** Nơi nhận link ảnh mới Zalo hẹn trả qua WebSocket (daemon nghe một chỗ, dùng chung với việc xin lại link media) */
  renewLinkReplies: RenewLinkReplyWaiter;
  isListenerConnected: () => boolean;
  isReadOnly: () => boolean;
}): () => void {
  const { api } = d;
  const log = d.log.child({ part: "sender" });
  const sender = new OutboxSender({
    db: d.db,
    env: d.env,
    log,
    isListenerConnected: d.isListenerConnected,
    isReadOnly: d.isReadOnly,
    sendText: async (threadId, type, text, mentions, replyTo, styles) => {
      // Có nhắc tên (@) thì gửi kèm danh sách nhắc - Zalo mới tô xanh và báo cho người được nhắc; trả lời tin thì kèm tin gốc;
      // có định dạng thì kèm định dạng
      const res = await api.sendMessage(toZaloMessage(text, mentions, replyTo, styles), threadId, toZaloType(type));
      const msgId = res.message?.msgId;
      return { msgId: msgId !== undefined && msgId !== null ? String(msgId) : null, raw: res };
    },
    // Gửi file theo thứ tự như gửi tay: chùm ảnh, rồi file khác, rồi tin chữ SAU CÙNG (nhắc tên + trả lời đi cùng phần chữ).
    // Mp4 thành video xem trước; không dựng được ảnh bìa / khung hình thì thành thẻ file (ghi log lý do)
    sendFiles: async (item) => {
      const type = toZaloType(item.threadType);
      return sendFilesThenText(
        item,
        (content) => api.sendMessage(content, item.threadId, type),
        (text) => toZaloMessage(text, item.mentions, item.replyTo, item.styles),
        (file) =>
          sendVideoWithPreview(file, {
            upload: (sources) => api.uploadAttachment(sources, item.threadId, type),
            sendVideo: (options) => api.sendVideo(options, item.threadId, type),
            makePoster: makeWindowsVideoPoster,
            onFallback: (fileName, reason) => log.warn({ outboxId: item.id, fileName, reason }, "Video gửi thành thẻ file thay vì video xem trước"),
          }),
      );
    },
    // Chuyển tiếp tới nhiều nơi: một lần gọi cho mọi nơi như hộp Chia sẻ của Zalo
    forwardMany: installForwardToManyApi(api),
    // Chuyển tiếp một ảnh lẻ: Zalo cấp link mới cho từng nơi nhận, không tải ảnh lên lại
    forwardPhoto: installForwardPhotoApi(api, d.renewLinkReplies),
    forwardText: async (threadId, type, text) => {
      const res = await api.forwardMessage({ message: text }, [threadId], toZaloType(type));
      return { ...forwardedMsgId(res), raw: res };
    },
    sendTyping: async (threadId, type) => {
      await api.sendTypingEvent(threadId, toZaloType(type));
    },
  });
  sender.start();
  return () => sender.stop();
}
