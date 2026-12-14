import { PIN_TYPE, type BoardPin, type BoardPinList } from "../outbox/board-pin-list.js";
import { listPins, pinMessage, unpin, type PinActionContext, type PinOutcome } from "../outbox/request-pin-action.js";
import { READ_ONLY_ERROR } from "../outbox/enqueue-outbox-request.js";
import { daemonSendReadiness } from "../storage/daemon-liveness.js";
import { findThread } from "../storage/message-read-queries.js";
import { formatLocalTime } from "./format-messages-for-model.js";
import type { SendToolContext } from "./outbox-send-tool-handlers.js";
import { toolError, toolOk, type ToolResult } from "./tool-result.js";

const DEFAULT_WAIT_MS = 30_000;
/** Loại tin trong mục ghim (số loại tin của Zalo) khi tin không có chữ để làm tiêu đề */
const MSG_KIND: Record<number, string> = { 31: "tin thoại", 32: "ảnh", 36: "sticker", 37: "hình vẽ", 38: "link", 43: "vị trí", 44: "video", 46: "file", 49: "GIF" };

/** Một mục ghim cho Claude: mã để bỏ ghim, loại, tiêu đề; tin ghim kèm số #N trong kho để đọc quanh nó */
function pinLine(ctx: SendToolContext, p: BoardPin): string {
  const at = p.createdAt ? `, ghim lúc ${formatLocalTime(p.createdAt, ctx.env.ARCHIVE_TIMEZONE)}` : "";
  const title = typeof p.params.title === "string" && p.params.title.trim() ? `"${p.params.title.trim()}"` : "";
  if (p.type === PIN_TYPE.poll) return `- [pin_id ${p.topicId}] bình chọn ${title} (poll_id=${p.topicId}${at})`;
  if (p.type === PIN_TYPE.message) {
    const gid = String(p.params.global_msg_id ?? "");
    const row = gid ? (ctx.db.prepare("SELECT id FROM messages WHERE msg_id = ?").get(gid) as { id: number } | undefined) : undefined;
    const who = typeof p.params.senderName === "string" && p.params.senderName ? ` của ${p.params.senderName}` : "";
    const what = title || MSG_KIND[Number(p.params.msg_type)] || "tin";
    return `- [pin_id ${p.topicId}] tin nhắn${row ? ` #${row.id}` : " (không có trong kho)"}${who}: ${what}${at ? ` (${at.slice(2)})` : ""}`;
  }
  return `- [pin_id ${p.topicId}] ${p.type === PIN_TYPE.note ? "ghi chú" : `mục loại ${p.type}`} ${title}${at ? ` (${at.slice(2)})` : ""}`;
}

function formatList(ctx: SendToolContext, threadId: string, list: BoardPinList): string {
  const name = findThread(ctx.db, threadId)?.name;
  const where = name ? `"${name}"` : `thread_id=${threadId}`;
  if (list.pins.length === 0) return `${where} đang không ghim gì.`;
  const cap = list.limit ? `/${list.limit}` : "";
  return [`Đang ghim trong ${where} (${list.pins.length}${cap} mục):`, ...list.pins.map((p) => pinLine(ctx, p))].join("\n");
}

export const listPinsTool = (ctx: SendToolContext, a: { thread_id: string }) => act(ctx, "xem danh sách ghim", a.thread_id, false, (p) => listPins(p, a.thread_id));

export const pinTool = (ctx: SendToolContext, a: { thread_id: string; message_id: number }) =>
  act(ctx, "ghim tin", a.thread_id, true, (p) => pinMessage(p, a.thread_id, a.message_id));

export const unpinTool = (ctx: SendToolContext, a: { thread_id: string; pin_id: string }) => act(ctx, "bỏ ghim", a.thread_id, true, (p) => unpin(p, a.thread_id, a.pin_id));

/** Cổng chung: ghim / bỏ ghim cần nick không Chỉ đọc; mọi việc cần daemon sẵn sàng (chỉ daemon gọi Zalo) */
async function act(ctx: SendToolContext, what: string, threadId: string, writes: boolean, run: (p: PinActionContext) => Promise<PinOutcome>): Promise<ToolResult> {
  if (writes && ctx.readOnly) return toolError(READ_ONLY_ERROR);
  const now = ctx.now ?? (() => new Date());
  const readiness = daemonSendReadiness(ctx.db, now().getTime());
  if (!readiness.ready) return toolError(`Chưa ${what} được: ${readiness.reason}`);
  const r = await run({ db: ctx.db, createdBy: "mcp", waitMs: ctx.waitTimeoutMs ?? DEFAULT_WAIT_MS, now, sleep: ctx.sleep });
  if (!r.ok) return toolError(`Không ${what} được: ${r.error}`);
  const head = writes ? `Đã ${what}.${r.notice ? `\nLưu ý: ${r.notice}` : ""}\n` : "";
  return toolOk(`${head}${formatList(ctx, threadId, r.list)}`);
}
