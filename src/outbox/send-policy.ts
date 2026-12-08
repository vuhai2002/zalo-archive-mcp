import type { ThreadKind } from "../archive/archived-message-types.js";
import type { OutboxMode } from "../storage/outbox-store.js";
import type { SendSettings } from "../storage/send-settings-store.js";

/**
 * Cổng gửi: quyết định một tin ĐÃ DUYỆT có được gửi NGAY BÂY GIỜ không. Kiểm ở
 * LÚC GỬI, không tin trạng thái lúc soạn. Module thuần - caller đọc sẵn dữ kiện.
 *
 * Người dùng chốt (2026-10-28, bỏ luật "lô chỉ bạn bè" 2026-11-14, bỏ trần ngày của lô 2026-12-08):
 * - Tin lẻ (`single`): thả cửa - chỉ kill switch + cách tin trước tối thiểu vài giây.
 * - Lô gửi nhiều người (`batch`): tới bạn bè lẫn người chưa kết bạn (không nhóm), khung giờ riêng của lô, nhịp ngẫu nhiên
 *   giữa hai NGƯỜI. Mỗi người có thể nhận một chuỗi tin: phần đầu chờ nhịp + khung giờ, các phần sau của người đó đi liền
 *   (chỉ cách vài giây như tin lẻ) để người nhận không phải đợi giữa chừng.
 *
 * Kết quả "wait":
 * - `global`: mọi tin đều phải chờ (kill switch, nhịp tối thiểu giữa hai tin bất kỳ).
 * - `item`: chỉ tin này chờ - caller dời riêng nó để tin khác (nhất là tin lẻ) đi trước.
 */
export type SendPolicyInput = {
  now: Date;
  localHour: number;
  killed: boolean;
  killReason: string | null;
  mode: OutboxMode;
  recipient: { threadType: ThreadKind };
  /** Mục là phần thứ 2 trở đi trong chuỗi tin tới cùng một người (phần trước đã gửi xong) */
  continuesSequence: boolean;
  /** Lần thử gửi gần nhất của MỌI kiểu, và riêng của lô */
  lastAttemptAt: Date | null;
  lastBatchAttemptAt: Date | null;
  /** Nhịp đã bốc ngẫu nhiên cho người kế tiếp của lô (ms) */
  batchGapMs: number;
  settings: SendSettings;
  /** Mốc mở khung giờ lô kế tiếp (ISO), caller tính theo múi giờ */
  nextBatchWindowOpenAt: string;
};

export type SendDecision =
  | { action: "send" }
  | { action: "wait"; scope: "item" | "global"; retryAt: string; reason: string }
  | { action: "reject"; reason: string };

export const KILL_RECHECK_MS = 2_000;

export function evaluateSendPolicy(i: SendPolicyInput): SendDecision {
  if (i.killed) {
    // Kiểm lại sau 2 giây: chỉ là đọc DB trên máy, không gọi Zalo. Mở khóa (dashboard hay
    // `pnpm outbox unkill`, kể cả từ tiến trình khác) là tin đang chờ đi ngay sau đó.
    return { action: "wait", scope: "global", retryAt: plusMs(i.now, KILL_RECHECK_MS), reason: `kill switch đang khóa: ${i.killReason ?? ""}` };
  }

  if (i.mode === "batch") {
    if (i.recipient.threadType === "group") {
      return { action: "reject", reason: "Gửi theo lô không gửi vào nhóm (gửi vào nhóm thì dùng tin lẻ)." };
    }
    const s = i.settings;
    // Người đã nhận phần đầu thì nhận nốt chuỗi ngay, kể cả khi khung giờ vừa đóng
    if (!i.continuesSequence) {
      if (i.localHour < s.batchWindowStartHour || i.localHour >= s.batchWindowEndHour) {
        return {
          action: "wait",
          scope: "item",
          retryAt: i.nextBatchWindowOpenAt,
          reason: `lô chỉ gửi ${s.batchWindowStartHour}h-${s.batchWindowEndHour}h`,
        };
      }
      const batchReadyAt = (i.lastBatchAttemptAt?.getTime() ?? 0) + i.batchGapMs;
      if (batchReadyAt > i.now.getTime()) {
        return { action: "wait", scope: "item", retryAt: new Date(batchReadyAt).toISOString(), reason: "chờ nhịp giữa hai người của lô" };
      }
    }
  }

  // Mọi tin (lẻ lẫn lô) cách tin trước tối thiểu vài giây: không bắn liên thanh
  const readyAt = (i.lastAttemptAt?.getTime() ?? 0) + i.settings.singleMinGapSeconds * 1000;
  if (readyAt > i.now.getTime()) {
    return { action: "wait", scope: "global", retryAt: new Date(readyAt).toISOString(), reason: "chờ vài giây giữa hai tin" };
  }
  return { action: "send" };
}

function plusMs(d: Date, ms: number): string {
  return new Date(d.getTime() + ms).toISOString();
}

/** Bốc khoảng cách ngẫu nhiên giữa hai người của lô, trong [min, max] giây */
export function randomGapMs(minSeconds: number, maxSeconds: number, random: () => number = Math.random): number {
  return Math.round((minSeconds + random() * (maxSeconds - minSeconds)) * 1000);
}
