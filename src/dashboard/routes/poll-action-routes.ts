import { Hono, type Context } from "hono";
import { READ_ONLY_ERROR } from "../../outbox/enqueue-outbox-request.js";
import { addPollOptions, createPollInGroup, lockOrSharePoll, votePoll, type PollActionContext, type PollActionOutcome } from "../../outbox/request-poll-action.js";
import { localWallClockToUtc } from "../../shared/local-date-range.js";
import type { DashboardContext } from "../dashboard-context.js";
import type { AddPollOptionsRequest, CreatePollRequest, CreatePollResponse, PollView, VotePollRequest } from "../poll-view-contract.js";

const WAIT_MS = 20_000;
const strings = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null);
const ints = (v: unknown): number[] | null => (Array.isArray(v) && v.every((x) => Number.isInteger(x) && x >= 0) ? (v as number[]) : null);

/**
 * Làm việc bình chọn nhóm từ dashboard: tạo, bình chọn, thêm phương án, khóa, chia sẻ. Ghi yêu cầu cho daemon (cùng đường với
 * lệnh MCP) rồi chờ kết quả; trả chi tiết bình chọn mới nhất để cửa sổ cập nhật ngay.
 */
export function pollActionRoutes(ctx: DashboardContext): Hono {
  const app = new Hono();
  const pctx = (): PollActionContext => ({ db: ctx.db, createdBy: "dashboard", waitMs: WAIT_MS });
  const reply = (c: Context, r: PollActionOutcome) =>
    r.ok ? c.json(r.poll satisfies PollView) : c.json({ error: r.error }, r.timedOut ? 504 : 400);
  const body = async <T>(c: Context) => (await c.req.json().catch(() => null)) as Partial<T> | null;

  app.post("/polls", async (c) => {
    if (ctx.readOnly()) return c.json({ error: READ_ONLY_ERROR }, 400);
    const b = await body<CreatePollRequest>(c);
    const options = strings(b?.options);
    if (!b || typeof b.threadId !== "string" || typeof b.question !== "string" || !options) return c.json({ error: "Thiếu nhóm, câu hỏi hoặc phương án" }, 400);
    let expiresAt: string | null = null;
    if (b.endDate || b.endTime) {
      expiresAt = b.endDate && b.endTime ? localWallClockToUtc(b.endDate, b.endTime, ctx.env.ARCHIVE_TIMEZONE) : null;
      if (!expiresAt) return c.json({ error: "Hạn bình chọn cần đủ ngày và giờ hợp lệ" }, 400);
    }
    const r = await createPollInGroup(pctx(), b.threadId, {
      question: b.question,
      options,
      allowMultiChoices: b.allowMultiChoices === true,
      allowAddNewOption: b.allowAddNewOption === true,
      hideVotePreview: b.hideVotePreview === true,
      isAnonymous: b.isAnonymous === true,
      pin: b.pin === true,
      expiresAt,
    });
    return r.ok ? c.json({ poll: r.poll, notice: r.notice ?? null } satisfies CreatePollResponse) : reply(c, r);
  });

  app.post("/polls/:pollId/vote", async (c) => {
    if (ctx.readOnly()) return c.json({ error: READ_ONLY_ERROR }, 400);
    const ids = ints((await body<VotePollRequest>(c))?.optionIds);
    if (!ids) return c.json({ error: "Danh sách phương án không hợp lệ" }, 400);
    return reply(c, await votePoll(pctx(), c.req.param("pollId"), ids));
  });

  app.post("/polls/:pollId/options", async (c) => {
    if (ctx.readOnly()) return c.json({ error: READ_ONLY_ERROR }, 400);
    const options = strings((await body<AddPollOptionsRequest>(c))?.options);
    if (!options) return c.json({ error: "Phương án mới không hợp lệ" }, 400);
    return reply(c, await addPollOptions(pctx(), c.req.param("pollId"), options));
  });

  for (const action of ["lock", "share"] as const) {
    app.post(`/polls/:pollId/${action}`, async (c) => {
      if (ctx.readOnly()) return c.json({ error: READ_ONLY_ERROR }, 400);
      return reply(c, await lockOrSharePoll(pctx(), c.req.param("pollId"), action));
    });
  }
  return app;
}
