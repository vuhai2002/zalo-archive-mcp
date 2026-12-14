import type { DatabaseSync } from "node:sqlite";

/**
 * Việc bình chọn nhóm người dùng yêu cầu qua MCP hay dashboard. Nơi yêu cầu chỉ GHI; daemon (nơi duy nhất gọi Zalo) lấy ra,
 * làm, rồi đánh xong (kèm chi tiết bình chọn Zalo trả) hoặc lỗi. Tin `group.poll` thật vào kho qua listener như mọi tin khác.
 */
export type PollAction = "create" | "vote" | "add_options" | "lock" | "share";

/** Thông tin tạo bình chọn (đã kiểm ở `poll-action-rules.ts`) */
export type CreatePollPayload = {
  question: string;
  options: string[];
  allowMultiChoices: boolean;
  allowAddNewOption: boolean;
  hideVotePreview: boolean;
  isAnonymous: boolean;
  /** Hạn bình chọn (ISO); null = không hạn */
  expiresAt: string | null;
  /** Ghim bình chọn lên đầu trò chuyện */
  pin: boolean;
};
/** Bình chọn: danh sách phương án mình chọn sau lần này (rỗng = bỏ chọn hết) */
export type VotePollPayload = { optionIds: number[] };
/** Thêm phương án: chữ phương án mới + các phương án mình đang chọn (giữ nguyên lựa chọn cũ) */
export type AddPollOptionsPayload = { options: string[]; votedOptionIds: number[] };

export type PollRequest = {
  id: number;
  action: PollAction;
  groupId: string;
  pollId: string | null;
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

const toRequest = (r: Record<string, unknown>): PollRequest => ({
  id: Number(r.id),
  action: r.action as PollAction,
  groupId: String(r.group_id),
  pollId: r.poll_id == null ? null : String(r.poll_id),
  payload: parse(r.payload_json),
  doneAt: (r.done_at as string | null) ?? null,
  result: parse(r.result_json),
  error: (r.error as string | null) ?? null,
});

export function requestPollAction(
  db: DatabaseSync,
  r: { action: PollAction; groupId: string; pollId: string | null; payload: unknown; createdBy: string },
  nowIso: string,
): number {
  const row = db
    .prepare(
      `INSERT INTO poll_requests (action, group_id, poll_id, payload_json, created_by, requested_at)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .get(r.action, r.groupId, r.pollId, JSON.stringify(r.payload ?? {}), r.createdBy, nowIso) as { id: number };
  return Number(row.id);
}

export function getPollRequest(db: DatabaseSync, id: number): PollRequest | null {
  const row = db.prepare("SELECT * FROM poll_requests WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return row ? toRequest(row) : null;
}

/** Yêu cầu cũ nhất còn chờ daemon làm */
export function nextPollRequest(db: DatabaseSync): PollRequest | null {
  const row = db.prepare("SELECT * FROM poll_requests WHERE done_at IS NULL AND error IS NULL ORDER BY id LIMIT 1").get() as
    | Record<string, unknown>
    | undefined;
  return row ? toRequest(row) : null;
}

export function markPollRequestDone(db: DatabaseSync, id: number, result: unknown, nowIso: string): void {
  db.prepare("UPDATE poll_requests SET done_at = ?, result_json = ? WHERE id = ? AND error IS NULL").run(nowIso, JSON.stringify(result ?? null), id);
}

/** Đánh lỗi cho yêu cầu còn chờ - cũng dùng để bỏ yêu cầu khi hết giờ chờ (không làm muộn). False nếu đã xong / đã lỗi */
export function markPollRequestFailed(db: DatabaseSync, id: number, error: string): boolean {
  const r = db.prepare("UPDATE poll_requests SET error = ? WHERE id = ? AND done_at IS NULL AND error IS NULL").run(error.slice(0, 500), id);
  return Number(r.changes) > 0;
}
