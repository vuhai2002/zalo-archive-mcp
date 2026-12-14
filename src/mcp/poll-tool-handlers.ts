import { toPollView } from "../dashboard/poll-view-mapper.js";
import type { PollView } from "../dashboard/poll-view-contract.js";
import { READ_ONLY_ERROR } from "../outbox/enqueue-outbox-request.js";
import { addPollOptions, createPollInGroup, lockOrSharePoll, votePoll, type PollActionContext, type PollActionOutcome } from "../outbox/request-poll-action.js";
import { localWallClockToUtc } from "../shared/local-date-range.js";
import { daemonSendReadiness } from "../storage/daemon-liveness.js";
import { findThread } from "../storage/message-read-queries.js";
import { getPollActivity, listPollIds } from "../storage/poll-store.js";
import { formatLocalTime } from "./format-messages-for-model.js";
import type { SendToolContext } from "./outbox-send-tool-handlers.js";
import { toolError, toolOk, type ToolResult } from "./tool-result.js";

/** Lệnh MCP cho bình chọn nhóm: xem (list_polls, get_poll) và làm (tạo, bình chọn, thêm phương án, khóa, chia sẻ) */
const DEFAULT_WAIT_MS = 30_000;

/** Một cuộc bình chọn dạng chữ cho Claude: câu hỏi, trạng thái, từng phương án với mã, số phiếu, người chọn */
export function formatPoll(v: PollView, timeZone: string, groupName: string | null): string {
  const flags = [
    v.closed ? "ĐÃ KHÓA" : v.expiresAt && Date.parse(v.expiresAt) <= Date.now() ? "ĐÃ HẾT HẠN" : "đang mở",
    v.allowMultiChoices ? "chọn nhiều phương án" : "chọn một phương án",
    v.isAnonymous ? "ẩn danh" : null,
    // Khóa thì Zalo đặt hạn = lúc khóa: không ghi lại "hạn" cho khỏi hiểu lầm
    v.closed ? null : v.expiresAt ? `hạn ${formatLocalTime(v.expiresAt, timeZone)}` : "không hạn",
  ].filter(Boolean);
  const head = [
    `Bình chọn poll_id=${v.pollId}${groupName ? ` trong nhóm "${groupName}"` : ""}: ${v.question}`,
    `(${flags.join(", ")}${v.creator ? `; tạo bởi ${v.creator.isSelf ? "người dùng" : (v.creator.name ?? v.creator.userId)}` : ""})`,
  ];
  if (v.status === "pending") return [...head, "Kho chưa lấy được kết quả từ Zalo - thử lại sau ít phút."].join("\n");
  if (v.status === "error" && v.options.length === 0) return [...head, `Không lấy được kết quả từ Zalo: ${v.error}`].join("\n");
  const options = v.options.map((o) => {
    const who = v.isAnonymous || o.voters.length === 0 ? "" : `: ${o.voters.map((p) => (p.isSelf ? "người dùng" : (p.name ?? p.userId))).join(", ")}`;
    return `  - [option_id ${o.id}] ${o.content} - ${o.votes} phiếu${o.votedByMe ? " (người dùng đã chọn)" : ""}${who}`;
  });
  const updated = v.fetchedAt ? ` Kết quả cập nhật lúc ${formatLocalTime(v.fetchedAt, timeZone)}.` : "";
  return [...head, `${v.voterCount} người bình chọn, ${v.voteCount} lượt.${updated}`, ...options].join("\n");
}

const groupNameOf = (ctx: SendToolContext, pollId: string): string | null => {
  const groupId = getPollActivity(ctx.db, pollId)?.groupId;
  return groupId ? (findThread(ctx.db, groupId)?.name ?? null) : null;
};

export function listPollsTool(ctx: SendToolContext, a: { thread_id?: string; limit?: number }): ToolResult {
  if (a.thread_id && findThread(ctx.db, a.thread_id)?.threadType !== "group") return toolError("thread_id phải là một nhóm trong kho.");
  const ids = listPollIds(ctx.db, a.thread_id ?? null, a.limit ?? 20);
  if (ids.length === 0) return toolOk("Kho chưa thấy cuộc bình chọn nào" + (a.thread_id ? " trong nhóm này." : "."));
  const tz = ctx.env.ARCHIVE_TIMEZONE;
  const views = ids.map((id) => toPollView(ctx.db, id)).filter((v): v is PollView => v !== null);
  return toolOk(views.map((v) => formatPoll(v, tz, groupNameOf(ctx, v.pollId))).join("\n\n"));
}

