import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEnv } from "../config/env-schema.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import { listOutbox } from "../storage/outbox-store.js";
import { setKillSwitch } from "../storage/send-control-store.js";
import { setMeta } from "../storage/thread-directory-store.js";
import { forwardMessageTool } from "./forward-message-tool.js";

const env = parseEnv({});
const NOW = new Date("2026-03-10T07:00:00.000Z");
const TITLE = "Thư mời xem cò mẫu";
const RTF = JSON.stringify({ styles: [{ start: 0, len: 7, st: "b,c_db342e" }] });

function setup(daemonRunning = true) {
  const db = openArchiveDatabase(":memory:");
  const live = { source: "live" as const, receivedAt: NOW.toISOString() };
  upsertMessage(db, sampleMessage({ msgId: "1", text: TITLE, rawJson: JSON.stringify({ content: { title: TITLE, action: "rtf", params: RTF } }) }), live);
  upsertMessage(db, sampleMessage({ msgId: "2", threadId: "g-1", threadType: "group", senderId: "u-x", text: "chào nhóm" }), live);
  if (daemonRunning) {
    setMeta(db, "daemon_session_state", "running");
    setMeta(db, "listener_heartbeat_at", NOW.toISOString());
  }
  const id = (db.prepare("SELECT id FROM messages WHERE msg_id = '1'").get() as { id: number }).id;
  return { db, id, ctx: { db, env, readOnly: false, now: () => NOW } };
}

describe("forward_message (MCP)", () => {
  it("xếp chuyển tiếp giữ định dạng gốc + lời nhắn viết kiểu markdown; báo thứ tự gửi của mỗi nơi", () => {
    const s = setup();
    const r = forwardMessageTool(s.ctx, { message_ids: [s.id], thread_ids: ["u-lan", "g-1"], note: "Nhờ **cả nhà** đọc thử" });
    assert.ok(r.ok, r.ok ? "" : r.error);
    assert.match(r.text, /tới 2 hội thoại.*chữ 18 ký tự, giữ định dạng gốc; lời nhắn/);
    const items = listOutbox(s.db, { limit: 10 }).reverse();
    assert.deepEqual(items.map((i) => [i.threadId, i.text, i.styles, i.createdBy]), [
      ["u-lan", TITLE, [{ start: 0, len: 7, st: "b,c_db342e" }], "mcp"],
      ["u-lan", "Nhờ cả nhà đọc thử", [{ start: 4, len: 6, st: "b" }], "mcp"],
      ["g-1", TITLE, [{ start: 0, len: 7, st: "b,c_db342e" }], "mcp"],
      ["g-1", "Nhờ cả nhà đọc thử", [{ start: 4, len: 6, st: "b" }], "mcp"],
    ]);
  });

  it("không xếp gì khi: daemon không chạy, đang khóa gửi, nick Chỉ đọc", () => {
    const off = setup(false);
    const e = (r: ReturnType<typeof forwardMessageTool>) => (r.ok ? "" : r.error);
    assert.match(e(forwardMessageTool(off.ctx, { message_ids: [off.id], thread_ids: ["u-lan"] })), /Chưa chuyển tiếp được/);
    const s = setup();
    setKillSwitch(s.db, true, "lỗi gửi trước");
    assert.match(e(forwardMessageTool(s.ctx, { message_ids: [s.id], thread_ids: ["u-lan"] })), /KHÓA/);
    assert.match(e(forwardMessageTool({ ...s.ctx, readOnly: true }, { message_ids: [s.id], thread_ids: ["u-lan"] })), /Chỉ đọc/);
    assert.equal(listOutbox(s.db, { limit: 5 }).length + listOutbox(off.db, { limit: 5 }).length, 0);
  });
});
