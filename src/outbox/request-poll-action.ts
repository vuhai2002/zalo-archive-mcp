import type { DatabaseSync } from "node:sqlite";
import { toPollView } from "../dashboard/poll-view-mapper.js";
import type { PollView } from "../dashboard/poll-view-contract.js";
import { getPollActivity } from "../storage/poll-store.js";
import { findThread } from "../storage/message-read-queries.js";
import {
  getPollRequest,
  markPollRequestFailed,
  requestPollAction,
  type CreatePollPayload,
  type PollAction,
} from "../storage/poll-request-store.js";
import { waitForDaemonRequest } from "./wait-for-daemon-request.js";
import { checkAddOptions, checkCreatePoll, checkVote } from "./poll-action-rules.js";

/**
 * Việc bình chọn nhóm, dùng CHUNG cho MCP và dashboard: kiểm, ghi yêu cầu cho daemon (nơi duy nhất gọi Zalo), chờ daemon làm
 * xong rồi trả chi tiết bình chọn mới nhất. Quá giờ chờ thì bỏ yêu cầu để daemon không làm muộn.
 */
export type PollActionContext = { db: DatabaseSync; createdBy: string; waitMs: number; now?: () => Date; sleep?: (ms: number) => Promise<void> };
/** `notice`: lời nhắn thêm của daemon (vd tạo kèm ghim mà Zalo không ghim) */
export type PollActionOutcome = { ok: true; poll: PollView; notice?: string } | { ok: false; error: string; timedOut?: boolean };

export async function createPollInGroup(ctx: PollActionContext, threadId: string, input: CreatePollPayload): Promise<PollActionOutcome> {
  const thread = findThread(ctx.db, threadId);
  if (!thread) return { ok: false, error: `Không thấy hội thoại thread_id=${threadId} trong kho.` };
  if (thread.threadType !== "group") return { ok: false, error: "Bình chọn chỉ tạo được trong nhóm." };
  const checked = checkCreatePoll(input, now(ctx).getTime());
  if (!checked.ok) return checked;
  return run(ctx, { action: "create", groupId: threadId, pollId: null, payload: checked.value });
}

/** Bình chọn: `optionIds` là danh sách phương án mình chọn SAU lần này (rỗng = bỏ chọn hết) */
export async function votePoll(ctx: PollActionContext, pollId: string, optionIds: number[]): Promise<PollActionOutcome> {
  const known = knownPoll(ctx.db, pollId);
  if ("error" in known) return { ok: false, error: known.error };
  const checked = checkVote(known.view, optionIds, now(ctx).getTime());
  if (!checked.ok) return checked;
  return run(ctx, { action: "vote", groupId: known.groupId, pollId, payload: { optionIds: checked.value } });
}

export async function addPollOptions(ctx: PollActionContext, pollId: string, options: string[]): Promise<PollActionOutcome> {
  const known = knownPoll(ctx.db, pollId);
  if ("error" in known) return { ok: false, error: known.error };
  const checked = checkAddOptions(known.view, options, now(ctx).getTime());
  if (!checked.ok) return checked;
  return run(ctx, { action: "add_options", groupId: known.groupId, pollId, payload: checked.value });
}

/** Khóa (không nhận bình chọn nữa) hoặc chia sẻ lại bình chọn vào nhóm */
export async function lockOrSharePoll(ctx: PollActionContext, pollId: string, action: "lock" | "share"): Promise<PollActionOutcome> {
  const known = knownPoll(ctx.db, pollId);
  if ("error" in known) return { ok: false, error: known.error };
  if (action === "lock" && known.view.closed) return { ok: false, error: "Bình chọn đã khóa rồi." };
  return run(ctx, { action, groupId: known.groupId, pollId, payload: {} });
}

const now = (ctx: PollActionContext) => (ctx.now ?? (() => new Date()))();

/** Bình chọn kho đã biết (đã thấy tin bình chọn trong nhóm) và đã lấy được chi tiết từ Zalo */
function knownPoll(db: DatabaseSync, pollId: string): { view: PollView; groupId: string } | { error: string } {
  if (!/^\d{1,20}$/.test(pollId)) return { error: `Mã bình chọn "${pollId}" không hợp lệ.` };
  const view = toPollView(db, pollId);
  const groupId = getPollActivity(db, pollId)?.groupId;
  if (!view || !groupId) return { error: `Kho chưa thấy bình chọn ${pollId} (xem list_polls để lấy mã).` };
  if (view.status !== "ready") return { error: "Kho chưa lấy được chi tiết bình chọn này từ Zalo - thử lại sau ít phút." };
  return { view, groupId };
}

async function run(ctx: PollActionContext, r: { action: PollAction; groupId: string; pollId: string | null; payload: unknown }): Promise<PollActionOutcome> {
  const id = requestPollAction(ctx.db, { ...r, createdBy: ctx.createdBy }, now(ctx).toISOString());
  const w = await waitForDaemonRequest({ get: () => getPollRequest(ctx.db, id), fail: (e) => markPollRequestFailed(ctx.db, id, e), waitMs: ctx.waitMs, sleep: ctx.sleep });
  return w.ok ? resultOf(ctx.db, w.req.pollId ?? pollIdOf(w.req.result), w.req.result) : w;
}

/** Mã bình chọn trong kết quả daemon ghi (bình chọn vừa tạo) */
function pollIdOf(result: unknown): string | null {
  const id = (result as { pollId?: unknown } | null)?.pollId;
  return typeof id === "string" && id ? id : null;
}

function resultOf(db: DatabaseSync, pollId: string | null, result: unknown): PollActionOutcome {
  const view = pollId ? toPollView(db, pollId) : null;
  const notice = (result as { notice?: unknown } | null)?.notice;
  if (view) return typeof notice === "string" && notice ? { ok: true, poll: view, notice } : { ok: true, poll: view };
  return { ok: false, error: "Zalo đã làm nhưng không trả mã bình chọn." };
}
