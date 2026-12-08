import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import type { ThreadKind } from "../archive/archived-message-types.js";
import type { AppEnv } from "../config/env-schema.js";
import {
  claimForSending,
  deferApprovedItem,
  markSendFailed,
  markSent,
  peekNextDue,
  revertSendingToApproved,
  type OutboxItem,
  type OutboxMention,
  type OutboxReplyQuote,
  type OutboxTextStyle,
} from "../storage/outbox-store.js";
import { getSendSettings } from "../storage/send-settings-store.js";
import { blockReasonBeforeSend, gatherSendPolicyInput } from "./gather-send-policy-input.js";
import { recordSendFailure } from "./non-friend-send-failure-guard.js";
import { isNotSentNetworkError, shortRaw, ZaloNoMsgIdError } from "./outbox-send-failure-kinds.js";
import { typeLikeAHuman, type TypingFn } from "./outbox-typing-like-a-human.js";
import { evaluateSendPolicy, randomGapMs } from "./send-policy.js";

export type { TypingFn };

/** Kết quả một lần gửi: mã tin Zalo trả về; `raw` = phản hồi gốc, để ghi log khi thiếu mã tin */
export type SendResult = { msgId: string | null; raw?: unknown };

/**
 * Gửi một tin chữ; `mentions` = nhắc tên (@) trong tin vào nhóm (rỗng = tin chữ thường); `replyTo` = tin gốc được trả lời;
 * `styles` = định dạng chữ (rỗng = chữ thường)
 */
export type SendTextFn = (
  threadId: string,
  threadType: ThreadKind,
  text: string,
  mentions: OutboxMention[],
  replyTo: OutboxReplyQuote | null,
  styles: OutboxTextStyle[],
) => Promise<SendResult>;
/** Gửi file (kèm chữ, nhắc tên, trả lời nếu có) - mục hàng đợi có `files` */
export type SendFilesFn = (item: OutboxItem) => Promise<SendResult>;
/** Chuyển tiếp chữ của một tin bằng API chuyển tiếp của Zalo (tin chữ / link) */
export type ForwardTextFn = (threadId: string, threadType: ThreadKind, text: string) => Promise<SendResult>;

