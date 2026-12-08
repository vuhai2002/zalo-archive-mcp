import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEnv } from "../config/env-schema.js";
import { listOutbox } from "../storage/outbox-store.js";
import { enqueueBatch, MAX_BATCH_PARTS } from "./enqueue-batch-request.js";
import { setupOutboxSender } from "./outbox-sender-test-setup.js";

const env = parseEnv({});
const file = (name: string) => ({ path: `C:/kho/${name}`, name, size: 100, kind: "image" as const });

describe("lô: mỗi người một chuỗi tin, gửi hết người này mới tới người kế tiếp", () => {
  it("các tin của một người đi liền (cách vài giây); giữa hai người chờ nhịp lô; phần sau không vượt phần trước", async () => {
    const s = setupOutboxSender();
    const r = enqueueBatch(
      { db: s.db, env, readOnly: false },
      {
        items: [
          { threadId: "u-lan", parts: [{ text: "Chào Lan" }, { text: "Hẹn Lan 9h" }] },
          { threadId: "u-binh", parts: [{ text: "Chào Bình" }, { text: "Hẹn Bình 10h" }] },
        ],
        when: "now",
        createdBy: "mcp",
      },
    );
    assert.equal(r.ok, true);
    assert.deepEqual(listOutbox(s.db, { limit: 10 }).reverse().map((i) => [i.threadId, i.partNo]), [
      ["u-lan", 1],
      ["u-lan", 2],
      ["u-binh", 1],
      ["u-binh", 2],
    ]);

    await s.sender.tick(); // Lan 1
    s.advance(3_000);
    await s.sender.tick(); // Lan 2: chỉ chờ vài giây
    assert.deepEqual(s.sent.map((x) => x[1]), ["Chào Lan", "Hẹn Lan 9h"]);
    s.advance(3_000);
    for (let i = 0; i < 4; i++) await s.sender.tick(); // Bình 1 chờ nhịp lô (45 giây); Bình 2 không được chen lên trước
    assert.equal(s.sent.length, 2);
    s.advance(45_000);
    await s.sender.tick();
    s.advance(3_000);
    await s.sender.tick();
    assert.deepEqual(s.sent.map((x) => x[1]), ["Chào Lan", "Hẹn Lan 9h", "Chào Bình", "Hẹn Bình 10h"]);
  });

  it("kiểm tra: tin chỉ có ảnh được, tin rỗng không; quá số tin; nội dung cả chuỗi giống hệt nhau cho nhiều người thì từ chối", () => {
    const s = setupOutboxSender();
    const ctx = { db: s.db, env, readOnly: false };
    const batch = (items: Array<{ threadId: string; parts: Array<{ text: string; files?: ReturnType<typeof file>[] }> }>) =>
      enqueueBatch(ctx, { items, when: "now", createdBy: "mcp" });
    const err = (r: ReturnType<typeof batch>) => (r.ok ? "" : r.error);
    assert.equal(batch([{ threadId: "u-lan", parts: [{ text: "", files: [file("thu-moi.jpg")] }, { text: "Chào Lan" }] }]).ok, true);
    assert.match(err(batch([{ threadId: "u-lan", parts: [{ text: "  " }] }])), /tin thứ 1: Nội dung tin trống/);
    assert.match(err(batch([{ threadId: "u-lan", parts: Array.from({ length: MAX_BATCH_PARTS + 1 }, (_, i) => ({ text: `tin ${i}` })) }])), /tối đa 10 tin/);
    const same = [{ text: "", files: [file("thu-moi.jpg")] }, { text: "Mời đi chăn dê sườn đồi" }];
    assert.match(err(batch([{ threadId: "u-lan", parts: same }, { threadId: "u-binh", parts: same }])), /nội dung RIÊNG/);
    const own = (name: string) => [{ text: "", files: [file("thu-moi.jpg")] }, { text: `Mời ${name} đi chăn dê sườn đồi` }];
    assert.equal(batch([{ threadId: "u-lan", parts: own("Lan") }, { threadId: "u-binh", parts: own("Bình") }]).ok, true);
  });
});
