import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { createDashboardHarness } from "./dashboard-test-harness.js";

const live = { source: "live" as const, receivedAt: "2026-03-10T07:00:00.000Z" };

describe("ô Tìm kiếm của dashboard tìm nguyên cụm như Zalo", () => {
  it("chỉ ra tin có cả câu liền nhau; tin có đủ từng chữ nhưng rải rác thì không ra", async () => {
    const h = await createDashboardHarness();
    const { db } = h.nick("test");
    const add = (msgId: string, text: string, hour: number) =>
      upsertMessage(db, sampleMessage({ msgId, cliMsgId: `c${msgId}`, text, sentAt: `2026-03-10T0${hour}:00:00.000Z` }), live);
    add("1", "Chiều nay dắt con dê qua đồi nhé", 1);
    add("2", "Con dê lạc lên núi, đồi trọc lốc, dắt về không nổi, qua tuần thử lại", 2);
    const cookie = await h.login();
    const found = async (q: string) => {
      const r = (await (await h.call(`/api/search?q=${encodeURIComponent(q)}`, { cookie })).json()) as { messages: Array<{ msgId: string }> };
      return r.messages.map((m) => m.msgId);
    };
    assert.deepEqual(await found("dắt con dê qua đồi"), ["1"]);
    assert.deepEqual(await found("DAT CON DE"), ["1"], "không dấu, không hoa thường vẫn ra");
    assert.deepEqual(await found("con dê"), ["2", "1"]);
    assert.deepEqual(await found("dắt con dê qua đ"), ["1"], "chữ cuối đang gõ dở vẫn ra, như Zalo");
  });
});
