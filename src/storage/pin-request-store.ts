import type { DatabaseSync } from "node:sqlite";

/**
 * Việc ghim trên Zalo người dùng yêu cầu qua MCP. Nơi yêu cầu chỉ GHI; daemon (nơi duy nhất gọi Zalo) lấy ra, làm, rồi đánh
 * xong (kèm danh sách ghim sau khi làm) hoặc lỗi.
 */
export type PinAction = "list" | "pin_message" | "pin_poll" | "unpin";

/** Ghim một tin: `params` đúng dạng Zalo cần (dựng sẵn từ tin trong kho), `globalMsgId` để nhận ra mục ghim của tin */
export type PinMessagePayload = { params: string; globalMsgId: string };
export type UnpinPayload = { topicId: string };

export type PinRequest = {
  id: number;
  action: PinAction;
  threadId: string;
  isGroup: boolean;
  payload: unknown;
  doneAt: string | null;
  result: unknown;
  error: string | null;
};

const parse = (v: unknown): unknown => {
  if (typeof v !== "string") return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

const toRequest = (r: Record<string, unknown>): PinRequest => ({
  id: Number(r.id),
  action: r.action as PinAction,
  threadId: String(r.thread_id),
  isGroup: r.thread_type === "group",
  payload: parse(r.payload_json),
  doneAt: (r.done_at as string | null) ?? null,
  result: parse(r.result_json),
  error: (r.error as string | null) ?? null,
});

export function requestPinAction(
  db: DatabaseSync,
  r: { action: PinAction; threadId: string; isGroup: boolean; payload: unknown; createdBy: string },
  nowIso: string,
): number {
  const row = db
    .prepare(
      `INSERT INTO pin_requests (action, thread_id, thread_type, payload_json, created_by, requested_at)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .get(r.action, r.threadId, r.isGroup ? "group" : "user", JSON.stringify(r.payload ?? {}), r.createdBy, nowIso) as { id: number };
  return Number(row.id);
}

export function getPinRequest(db: DatabaseSync, id: number): PinRequest | null {
  const row = db.prepare("SELECT * FROM pin_requests WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return row ? toRequest(row) : null;
}

/** Yêu cầu cũ nhất còn chờ daemon làm */
export function nextPinRequest(db: DatabaseSync): PinRequest | null {
  const row = db.prepare("SELECT * FROM pin_requests WHERE done_at IS NULL AND error IS NULL ORDER BY id LIMIT 1").get() as
    | Record<string, unknown>
    | undefined;
  return row ? toRequest(row) : null;
}

export function markPinRequestDone(db: DatabaseSync, id: number, result: unknown, nowIso: string): void {
  db.prepare("UPDATE pin_requests SET done_at = ?, result_json = ? WHERE id = ? AND error IS NULL").run(nowIso, JSON.stringify(result ?? null), id);
}

/** Đánh lỗi cho yêu cầu còn chờ - cũng dùng để bỏ yêu cầu khi hết giờ chờ (không làm muộn). False nếu đã xong / đã lỗi */
export function markPinRequestFailed(db: DatabaseSync, id: number, error: string): boolean {
  const r = db.prepare("UPDATE pin_requests SET error = ? WHERE id = ? AND done_at IS NULL AND error IS NULL").run(error.slice(0, 500), id);
  return Number(r.changes) > 0;
}