export type OutboxSenderDeps = {
  db: DatabaseSync;
  env: AppEnv;
  log: Logger;
  sendText: SendTextFn;
  forwardText: ForwardTextFn;
  /** Không có thì mục kèm file đánh hỏng (bản giả trong test cũ không cần) */
  sendFiles?: SendFilesFn;
  sendTyping?: TypingFn;
  /** Không gửi khi listener đang rớt: không thấy được tin dội về, và trạng thái phiên chưa rõ */
  isListenerConnected: () => boolean;
  /** Nick ở chế độ Chỉ đọc: không gọi Zalo gì cả (không gửi, không "đang soạn"), tin để nguyên trong hàng */
  isReadOnly: () => boolean;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

/** Hàng đợi trống thì nửa giây kiểm một lần: tin gõ trên dashboard phải đi gần như ngay (hỏi DB nhỏ, rẻ) */
const IDLE_CHECK_MS = 500;
const LISTENER_DOWN_CHECK_MS = 10_000;
const READ_ONLY_CHECK_MS = 10_000;
/** Chờ dài nhất giữa hai lần kiểm, để tin mới / mở khóa có hiệu lực sớm */
const MAX_WAIT_MS = 30_000;
const BATCH_MIN_LATENESS_HOURS = 48;
/** Mạng chưa sẵn sàng (yêu cầu chưa rời máy): tạm dừng cả hàng đợi chừng này rồi gửi lại đúng tin đó */
const NETWORK_RETRY_MS = 15_000;
/**
 * Máy vừa ngủ dậy: mạng / DNS chưa lên, kết nối Zalo cũ đã chết mà listener chưa biết (thường vài chục giây sau mới thấy rồi
 * nối lại). Chờ chừng này cho ổn định rồi mới gửi tin đến hạn trong lúc ngủ.
 */
const WAKE_SETTLE_MS = 30_000;
/** Bộ hẹn giờ của vòng gửi chạy trễ quá chừng này so với lịch = máy vừa ngủ (hoặc tiến trình bị treo) */
const WAKE_LAG_MS = 60_000;

/**
 * Vòng gửi của daemon - nơi DUY NHẤT gọi Zalo để gửi. Nick Chỉ đọc thì không đụng gì. Mỗi lượt lấy MỘT tin đã
 * duyệt tới hạn, kiểm cổng, gửi. Cài đặt đọc lại mỗi lượt (sửa trên dashboard là ăn ngay).
 * Lỗi gửi đầu tiên bật kill switch - nick chính không được thử lại mù quáng. Ngoại lệ:
 * - lỗi mạng mà yêu cầu chưa rời máy (`outbox-send-failure-kinds.ts`): Zalo chưa nhận gì, trả tin về hàng đợi, chờ rồi gửi lại;
 * - tin tới người chưa kết bạn hỏng chỉ hỏng riêng tin đó, trừ khi nhiều người liền nhau cùng hỏng
 *   (`non-friend-send-failure-guard.ts`).
 * Không bao giờ gửi lại một tin Zalo có thể đã nhận (kể cả khi hỏng): gửi hai lần trên nick chính tệ hơn thiếu một tin.
 */
export class OutboxSender {
  /** Nhịp đã bốc cho tin LÔ kế tiếp */
  private batchGapMs: number;
  /** Tạm dừng gửi tới mốc này (ms): vừa ngủ dậy, hoặc mạng chưa sẵn sàng */
  private holdUntilMs = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(private readonly d: OutboxSenderDeps) {
    this.batchGapMs = this.newBatchGap();
  }

  private now(): Date {
    return (this.d.now ?? (() => new Date()))();
  }

  private newBatchGap(): number {
    const s = getSendSettings(this.d.db, this.d.env);
    return randomGapMs(s.batchMinGapSeconds, s.batchMaxGapSeconds, this.d.random);
  }

  /** Máy vừa ngủ dậy: chưa gửi gì trong WAKE_SETTLE_MS tới */
  holdAfterWake(): void {
    this.holdUntilMs = Math.max(this.holdUntilMs, this.now().getTime() + WAKE_SETTLE_MS);
  }

  /** Một lượt. Trả số ms nên chờ trước lượt sau. */
  async tick(): Promise<number> {
    const { db, env, log } = this.d;
    const now = this.now();
    const item = peekNextDue(db, now.toISOString());
    if (!item) return IDLE_CHECK_MS;
    const holdMs = this.holdUntilMs - now.getTime();
    if (holdMs > 0) return Math.min(holdMs, MAX_WAIT_MS);
    if (this.d.isReadOnly()) return READ_ONLY_CHECK_MS;
    if (!this.d.isListenerConnected()) return LISTENER_DOWN_CHECK_MS;
    const settings = getSendSettings(db, env);

    // Tin đã duyệt mà nằm chờ quá lâu (khóa nhiều ngày, mới bật cổng gửi...) thì
    // không còn đúng ngữ cảnh lúc soạn - bỏ, người dùng soạn lại nếu vẫn cần.
    // Tin lô hợp lệ vẫn có thể phải chờ qua đêm (khung giờ, trần ngày) nên hạn tối thiểu 48 giờ;
    // lô bị treo lâu hơn (vd trần = 0 nhiều ngày) thì cũng bỏ, không gửi lô cũ khi mở lại.
    const maxLateHours = item.mode === "batch" ? Math.max(settings.maxLatenessHours, BATCH_MIN_LATENESS_HOURS) : settings.maxLatenessHours;
    const dueAt = new Date(item.notBefore ?? item.approvedAt ?? item.createdAt).getTime();
    if (now.getTime() - dueAt > maxLateHours * 3_600_000) {
      markSendFailed(db, item.id, `Quá hạn: chờ hơn ${maxLateHours} giờ so với giờ dự kiến, không gửi nữa.`);
      log.warn({ id: item.id }, "Bỏ tin quá hạn");
      return 0;
    }

    const decision = evaluateSendPolicy(gatherSendPolicyInput(db, env, settings, item, now, this.batchGapMs));
    if (decision.action === "reject") {
      markSendFailed(db, item.id, decision.reason);
      log.warn({ id: item.id, reason: decision.reason }, "Tin bị cổng gửi từ chối");
      return 0;
    }
    if (decision.action === "wait") {
      if (decision.scope === "item") {
        deferApprovedItem(db, item.id, decision.retryAt);
        return 0;
      }
      log.debug({ id: item.id, reason: decision.reason, retryAt: decision.retryAt }, "Chưa gửi");
      return Math.min(MAX_WAIT_MS, Math.max(1_000, new Date(decision.retryAt).getTime() - now.getTime()));
    }

    if (!claimForSending(db, item.id, now.toISOString())) return 0;
    await typeLikeAHuman(item, this.d.sendTyping, this.d.sleep ?? ((t: number) => new Promise<void>((r) => setTimeout(r, t))));

    const blocked = this.d.isReadOnly()
      ? "nick vừa chuyển sang Chỉ đọc"
      : blockReasonBeforeSend(db, env, settings, item, this.now(), this.d.isListenerConnected());
    if (blocked) {
      revertSendingToApproved(db, item.id);
      log.warn({ id: item.id, reason: blocked }, "Dừng ngay trước khi gửi - trả tin về hàng đợi");
      return 1_000;
    }
    if (item.mode === "batch") this.batchGapMs = this.newBatchGap();
    return this.sendClaimed(item);
  }

  /** Gửi mục đã giành; trả số ms nên chờ trước lượt sau */
  private async sendClaimed(item: OutboxItem): Promise<number> {
    const { db, log } = this.d;
    try {
      // Chuyển tiếp chữ trơn: API chuyển tiếp của Zalo. Chữ có định dạng: gửi như tin thường kèm định dạng gốc, vì API chuyển
      // tiếp chỉ mang chữ trơn
      const plainForward = item.forwardOf !== null && item.styles.length === 0;
      const result =
        item.files.length > 0
          ? await this.sendFiles(item)
          : plainForward
            ? await this.d.forwardText(item.threadId, item.threadType, item.text)
            : await this.d.sendText(item.threadId, item.threadType, item.text, item.mentions, item.replyTo, item.styles);
      if (!result.msgId) throw new ZaloNoMsgIdError("tin này", result.raw);
      markSent(db, item.id, result.msgId);
      log.info({ id: item.id, threadId: item.threadId, msgId: result.msgId }, "Đã gửi tin trong hàng đợi");
      return 0;
    } catch (err) {
      // Yêu cầu chưa rời máy (mạng chưa lên): Zalo chưa nhận gì - trả tin về ĐẦU hàng (không dời riêng tin, để các tin sau
      // không đi trước nó), tạm dừng cả hàng đợi rồi gửi lại
      if (isNotSentNetworkError(err)) {
        revertSendingToApproved(db, item.id);
        this.holdUntilMs = this.now().getTime() + NETWORK_RETRY_MS;
        log.warn({ id: item.id, err }, "Mạng chưa sẵn sàng, tin chưa rời máy - trả về hàng đợi, gửi lại sau ít giây");
        return NETWORK_RETRY_MS;
      }
      const message = err instanceof Error ? err.message : String(err);
      const raw = err instanceof ZaloNoMsgIdError ? shortRaw(err.raw) : undefined;
      // Người chưa kết bạn không nhận tin chỉ hỏng riêng tin đó; còn lại (và nhiều người lạ hỏng liền) bật kill switch
      if (recordSendFailure(db, item, message).killed) {
        log.error({ id: item.id, err, raw }, "Gửi hỏng - đã BẬT kill switch, cần người dùng kiểm tra rồi mở lại");
      } else {
        log.warn({ id: item.id, err, raw }, "Gửi tới người chưa kết bạn hỏng - chỉ đánh hỏng tin này");
      }
      return 0;
    }
  }

  private sendFiles(item: OutboxItem): Promise<SendResult> {
    if (!this.d.sendFiles) throw new Error("Daemon chưa hỗ trợ gửi file");
    return this.d.sendFiles(item);
  }

  start(): void {
    // Đo độ trễ của chính bộ hẹn giờ (đồng hồ thật): máy ngủ thì lần chạy kế tiếp trễ cả giờ so với lịch
    let expectedAt = Date.now() + 1_000;
    const loop = async () => {
      if (this.stopped) return;
      const lagMs = Date.now() - expectedAt;
      if (lagMs > WAKE_LAG_MS) {
        this.holdAfterWake();
        this.d.log.warn({ lagMinutes: Math.round(lagMs / 60_000) }, "Máy vừa ngủ dậy - chờ mạng ổn định rồi mới gửi");
      }
      let delay = IDLE_CHECK_MS;
      try {
        delay = await this.tick();
      } catch (err) {
        this.d.log.error({ err }, "Vòng gửi gặp lỗi");
      }
      if (this.stopped) return;
      expectedAt = Date.now() + delay;
      this.timer = setTimeout(loop, delay);
    };
    this.timer = setTimeout(loop, 1_000);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }
}
