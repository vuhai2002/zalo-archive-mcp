import type { DatabaseSync } from "node:sqlite";
import { findThread } from "../storage/message-read-queries.js";
import { getPinRequest, markPinRequestFailed, requestPinAction, type PinAction } from "../storage/pin-request-store.js";
import type { BoardPinList } from "./board-pin-list.js";
import { buildPinMessage } from "./build-pin-message-params.js";
import type { PinActionResult } from "./pin-action-loop.js";
import { waitForDaemonRequest } from "./wait-for-daemon-request.js";

/**
 * Việc ghim từ phía người yêu cầu (MCP): kiểm trước (hội thoại có trong kho, tin thuộc hội thoại),
 * ghi yêu cầu, chờ daemon làm, trả danh sách ghim sau khi làm + lời nhắn (vd Zalo vừa bỏ ghim mục cũ).
 */
export type PinActionContext = { db: DatabaseSync; createdBy: string; waitMs: number; now?: () => Date; sleep?: (ms: number) => Promise<void> };
export type PinOutcome = { ok: true; list: BoardPinList; notice?: string } | { ok: false; error: string; timedOut?: boolean };

function thread(ctx: PinActionContext, threadId: string): { isGroup: boolean } | { error: string } {
  const t = findThread(ctx.db, threadId);
  return t ? { isGroup: t.threadType === "group" } : { error: `Không thấy hội thoại thread_id=${threadId} trong kho.` };
}

export function listPins(ctx: PinActionContext, threadId: string): Promise<PinOutcome> {
  const t = thread(ctx, threadId);
  return "error" in t ? Promise.resolve({ ok: false, error: t.error }) : run(ctx, { action: "list", threadId, isGroup: t.isGroup, payload: {} });
}

export function pinMessage(ctx: PinActionContext, threadId: string, messageId: number): Promise<PinOutcome> {
  const t = thread(ctx, threadId);
  if ("error" in t) return Promise.resolve({ ok: false, error: t.error });
  const built = buildPinMessage(ctx.db, threadId, messageId);
  if ("error" in built) return Promise.resolve({ ok: false, error: built.error });
  return run(ctx, { action: "pin_message", threadId, isGroup: t.isGroup, payload: built.payload });
}

/** `topicId` = pin_id ở list_pins */
export function unpin(ctx: PinActionContext, threadId: string, topicId: string): Promise<PinOutcome> {
  const t = thread(ctx, threadId);
  return "error" in t ? Promise.resolve({ ok: false, error: t.error }) : run(ctx, { action: "unpin", threadId, isGroup: t.isGroup, payload: { topicId } });
}

async function run(ctx: PinActionContext, r: { action: PinAction; threadId: string; isGroup: boolean; payload: unknown }): Promise<PinOutcome> {
  const id = requestPinAction(ctx.db, { ...r, createdBy: ctx.createdBy }, (ctx.now ?? (() => new Date()))().toISOString());
  const w = await waitForDaemonRequest({ get: () => getPinRequest(ctx.db, id), fail: (e) => markPinRequestFailed(ctx.db, id, e), waitMs: ctx.waitMs, sleep: ctx.sleep });
  if (!w.ok) return w;
  const result = w.req.result as PinActionResult | null;
  if (!result?.list) return { ok: false, error: "Daemon làm xong nhưng không trả danh sách ghim." };
  return result.notice ? { ok: true, list: result.list, notice: result.notice } : { ok: true, list: result.list };
}
