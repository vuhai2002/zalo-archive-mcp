import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEnv } from "../config/env-schema.js";
import { addPollOptionsTool, createPollTool, getPollTool, listPollsTool, lockPollTool, votePollTool } from "../mcp/poll-tool-handlers.js";
import { createSilentLogger } from "../shared/logger.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import type { CreatePollPayload } from "../storage/poll-request-store.js";
import { getKillSwitch, setKillSwitch } from "../storage/send-control-store.js";
import { setMeta } from "../storage/thread-directory-store.js";
import { createPollParams } from "../zalo/zca-create-poll-api.js";
import { PollActionLoop } from "./poll-action-loop.js";
import { createPollInGroup } from "./request-poll-action.js";

const env = parseEnv({ ARCHIVE_TIMEZONE: "Asia/Ho_Chi_Minh" });
const NOW = new Date("2026-03-10T03:00:00.000Z");

type Option = { option_id: number; content: string; votes: number; voted: boolean; voters: string[] };

/** Nhóm g-1 có trong kho; "Zalo" giả giữ một cuộc bình chọn và trả lỗi nếu `fail` có tên lệnh */
function setup(fail: Partial<Record<string, Error>> = {}) {
  const db = openArchiveDatabase(":memory:");
  const live = { source: "live" as const, receivedAt: NOW.toISOString() };
  upsertMessage(db, sampleMessage({ msgId: "1", threadId: "g-1", threadType: "group", senderId: "u-x", text: "chào" }), live);
  upsertMessage(db, sampleMessage({ msgId: "2", threadId: "u-lan", senderId: "u-lan", text: "chào" }), live);
  setMeta(db, "self_uid", "u-toi");
  setMeta(db, "daemon_session_state", "running");
  setMeta(db, "listener_heartbeat_at", NOW.toISOString());

  const calls: string[] = [];
  // Bảng tin nhóm giả: ghim tối đa 3 mục, ghim thêm thì Zalo bỏ mục cũ nhất
  const pins: Array<{ id: string; type: number; params: string }> = [];
  let poll: { poll_id: number; creator: string; question: string; options: Option[]; closed: boolean; allow_multi_choices: boolean } | null = null;
  const detail = () => structuredClone(poll);
  const guard = (name: string) => {
    if (fail[name]) throw fail[name];
  };
  const loop = new PollActionLoop({
    db,
    log: createSilentLogger(),
    isReadOnly: () => false,
    isListenerConnected: () => true,
    now: () => NOW,
    zalo: {
      create: async (groupId, p: CreatePollPayload) => {
        guard("create");
        calls.push(`tạo ${groupId}: ${p.question} [${p.options.join(" | ")}]${p.allowMultiChoices ? " nhiều" : ""}${p.pin ? " ghim" : ""}`);
        if (p.pin) pins.push({ id: "7001", type: 3, params: "{}" });
        if (pins.length > 3) pins.shift();
        const options = p.options.map((content, i) => ({ option_id: 10 + i, content, votes: 0, voted: false, voters: [] }));
        poll = { poll_id: 7001, creator: "u-toi", question: p.question, options, closed: false, allow_multi_choices: p.allowMultiChoices };
        return detail();
      },
      vote: async (pollId, ids) => {
        guard("vote");
        calls.push(`chọn ${pollId}: [${ids.join(",")}]`);
        for (const o of poll!.options) Object.assign(o, ids.includes(o.option_id) ? { voted: true, votes: 1, voters: ["u-toi"] } : { voted: false, votes: 0, voters: [] });
      },
      addOptions: async (pollId, p) => {
        calls.push(`thêm ${pollId}: [${p.options.join(" | ")}] giữ [${p.votedOptionIds.join(",")}]`);
        p.options.forEach((content, i) => poll!.options.push({ option_id: 50 + i, content, votes: 0, voted: false, voters: [] }));
      },
      lock: async (pollId) => {
        calls.push(`khóa ${pollId}`);
        poll!.closed = true;
      },
      share: async (pollId) => void calls.push(`chia sẻ ${pollId}`),
      detail: async () => detail(),
      pinnedTopics: async () => ({ pinLimit: 3, items: structuredClone(pins) }),
    },
  });
  // Nơi yêu cầu chờ bằng `sleep`: mỗi lần chờ cho daemon chạy một nhịp
  const ctx = { db, env, readOnly: false, now: () => NOW, sleep: () => loop.tick(), waitTimeoutMs: 5_000 };
  return { db, ctx, calls, pins };
}

const create = (ctx: ReturnType<typeof setup>["ctx"], o: Partial<Parameters<typeof createPollTool>[1]> = {}) =>
  createPollTool(ctx, { thread_id: "g-1", question: "Dê ăn cỏ gì?", options: ["Cỏ non", "Cỏ voi"], ...o });