export function getPollTool(ctx: SendToolContext, a: { poll_id: string }): ToolResult {
  const view = toPollView(ctx.db, a.poll_id);
  if (!view) return toolError(`Kho chưa thấy bình chọn ${a.poll_id} (xem list_polls để lấy mã).`);
  return toolOk(formatPoll(view, ctx.env.ARCHIVE_TIMEZONE, groupNameOf(ctx, a.poll_id)));
}

export type CreatePollArgs = {
  thread_id: string;
  question: string;
  options: string[];
  allow_multiple_choices?: boolean;
  allow_add_options?: boolean;
  hide_results_until_voted?: boolean;
  anonymous?: boolean;
  end_date?: string;
  end_time?: string;
};

export async function createPollTool(ctx: SendToolContext, a: CreatePollArgs): Promise<ToolResult> {
  let expiresAt: string | null = null;
  if (a.end_date || a.end_time) {
    if (!a.end_date || !a.end_time) return toolError("Hạn bình chọn cần đủ end_date (YYYY-MM-DD) và end_time (HH:mm).");
    expiresAt = localWallClockToUtc(a.end_date, a.end_time, ctx.env.ARCHIVE_TIMEZONE);
    if (!expiresAt) return toolError(`Hạn bình chọn không hợp lệ: ${a.end_date} ${a.end_time}.`);
  }
  return act(ctx, "tạo bình chọn", (pctx) =>
    createPollInGroup(pctx, a.thread_id, {
      question: a.question,
      options: a.options,
      allowMultiChoices: a.allow_multiple_choices ?? false,
      allowAddNewOption: a.allow_add_options ?? false,
      hideVotePreview: a.hide_results_until_voted ?? false,
      isAnonymous: a.anonymous ?? false,
      expiresAt,
      // Tạo bình chọn KHÔNG ghim: ghim là lệnh riêng (pin), chỉ khi người dùng bảo
      pin: false,
    }),
  );
}

export const votePollTool = (ctx: SendToolContext, a: { poll_id: string; option_ids: number[] }) =>
  act(ctx, a.option_ids.length ? "bình chọn" : "bỏ chọn", (pctx) => votePoll(pctx, a.poll_id, a.option_ids));
export async function addPollOptionsTool(ctx: SendToolContext, a: { poll_id: string; options: string[] }): Promise<ToolResult> {
  const before = toPollView(ctx.db, a.poll_id);
  const r = await act(ctx, "thêm phương án", (pctx) => addPollOptions(pctx, a.poll_id, a.options));
  // Phương án trùng phương án đã có (không kể hoa / thường) bị bỏ: nói rõ để Claude không tưởng đã thêm đủ
  const had = new Set(before?.options.map((o) => normalizeOption(o.content)) ?? []);
  const skipped = a.options.map((o) => o.trim()).filter((o) => o && had.has(normalizeOption(o)));
  if (!r.ok || skipped.length === 0) return r;
  return toolOk(`${r.text}\nBỏ qua vì trùng phương án đã có: ${skipped.join("; ")}`);
}
const normalizeOption = (o: string) => o.trim().replace(/s+/g, " ").toLocaleLowerCase("vi");
export const lockPollTool = (ctx: SendToolContext, a: { poll_id: string }) => act(ctx, "khóa bình chọn", (pctx) => lockOrSharePoll(pctx, a.poll_id, "lock"));
export const sharePollTool = (ctx: SendToolContext, a: { poll_id: string }) => act(ctx, "chia sẻ bình chọn", (pctx) => lockOrSharePoll(pctx, a.poll_id, "share"));

/** Cổng chung: nick không Chỉ đọc, daemon sẵn sàng; rồi chờ daemon làm và trả chi tiết bình chọn mới nhất */
async function act(ctx: SendToolContext, what: string, run: (pctx: PollActionContext) => Promise<PollActionOutcome>): Promise<ToolResult> {
  if (ctx.readOnly) return toolError(READ_ONLY_ERROR);
  const now = ctx.now ?? (() => new Date());
  const readiness = daemonSendReadiness(ctx.db, now().getTime());
  if (!readiness.ready) return toolError(`Chưa ${what} được: ${readiness.reason}`);
  const r = await run({ db: ctx.db, createdBy: "mcp", waitMs: ctx.waitTimeoutMs ?? DEFAULT_WAIT_MS, now, sleep: ctx.sleep });
  if (!r.ok) return toolError(`Không ${what} được: ${r.error}`);
  const notice = r.notice ? `\nLưu ý: ${r.notice}` : "";
  return toolOk(`Đã ${what}.${notice}\n${formatPoll(r.poll, ctx.env.ARCHIVE_TIMEZONE, groupNameOf(ctx, r.poll.pollId))}`);
}
