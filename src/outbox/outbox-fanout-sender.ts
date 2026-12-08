import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import { ZaloApiError } from "zca-js";
import { myDocumentsThreadId } from "../storage/my-documents-deletion-store.js";
import { markSent, revertSendingToApproved, type OutboxItem } from "../storage/outbox-store.js";
import { getKillSwitch } from "../storage/send-control-store.js";
import type { ForwardPhotoFn, ForwardPhotoSource } from "../zalo/zca-forward-photo-by-renew-link-api.js";
import type { ForwardManyFn } from "../zalo/zca-forward-to-many-api.js";
import { recordSendFailure } from "./non-friend-send-failure-guard.js";
import { isNotSentNetworkError, NO_MSG_ID_HINT } from "./outbox-send-failure-kinds.js";
import type { ZaloForwardContent } from "./outbox-zalo-forward-content.js";

/** Zalo Web cho chọn tối đa 100 nơi mỗi lần Chia sẻ */
export const MAX_TARGETS_PER_CALL = 100;
/** Nơi phải gửi kiểu thường (chữ có định dạng, chùm ảnh, Zalo từ chối chuyển tiếp...): cách nhau chừng này */
const ONE_BY_ONE_GAP_MS = 1_000;

export type FanoutDeps = {
  db: DatabaseSync;
  log: Logger;
  /** API chuyển tiếp nhiều nơi của Zalo; không có thì mọi nơi gửi kiểu thường */
  forwardMany?: ForwardManyFn;
  /** API chuyển tiếp ảnh không tải lên lại (Zalo cấp link mới cho từng nơi); không có thì ảnh tải từ kho lên */
  forwardPhoto?: ForwardPhotoFn;
  /** Gửi kiểu thường MỘT mục đã giành (tự đánh dấu đã gửi / hỏng); trả số ms nên chờ (> 0 = mạng chưa sẵn sàng, đã trả mục về) */
  sendOne: (item: OutboxItem) => Promise<number>;
  /** Mạng chưa sẵn sàng: tạm dừng cả vòng gửi, trả số ms chờ */
  holdForNetwork: () => number;
  sleep: (ms: number) => Promise<void>;
};

/**
 * Gửi MỘT phần của lệnh chuyển tiếp tới mọi nơi nhận cùng lúc, như hộp Chia sẻ của Zalo: các mục đã giành (`sending`) cùng
 * `batch_id` + `part_no`, cùng nội dung, mỗi mục một nơi. Phần sau chỉ bắt đầu khi phần này xong ở mọi nơi, nên nơi nào cũng
 * nhận đúng thứ tự gốc (Zalo bắn mọi tin song song nên hay lệch thứ tự).
 *
 * Chữ trơn (`many`): một lần gọi API chuyển tiếp cho mọi người + một lần cho mọi nhóm (mỗi lần tối đa 100 nơi). Một ảnh lẻ
 * (`photo`): Zalo cấp link ảnh mới rồi chuyển tiếp, lần lượt từng nơi, không tải ảnh lên lại. Nơi Zalo từ chối (hoặc cả lần gọi
 * bị Zalo trả lỗi) thì gửi lại nơi đó kiểu thường MỘT lần. Lỗi mạng mà yêu cầu chưa rời máy thì trả các
 * mục chưa xong về hàng đợi. Lỗi không rõ Zalo đã nhận chưa thì đánh hỏng (và khóa như mọi lỗi gửi), không gửi lại.
 */
