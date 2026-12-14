import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEnv } from "../config/env-schema.js";
import { listPinsTool, pinTool, unpinTool } from "../mcp/pin-tool-handlers.js";
import { createSilentLogger } from "../shared/logger.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import { setKillSwitch } from "../storage/send-control-store.js";
import { setMeta } from "../storage/thread-directory-store.js";
import type { ToolResult } from "../mcp/tool-result.js";
import { PinActionLoop } from "./pin-action-loop.js";

const env = parseEnv({ ARCHIVE_TIMEZONE: "Asia/Ho_Chi_Minh" });
const NOW = new Date("2026-03-10T03:00:00.000Z");
type Topic = { id: string; type: number; params: string; createTime: number };

/**
 * Nhóm g-1 (tin #1 chữ của Lan, #2 ảnh, #3 dòng bình chọn 7001) và chat 1-1 với Lan (tin #4). "Zalo" giả giữ bảng tin từng
 * hội thoại: ghim tối đa 3 mục, ghim thêm thì bỏ mục cũ nhất; nhóm trả dạng `items`, 1-1 trả `data` là chuỗi JSON.
 */
function setup() {
  const db = openArchiveDatabase(":memory:");
  const live = { source: "live" as const, receivedAt: NOW.toISOString() };
  const msg = (o: Parameters<typeof sampleMessage>[0]) => upsertMessage(db, sampleMessage({ threadId: "g-1", threadType: "group", senderId: "u-lan", ...o }), live);
  msg({ msgId: "9001", cliMsgId: "c9001", text: "Hẹn họp lúc 9h nhé", rawJson: JSON.stringify({ content: "Hẹn họp lúc 9h nhé", uidFrom: "u-lan" }) });
  msg({ msgId: "9002", msgType: "chat.photo", text: "", rawJson: JSON.stringify({ content: { thumb: "https://f1.zdn.vn/a.jpg", description: "" } }) });
  msg({ msgId: "9003", msgType: "group.poll", text: "x", rawJson: JSON.stringify({ content: { action: "create", params: '{"pollId":7001,"question":"Q"}' } }) });
  upsertMessage(db, sampleMessage({ msgId: "9004", threadId: "u-lan", text: "Gửi em tài liệu" }), live);
  setMeta(db, "self_uid", "u-toi");
  setMeta(db, "daemon_session_state", "running");
  setMeta(db, "listener_heartbeat_at", NOW.toISOString());

  const boards: Record<string, Topic[]> = { "g-1": [], "u-lan": [] };
  const calls: string[] = [];
  let staleOnce = false;
  let ignorePins = false;
  let seq = 0;
  const add = (threadId: string, t: Omit<Topic, "createTime">) => {
    boards[threadId]!.push({ ...t, createTime: NOW.getTime() + seq++ });
    if (boards[threadId]!.length > 3) boards[threadId]!.shift();
  };
  const loop = new PinActionLoop({
    db,
    log: createSilentLogger(),
    isReadOnly: () => false,
    isListenerConnected: () => true,
    zalo: {
      list: async (threadId, isGroup) =>
        isGroup ? { items: structuredClone(boards[threadId]), pinLimit: 3, boardVersion: 5 } : { data: boards[threadId]!.map((t) => JSON.stringify(t)), version: 2 },
      pinMessage: async (threadId, _isGroup, params) => {
        calls.push(`ghim tin ${threadId}: ${params}`);
        if (ignorePins) return;
        add(threadId, { id: `t-${seq}`, type: 2, params });
      },
      unpin: async (threadId, _isGroup, t, version) => {
        if (staleOnce) {
          staleOnce = false;
          throw Object.assign(new Error("Phiên bản bảng tin đã cũ"), { code: 183 });
        }
        calls.push(`bỏ ghim ${threadId}: ${t.type}:${t.topicId} v${version}`);
        boards[threadId] = boards[threadId]!.filter((x) => x.id !== t.topicId);
      },
    },
  });
  const ctx = { db, env, readOnly: false, now: () => NOW, sleep: () => loop.tick(), waitTimeoutMs: 5_000 };
  return { db, ctx, calls, boards, add, makeStale: () => (staleOnce = true), ignorePins: () => (ignorePins = true) };
}

const text = (r: ToolResult) => (r.ok ? r.text : r.error);