describe("bình chọn nhóm qua MCP: tạo, xem, bình chọn, thêm phương án, khóa", () => {
  it("tạo bình chọn: daemon gọi Zalo, tool trả mã + phương án; list_polls / get_poll đọc lại được", async () => {
    const s = setup();
    const r = await create(s.ctx, { options: ["Cỏ non", " cỏ non ", "Cỏ voi"], allow_multiple_choices: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(s.calls, ["tạo g-1: Dê ăn cỏ gì? [Cỏ non | Cỏ voi] nhiều"]);
    assert.match(r.ok ? r.text : "", /poll_id=7001[\s\S]*\[option_id 10\] Cỏ non - 0 phiếu/);
    assert.match((getPollTool(s.ctx, { poll_id: "7001" }) as { text: string }).text, /chọn nhiều phương án/);
    assert.match((listPollsTool(s.ctx, { thread_id: "g-1" }) as { text: string }).text, /Dê ăn cỏ gì\?/);
  });

  it("bình chọn, thêm phương án (giữ lựa chọn cũ), khóa; khóa rồi thì không bình chọn được nữa", async () => {
    const s = setup();
    await create(s.ctx);
    assert.match(((await votePollTool(s.ctx, { poll_id: "7001", option_ids: [11] })) as { text: string }).text, /Cỏ voi - 1 phiếu \(người dùng đã chọn\): người dùng/);
    const added = (await addPollOptionsTool(s.ctx, { poll_id: "7001", options: ["Cỏ voi", "Lá mít"] })) as { text: string };
    assert.match(added.text, /Bỏ qua vì trùng phương án đã có: Cỏ voi$/);
    const locked = (await lockPollTool(s.ctx, { poll_id: "7001" })) as { text: string };
    assert.match(locked.text, /\(ĐÃ KHÓA, chọn một phương án;/);
    assert.deepEqual(s.calls.slice(1), ["chọn 7001: [11]", "thêm 7001: [Lá mít] giữ [11]", "khóa 7001"]);
    const late = await votePollTool(s.ctx, { poll_id: "7001", option_ids: [10] });
    assert.match(late.ok ? "" : late.error, /đã bị khóa/);
  });

  it("chặn trước khi gọi Zalo: nhóm 1-1, phương án trùng còn dưới 2, hạn đã qua, phương án lạ, chọn nhiều khi không cho", async () => {
    const s = setup();
    const err = async (p: Promise<{ ok: boolean; error?: string }>) => ((await p) as { error: string }).error;
    assert.match(await err(create(s.ctx, { thread_id: "u-lan" })), /chỉ tạo được trong nhóm/);
    assert.match(await err(create(s.ctx, { options: ["Cỏ", "cỏ"] })), /ít nhất 2/);
    assert.match(await err(create(s.ctx, { end_date: "2026-03-09", end_time: "08:00" })), /đã qua/);
    assert.equal(s.calls.length, 0);
    await create(s.ctx);
    assert.match(await err(votePollTool(s.ctx, { poll_id: "7001", option_ids: [99] })), /mã 99 không có/);
    assert.match(await err(votePollTool(s.ctx, { poll_id: "7001", option_ids: [10, 11] })), /chỉ cho chọn MỘT/);
    assert.match(await err(votePollTool(s.ctx, { poll_id: "123", option_ids: [10] })), /chưa thấy bình chọn 123/);
  });

  it("Zalo từ chối: trả lỗi nguyên văn, KHÔNG bật khóa khẩn cấp; khóa khẩn cấp đang bật thì daemon không làm", async () => {
    const s = setup({ create: new Error("Nhóm chỉ cho trưởng nhóm tạo bình chọn") });
    const r = await create(s.ctx);
    assert.match(r.ok ? "" : r.error, /Zalo không nhận: Nhóm chỉ cho trưởng nhóm/);
    assert.equal(getKillSwitch(s.db).killed, false);
    const k = setup();
    setKillSwitch(k.db, true, "thử");
    const blocked = await create(k.ctx);
    assert.match(blocked.ok ? "" : blocked.error, /Khóa khẩn cấp đang bật/);
    assert.equal(k.calls.length, 0);
  });

  it("tạo kèm ghim (ô Ghim của dashboard; MCP không ghim lúc tạo): còn chỗ thì không nhắc; đã đủ thì báo mục Zalo vừa bỏ ghim", async () => {
    const payload = { question: "Dê ăn cỏ gì?", options: ["Cỏ non", "Cỏ voi"], allowMultiChoices: false, allowAddNewOption: false, hideVotePreview: false, isAnonymous: false, expiresAt: null, pin: true };
    const s = setup();
    const ok = await createPollInGroup({ db: s.db, createdBy: "dashboard", waitMs: 5_000, now: () => NOW, sleep: s.ctx.sleep }, "g-1", payload);
    assert.equal(ok.ok && ok.notice, undefined);
    const full = setup();
    full.pins.push(
      { id: "n-1", type: 0, params: JSON.stringify({ title: "Dê con đi lạc" }) },
      { id: "m-1", type: 2, params: "không phải JSON" },
      { id: "n-2", type: 0, params: "{}" },
    );
    const r = await createPollInGroup({ db: full.db, createdBy: "dashboard", waitMs: 5_000, now: () => NOW, sleep: full.ctx.sleep }, "g-1", payload);
    assert.equal(r.ok && r.notice, 'Hội thoại chỉ ghim được tối đa 3 mục nên Zalo đã bỏ ghim ghi chú "Dê con đi lạc" để ghim bình chọn này.');
  });

  it("tham số Zalo: hạn là mốc giờ ms (0 = không hạn), ghim theo lựa chọn", () => {
    const base = { question: "Q", options: ["A", "B"], allowMultiChoices: false, allowAddNewOption: true, hideVotePreview: false, isAnonymous: true, pin: true };
    const p = createPollParams("g-1", { ...base, expiresAt: "2026-03-11T00:00:00.000Z" }, "may-1");
    assert.deepEqual([p.expired_time, p.pinAct, p.allow_add_new_option, p.is_anonymous, p.group_id], [Date.parse("2026-03-11T00:00:00.000Z"), 1, true, true, "g-1"]);
    assert.equal(createPollParams("g-1", { ...base, expiresAt: null }, "may-1").expired_time, 0);
  });
});