export async function sendFanoutPart(items: OutboxItem[], content: ZaloForwardContent | null, d: FanoutDeps): Promise<number> {
  const oneByOne: OutboxItem[] = [];
  if (content?.kind === "photo" && d.forwardPhoto) {
    const outcome = await forwardPhotoToEach(items, content.photo, d);
    if (outcome.retryAfterMs > 0) {
      revertAll(items, d.db);
      return outcome.retryAfterMs;
    }
    oneByOne.push(...outcome.fallback);
  } else if (content?.kind === "many" && d.forwardMany) {
    for (const chunk of chunksByThreadType(items)) {
      // Lượt trước làm bật khóa (Zalo không trả mã tin...): không gọi tiếp, mục chưa gửi chờ người dùng mở khóa
      if (getKillSwitch(d.db).killed) {
        revertAll(items, d.db);
        return 0;
      }
      const outcome = await forwardChunk(chunk, content, d);
      if (outcome.retryAfterMs > 0) {
        // Chỉ mục còn `sending` (chưa gửi) mới trở về hàng đợi; mục đã gửi / đã hỏng ở lượt trước giữ nguyên
        revertAll(items, d.db);
        return outcome.retryAfterMs;
      }
      oneByOne.push(...outcome.fallback);
    }
  } else {
    oneByOne.push(...items);
  }
  return sendOneByOne(oneByOne, d);
}

type ChunkOutcome = { fallback: OutboxItem[]; retryAfterMs: number };

async function forwardChunk(chunk: OutboxItem[], content: Extract<ZaloForwardContent, { kind: "many" }>, d: FanoutDeps): Promise<ChunkOutcome> {
  let results;
  try {
    results = await d.forwardMany!({ threadType: chunk[0]!.threadType, threadIds: chunk.map((i) => i.threadId), msgType: content.msgType, msgInfo: content.msgInfo });
  } catch (err) {
    if (isNotSentNetworkError(err)) {
      d.log.warn({ ids: chunk.map((i) => i.id), err }, "Mạng chưa sẵn sàng, lượt chuyển tiếp chưa rời máy - trả về hàng đợi");
      return { fallback: [], retryAfterMs: d.holdForNetwork() };
    }
    // Zalo trả lời có mã lỗi: yêu cầu tới nơi nhưng chưa tin nào được gửi - thử từng nơi kiểu thường
    if (err instanceof ZaloApiError && err.code !== null) {
      d.log.warn({ ids: chunk.map((i) => i.id), code: err.code, msg: err.message }, "Zalo không nhận lượt chuyển tiếp - gửi từng nơi kiểu thường");
      return { fallback: chunk, retryAfterMs: 0 };
    }
    const message = err instanceof Error ? err.message : String(err);
    for (const item of chunk) failItem(item, `Chuyển tiếp hỏng, không rõ đã tới chưa: ${message}`, d);
    return { fallback: [], retryAfterMs: 0 };
  }
  const fallback: OutboxItem[] = [];
  const sent: number[] = [];
  for (const item of chunk) {
    const r = results.get(item.threadId);
    if (r?.ok) {
      markSent(d.db, item.id, r.msgId);
      sent.push(item.id);
    } else if (r) {
      d.log.warn({ id: item.id, code: r.code }, "Zalo từ chối chuyển tiếp tới nơi này - gửi kiểu thường");
      fallback.push(item);
    } else {
      failItem(item, `Zalo không trả mã tin cho lượt chuyển tiếp tới nơi này - ${NO_MSG_ID_HINT}.`, d);
    }
  }
  if (sent.length > 0) d.log.info({ ids: sent, partNo: chunk[0]!.partNo }, "Đã chuyển tiếp một lượt tới nhiều nơi");
  return { fallback, retryAfterMs: 0 };
}

/**
 * Chuyển tiếp một ảnh tới từng nơi, không tải lên lại. Zalo không cấp được link mới cho một nơi (thường do link ảnh gốc đã
 * hết hạn, nơi nào cũng vậy) thì nơi đó và mọi nơi còn lại tải ảnh từ kho lên như trước. Zalo trả mã lỗi: chưa gửi gì, nơi đó
 * gửi kiểu thường. Lỗi không rõ Zalo đã nhận chưa: đánh hỏng, không gửi lại.
 */
