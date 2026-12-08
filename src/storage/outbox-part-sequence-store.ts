import type { DatabaseSync } from "node:sqlite";
import { toItem, type OutboxItem } from "./outbox-item-mapping.js";

/**
 * Chuỗi tin cùng `batch_id` tới cùng một hội thoại, đánh số `part_no` từ 1 (lô nhiều tin mỗi người, chuyển tiếp nhiều tin).
 * Vòng gửi chỉ lấy phần sau khi phần trước đã xong (`peekNextDue`); các hàm ở đây trả lời hai câu còn lại của vòng gửi.
 */

/** Phần trước của cùng chuỗi tới cùng hội thoại đã hỏng / bị từ chối: phần này không gửi nữa (chuỗi đã không trọn) */
export function failedEarlierPart(db: DatabaseSync, item: OutboxItem): number | null {
  if (item.partNo === null || item.batchId === null) return null;
  const row = db
    .prepare(
      `SELECT id FROM outbox WHERE batch_id = ? AND thread_id = ? AND part_no < ? AND status IN ('failed', 'rejected')
       ORDER BY part_no LIMIT 1`,
    )
    .get(item.batchId, item.threadId, item.partNo) as { id: number } | undefined;
  return row ? Number(row.id) : null;
}

/** Mục chuyển tiếp tới nhiều nơi: các mục cùng lượt (cùng `batch_id` + `part_no`, tin lẻ), gửi chung một lượt như Zalo */
export const isFanoutItem = (item: OutboxItem): boolean => item.mode === "single" && item.batchId !== null && item.partNo !== null;

/**
 * Các mục KHÁC cùng lượt với `item` còn chờ gửi và đã tới lượt (phần trước của nơi đó đã xong). Phần trước của nơi đó còn chờ
 * thì để lượt sau; phần trước hỏng thì vòng gửi tự đánh hỏng khi tới lượt nó.
 */
export function pendingFanoutSiblings(db: DatabaseSync, item: OutboxItem): OutboxItem[] {
  if (!isFanoutItem(item)) return [];
  const rows = db
    .prepare(
      `SELECT * FROM outbox o WHERE o.batch_id = ? AND o.part_no = ? AND o.mode = 'single' AND o.status = 'approved' AND o.id != ?
         AND NOT EXISTS (
           SELECT 1 FROM outbox p WHERE p.batch_id = o.batch_id AND p.thread_id = o.thread_id AND p.part_no < o.part_no
             AND p.status IN ('draft', 'approved', 'sending', 'failed', 'rejected'))
       ORDER BY o.id`,
    )
    .all(item.batchId, item.partNo, item.id) as Array<Record<string, unknown>>;
  return rows.map(toItem);
}
