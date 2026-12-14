import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { PollActionLoop } from "../outbox/poll-action-loop.js";
import { createSilentLogger } from "../shared/logger.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { setMeta } from "../storage/thread-directory-store.js";
import type { CreatePollResponse, PollView } from "./dashboard-api-contract.js";
import { createDashboardHarness } from "./dashboard-test-harness.js";

const AT = "2026-03-10T03:00:00.000Z";
const loops: PollActionLoop[] = [];
after(() => loops.forEach((l) => l.stop()));

/** Nhóm g-1 trong kho; daemon giả (vòng bình chọn chạy thật, "Zalo" giả nhớ các lệnh) */
async function setup() {
  const h = await createDashboardHarness();
  const db = h.nick("test").db;
  setMeta(db, "self_uid", "u-toi");
  upsertMessage(db, sampleMessage({ msgId: "1", threadId: "g-1", threadType: "group", senderId: "u-x", text: "chào", sentAt: AT }), { source: "live", receivedAt: AT });
  const calls: string[] = [];
  let poll: Record<string, unknown> | null = null;
  const loop = new PollActionLoop({
    db,
    log: createSilentLogger(),
    isReadOnly: () => false,
    isListenerConnected: () => true,
    zalo: {
      create: async (groupId, p) => {
        calls.push(`tạo ${groupId}: ${p.question}${p.expiresAt ? ` hạn ${p.expiresAt}` : ""}`);
        poll = { poll_id: 7001, creator: "u-toi", question: p.question, closed: false, options: p.options.map((content, i) => ({ option_id: i + 1, content, votes: 0, voted: false, voters: [] })) };
        return poll;
      },
      vote: async (_id, ids) => void calls.push(`chọn [${ids.join(",")}]`),
      addOptions: async () => undefined,
      lock: async () => {
        calls.push("khóa");
        poll!.closed = true;
      },
      share: async () => void calls.push("chia sẻ"),
      detail: async () => poll,
    },
  });
  loop.start();
  loops.push(loop);
  return { ...h, calls, cookie: await h.login() };
}

describe("làm bình chọn từ dashboard", () => {
  it("tạo (hạn theo giờ của kho), chia sẻ, khóa: trả chi tiết mới nhất; thiếu phương án thì báo lỗi, không gọi Zalo", async () => {
    const h = await setup();
    const post = (url: string, body: unknown = {}) => h.call(url, { ...h.json(body), cookie: h.cookie });
    const bad = await post("/api/polls", { threadId: "g-1", question: "Dê ăn cỏ gì?", options: ["Cỏ non"] });
    assert.equal(bad.status, 400);
    assert.deepEqual(h.calls, []);

    const body = { threadId: "g-1", question: "Dê ăn cỏ gì?", options: ["Cỏ non", "Cỏ voi"], allowMultiChoices: false, allowAddNewOption: false, hideVotePreview: false, isAnonymous: false, pin: false, endDate: "2099-01-01", endTime: "07:00" };
    const { poll: created, notice } = (await (await post("/api/polls", body)).json()) as CreatePollResponse;
    assert.equal(notice, null);
    assert.equal(created.pollId, "7001");
    assert.deepEqual(created.options.map((o) => o.content), ["Cỏ non", "Cỏ voi"]);
    assert.equal((await post("/api/polls/7001/share")).status, 200);
    const locked = (await (await post("/api/polls/7001/lock")).json()) as PollView;
    assert.equal(locked.closed, true);
    assert.deepEqual(h.calls, [`tạo g-1: Dê ăn cỏ gì? hạn ${new Date(Date.UTC(2099, 0, 1, 0)).toISOString()}`, "chia sẻ", "khóa"]);
  });

  it("nick Chỉ đọc: từ chối ngay", async () => {
    const h = await setup();
    h.state.readOnly.add("test");
    const r = await h.call("/api/polls/7001/vote", { ...h.json({ optionIds: [1] }), cookie: h.cookie });
    assert.equal(r.status, 400);
    assert.match(((await r.json()) as { error: string }).error, /Chỉ đọc/);
  });
});