async function forwardPhotoToEach(items: OutboxItem[], photo: ForwardPhotoSource, d: FanoutDeps): Promise<ChunkOutcome> {
  const myDocuments = myDocumentsThreadId(d.db);
  const fallback: OutboxItem[] = [];
  const sent: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    // Khóa vừa bật: nơi chưa gửi trở về hàng đợi (nơi đang chờ gửi kiểu thường cũng vậy, sendOneByOne tự trả)
    if (getKillSwitch(d.db).killed) {
      revertAll(items.slice(i), d.db);
      break;
    }
    try {
      const r = await d.forwardPhoto!({ threadType: item.threadType, threadId: item.threadId, isMyDocuments: item.threadId === myDocuments, photo });
      if (!r.sent) {
        d.log.warn({ id: item.id, reason: r.reason }, "Zalo không cấp link ảnh mới - tải ảnh từ kho lên cho các nơi còn lại");
        fallback.push(...items.slice(i));
        break;
      }
      if (r.msgId) {
        markSent(d.db, item.id, r.msgId);
        sent.push(item.id);
      } else {
        failItem(item, `Zalo không trả mã tin cho lệnh chuyển tiếp ảnh tới nơi này - ${NO_MSG_ID_HINT}.`, d);
      }
    } catch (err) {
      if (isNotSentNetworkError(err)) {
        d.log.warn({ id: item.id, err }, "Mạng chưa sẵn sàng, lệnh chuyển tiếp ảnh chưa rời máy - trả về hàng đợi");
        return { fallback: [], retryAfterMs: d.holdForNetwork() };
      }
      if (err instanceof ZaloApiError && err.code !== null) {
        d.log.warn({ id: item.id, code: err.code, msg: err.message }, "Zalo không nhận lệnh chuyển tiếp ảnh tới nơi này - tải ảnh từ kho lên");
        fallback.push(item);
        continue;
      }
      failItem(item, `Chuyển tiếp ảnh hỏng, không rõ đã tới chưa: ${err instanceof Error ? err.message : String(err)}`, d);
    }
  }
  if (sent.length > 0) d.log.info({ ids: sent, partNo: items[0]!.partNo }, "Đã chuyển tiếp ảnh không tải lên lại");
  return { fallback, retryAfterMs: 0 };
}

/** Gửi kiểu thường từng nơi; khóa vừa bật hay mạng vừa rớt thì các nơi chưa gửi trở về hàng đợi */
async function sendOneByOne(items: OutboxItem[], d: FanoutDeps): Promise<number> {
  for (let i = 0; i < items.length; i++) {
    if (getKillSwitch(d.db).killed) {
      revertAll(items.slice(i), d.db);
      return 0;
    }
    if (i > 0) await d.sleep(ONE_BY_ONE_GAP_MS);
    const wait = await d.sendOne(items[i]!);
    if (wait > 0) {
      revertAll(items.slice(i + 1), d.db);
      return wait;
    }
  }
  return 0;
}

function failItem(item: OutboxItem, message: string, d: FanoutDeps): void {
  const killed = recordSendFailure(d.db, item, message).killed;
  d.log[killed ? "error" : "warn"]({ id: item.id }, killed ? "Chuyển tiếp hỏng - đã BẬT kill switch" : "Chuyển tiếp tới người chưa kết bạn hỏng");
}

function revertAll(items: OutboxItem[], db: DatabaseSync): void {
  for (const item of items) revertSendingToApproved(db, item.id);
}

/** Người và nhóm đi hai đường API khác nhau; mỗi lần gọi tối đa MAX_TARGETS_PER_CALL nơi */
function chunksByThreadType(items: OutboxItem[]): OutboxItem[][] {
  const out: OutboxItem[][] = [];
  for (const type of ["user", "group"] as const) {
    const same = items.filter((i) => i.threadType === type);
    for (let i = 0; i < same.length; i += MAX_TARGETS_PER_CALL) out.push(same.slice(i, i + MAX_TARGETS_PER_CALL));
  }
  return out;
}
