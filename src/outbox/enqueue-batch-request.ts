import { randomUUID } from "node:crypto";
import { inTransaction } from "../shared/db-transaction.js";
import { containsUnsafeControlChars } from "../shared/terminal-safe-text.js";
import type { ThreadSummary } from "../storage/message-read-queries.js";
import { enqueueOutboxItem, type OutboxFile, type OutboxTextStyle } from "../storage/outbox-store.js";
import { getSendSettings } from "../storage/send-settings-store.js";
import {
  checkText,
  checkThread,
  READ_ONLY_ERROR,
  resolveSchedule,
  UNSAFE_CHARS_ERROR,
  type Common,
  type EnqueueContext,
  type EnqueueResult,
} from "./enqueue-outbox-request.js";
import { checkOutboxStyles } from "./outbox-text-styles.js";
import { MAX_FILES } from "./resolve-outbox-files.js";

/** Mỗi người nhận tối đa ngần này tin trong một lô */
export const MAX_BATCH_PARTS = 10;

/** Một tin trong chuỗi gửi cho một người: chữ, ảnh / file, hay cả hai (ảnh / file trước, chữ sau như send_file) */
export type BatchPart = { text: string; styles?: unknown; files?: OutboxFile[] };

type CheckedPart = { text: string; styles: OutboxTextStyle[]; files: OutboxFile[] };

/**
 * Lô gửi nhiều người: mỗi người MỘT nội dung riêng, tới bạn bè lẫn người chưa kết bạn đã có trong kho (vd tra ra bằng
 * lookup_phones), không nhóm; tất cả hoặc không có gì. Mỗi người nhận một CHUỖI tin theo đúng thứ tự đưa vào (chữ, ảnh,
 * chữ...): daemon gửi hết chuỗi của một người (các tin cách nhau vài giây) rồi mới nghỉ theo nhịp lô và sang người kế tiếp
 * (người dùng chốt 2026-12-08: người nhận không phải đợi giữa chừng). Không trần ngày; vẫn có khung giờ của lô.
 */
export function enqueueBatch(ctx: EnqueueContext, req: Common & { items: Array<{ threadId: string; parts: BatchPart[] }> }): EnqueueResult {
  if (ctx.readOnly) return { ok: false, error: READ_ONLY_ERROR };
  const settings = getSendSettings(ctx.db, ctx.env);
  if (req.items.length === 0) return { ok: false, error: "Danh sách người nhận trống." };
  if (req.items.length > settings.batchMaxItems) return { ok: false, error: `Tối đa ${settings.batchMaxItems} người mỗi lô.` };
  if (new Set(req.items.map((i) => i.threadId)).size !== req.items.length) {
    return { ok: false, error: "Mỗi người nhận chỉ xuất hiện một lần trong lô." };
  }
  if (req.note && containsUnsafeControlChars(req.note)) return { ok: false, error: UNSAFE_CHARS_ERROR };
  const schedule = resolveSchedule(ctx, req);
  if ("error" in schedule) return { ok: false, ...schedule };

  const checked: Array<{ thread: ThreadSummary; parts: CheckedPart[] }> = [];
  for (const item of req.items) {
    const thread = checkThread(ctx.db, item.threadId);
    const problem =
      "error" in thread ? thread.error : thread.threadType === "group" ? "là nhóm - lô không gửi vào nhóm (gửi vào nhóm thì dùng tin lẻ)" : null;
    const parts = problem ? null : checkParts(item.parts);
    const error = problem ?? (parts && "error" in parts ? parts.error : null);
    if (error) return { ok: false, error: `thread_id=${item.threadId}: ${error} Không tạo tin nào.` };
    checked.push({ thread: thread as ThreadSummary, parts: parts as CheckedPart[] });
  }
  if (checked.length > 1 && new Set(checked.map((c) => signature(c.parts))).size !== checked.length) {
    return { ok: false, error: "Mỗi người phải có nội dung RIÊNG (không gửi một nội dung y hệt cho nhiều người)." };
  }

  const batchId = randomUUID();
  const ids = inTransaction(ctx.db, () =>
    checked.flatMap(({ thread, parts }) =>
      parts.map((p, i) =>
        enqueueOutboxItem(ctx.db, {
          threadId: thread.threadId,
          threadType: thread.threadType,
          text: p.text,
          styles: p.styles,
          files: p.files,
          mode: "batch",
          notBefore: schedule.notBefore,
          batchId,
          partNo: i + 1,
          createdBy: req.createdBy,
          note: req.note?.slice(0, 500) ?? null,
          status: req.when === "draft" ? "draft" : "approved",
        }),
      ),
    ),
  );
  const warnings =
    req.when === "schedule" && req.sendTime && outsideWindow(req.sendTime, settings.batchWindowStartHour, settings.batchWindowEndHour)
      ? [`giờ hẹn ${req.sendTime} ngoài khung gửi lô ${settings.batchWindowStartHour}h-${settings.batchWindowEndHour}h, lô sẽ đợi khung mở`]
      : [];
  return { ok: true, ids, batchId, notBefore: schedule.notBefore, warnings };
}

function checkParts(parts: BatchPart[]): CheckedPart[] | { error: string } {
  if (parts.length === 0) return { error: "chưa có tin nào để gửi." };
  if (parts.length > MAX_BATCH_PARTS) return { error: `mỗi người tối đa ${MAX_BATCH_PARTS} tin.` };
  const out: CheckedPart[] = [];
  for (const [i, p] of parts.entries()) {
    const files = p.files ?? [];
    if (files.length > MAX_FILES) return { error: `tin thứ ${i + 1} có ${files.length} file, tối đa ${MAX_FILES}.` };
    const text = checkText(p.text, files.length > 0);
    if (typeof text !== "string") return { error: `tin thứ ${i + 1}: ${text.error}` };
    const styles = checkOutboxStyles(p.styles, p.text);
    if ("error" in styles) return { error: `tin thứ ${i + 1}: ${styles.error}` };
    out.push({ text, styles: styles.styles, files });
  }
  return out;
}

/** Nội dung cả chuỗi của một người (chữ + tên, cỡ file) để bắt lô gửi y hệt nhau cho nhiều người */
const signature = (parts: CheckedPart[]) => JSON.stringify(parts.map((p) => [p.text, p.files.map((f) => `${f.name}:${f.size}`)]));

function outsideWindow(time: string, start: number, end: number): boolean {
  const hour = Number(time.slice(0, 2));
  return hour < start || hour >= end;
}