describe("ghim trên Zalo qua MCP: xem, ghim tin, bỏ ghim", () => {
  it("ghim tin chữ trong nhóm: params nêu đúng tin; list_pins hiện số #N trong kho; ghim lại tin đang ghim thì không gọi Zalo", async () => {
    const s = setup();
    const r = await pinTool(s.ctx, { thread_id: "g-1", message_id: 1 });
    assert.match(text(r), /^Đã ghim tin\.\nĐang ghim trong .* \(1\/3 mục\):\n- \[pin_id t-0\] tin nhắn #1 của Lan: "Hẹn họp lúc 9h nhé"/);
    const params = JSON.parse(s.calls[0]!.replace("ghim tin g-1: ", "")) as Record<string, unknown>;
    assert.deepEqual(params, { client_msg_id: "c9001", global_msg_id: "9001", senderUid: "u-lan", senderName: "Lan", title: "Hẹn họp lúc 9h nhé", msg_type: 1 });
    assert.match(text(await pinTool(s.ctx, { thread_id: "g-1", message_id: 1 })), /Lưu ý: Tin này đang được ghim rồi\./);
    assert.equal(s.calls.length, 1);
  });

  it("đã đủ 3 mục: Zalo bỏ mục cũ nhất, kết quả ghi rõ mục bị bỏ; Zalo nhận lệnh mà không ghim thì báo lỗi", async () => {
    const s = setup();
    s.add("g-1", { id: "n-1", type: 0, params: JSON.stringify({ title: "Dê con đi lạc" }) });
    s.add("g-1", { id: "n-2", type: 0, params: "{}" });
    await pinTool(s.ctx, { thread_id: "g-1", message_id: 2 });
    const r = await pinTool(s.ctx, { thread_id: "g-1", message_id: 1 });
    assert.match(text(r), /Lưu ý: Hội thoại chỉ ghim được tối đa 3 mục nên Zalo đã bỏ ghim ghi chú "Dê con đi lạc" để ghim tin này\./);
    assert.match(text(r), /tin nhắn #2 của Lan: ảnh/);
    const quiet = setup();
    quiet.ignorePins();
    assert.match(text(await pinTool(quiet.ctx, { thread_id: "g-1", message_id: 1 })), /Zalo nhận lệnh nhưng không ghim tin này/);
  });

  it("chặn trước khi gọi Zalo: dòng bình chọn (kho chưa ghim được bình chọn có sẵn), tin của hội thoại khác", async () => {
    const s = setup();
    assert.match(text(await pinTool(s.ctx, { thread_id: "g-1", message_id: 3 })), /dòng bình chọn \(poll_id=7001\): kho chưa ghim được bình chọn có sẵn/);
    assert.match(text(await pinTool(s.ctx, { thread_id: "g-1", message_id: 4 })), /Không thấy tin #4/);
    assert.equal(s.calls.length, 0);
  });

  it("chat 1-1: ghim và xem được (bảng tin 1-1 trả chuỗi JSON); bỏ ghim thử lại khi Zalo báo bảng tin đã đổi", async () => {
    const s = setup();
    await pinTool(s.ctx, { thread_id: "u-lan", message_id: 4 });
    assert.match(text(await listPinsTool(s.ctx, { thread_id: "u-lan" })), /^Đang ghim trong .* \(1 mục\):\n- \[pin_id t-0\] tin nhắn #4 của Lan: "Gửi em tài liệu"/);
    s.makeStale();
    const r = await unpinTool(s.ctx, { thread_id: "u-lan", pin_id: "t-0" });
    assert.match(text(r), /^Đã bỏ ghim\.\n.* đang không ghim gì\.$/);
    assert.deepEqual(s.calls.slice(1), ["bỏ ghim u-lan: 2:t-0 v2"]);
    assert.match(text(await unpinTool(s.ctx, { thread_id: "u-lan", pin_id: "t-0" })), /không còn trong danh sách ghim/);
  });

  it("khóa khẩn cấp chặn ghim / bỏ ghim nhưng vẫn xem được danh sách", async () => {
    const s = setup();
    setKillSwitch(s.db, true, "thử");
    assert.match(text(await pinTool(s.ctx, { thread_id: "g-1", message_id: 1 })), /Khóa khẩn cấp đang bật/);
    assert.match(text(await listPinsTool(s.ctx, { thread_id: "g-1" })), /đang không ghim gì/);
    assert.equal(s.calls.length, 0);
  });
});
