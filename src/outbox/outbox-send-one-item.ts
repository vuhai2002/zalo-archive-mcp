import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import { markSent, revertSendingToApproved, type OutboxItem } from "../storage/outbox-store.js";
import { recordSendFailure } from "./non-friend-send-failure-guard.js";
import { isNotSentNetworkError, shortRaw, ZaloNoMsgIdError } from "./outbox-send-failure-kinds.js";
import type { ForwardTextFn, SendFilesFn, SendResult, SendTextFn } from "./outbox-sender-loop.js";

export type SendOneDeps = {
  db: DatabaseSync;
  log: Logger;
  sendText: SendTextFn;
  forwardText: ForwardTextFn;
  sendFiles?: SendFilesFn;
  /** Mạng chưa sẵn sàng: tạm dừng cả vòng gửi, trả số ms chờ */
  holdForNetwork: () => number;
};

/**
 * Gửi MỘT mục đã giành (`sending`) và ghi kết quả; trả số ms vòng gửi nên chờ trước lượt sau.
 * - Mục có file: ảnh / file trước, chữ sau. Chuyển tiếp chữ trơn: API chuyển tiếp của Zalo (trừ khi `allowForwardApi` = false,
 *   vd lượt chuyển tiếp nhiều nơi vừa bị Zalo từ chối nơi này: gửi lại thành tin chữ thường). Còn lại: tin chữ thường.
 * - Lỗi mạng mà yêu cầu chưa rời máy: trả mục về hàng đợi, tạm dừng, gửi lại sau.
 * - Lỗi khác: đánh hỏng; bật khóa khẩn cấp, trừ tin tới người chưa kết bạn (non-friend-send-failure-guard.ts).
 */
export async function sendOneClaimedItem(item: OutboxItem, d: SendOneDeps, allowForwardApi = true): Promise<number> {
  const { db, log } = d;
  try {
    // Chữ có định dạng: gửi như tin thường kèm định dạng gốc, vì API chuyển tiếp chỉ mang chữ trơn
    const plainForward = allowForwardApi && item.forwardOf !== null && item.styles.length === 0;
    const result: SendResult =
      item.files.length > 0
        ? await filesSender(d)(item)
        : plainForward
          ? await d.forwardText(item.threadId, item.threadType, item.text)
          : await d.sendText(item.threadId, item.threadType, item.text, item.mentions, item.replyTo, item.styles);
    if (!result.msgId) throw new ZaloNoMsgIdError("tin này", result.raw);
    markSent(db, item.id, result.msgId);
    log.info({ id: item.id, threadId: item.threadId, msgId: result.msgId }, "Đã gửi tin trong hàng đợi");
    return 0;
  } catch (err) {
    // Yêu cầu chưa rời máy (mạng chưa lên): Zalo chưa nhận gì - trả tin về ĐẦU hàng (không dời riêng tin, để các tin sau
    // không đi trước nó), tạm dừng cả hàng đợi rồi gửi lại
    if (isNotSentNetworkError(err)) {
      revertSendingToApproved(db, item.id);
      log.warn({ id: item.id, err }, "Mạng chưa sẵn sàng, tin chưa rời máy - trả về hàng đợi, gửi lại sau ít giây");
      return d.holdForNetwork();
    }
    const message = err instanceof Error ? err.message : String(err);
    const raw = err instanceof ZaloNoMsgIdError ? shortRaw(err.raw) : undefined;
    if (recordSendFailure(db, item, message).killed) {
      log.error({ id: item.id, err, raw }, "Gửi hỏng - đã BẬT kill switch, cần người dùng kiểm tra rồi mở lại");
    } else {
      log.warn({ id: item.id, err, raw }, "Gửi tới người chưa kết bạn hỏng - chỉ đánh hỏng tin này");
    }
    return 0;
  }
}

function filesSender(d: SendOneDeps): SendFilesFn {
  if (!d.sendFiles) throw new Error("Daemon chưa hỗ trợ gửi file");
  return d.sendFiles;
}
