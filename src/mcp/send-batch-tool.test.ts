import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { parseEnv } from "../config/env-schema.js";
import { removePathSync } from "../shared/remove-path-sync.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import { listOutbox } from "../storage/outbox-store.js";
import { sendBatchTool } from "./send-batch-tool-handler.js";

const NOW = new Date("2026-03-10T03:00:00.000Z");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-lo-chuoi-tin-"));
after(() => removePathSync(root, { recursive: true, force: true }));

function setup() {
  const dataDir = path.join(root, `data-${Math.random().toString(36).slice(2)}`);
  const mediaRoot = path.join(dataDir, "accounts", "1", "media");
  fs.mkdirSync(mediaRoot, { recursive: true });
  const poster = path.join(root, "thu-moi-mau.png");
  fs.writeFileSync(poster, "png");
  const db = openArchiveDatabase(":memory:");
  for (const id of ["u-lan", "u-binh"]) upsertMessage(db, sampleMessage({ msgId: id, threadId: id, senderId: id }), { source: "live", receivedAt: NOW.toISOString() });
  const outboxFilesDir = path.join(dataDir, "accounts", "1", "outbox-files");
  const ctx = { db, env: parseEnv({ DATA_DIR: dataDir }), readOnly: false, now: () => NOW, mediaRoot, outboxFilesDir };
  return { db, ctx, poster, outboxFilesDir };
}

describe("MCP send_batch: chuỗi tin cho từng người, kèm ảnh / file", () => {
  it("mỗi người: ảnh, tin chung, tin gọi tên - đúng thứ tự; file ngoài kho chép MỘT lần cho cả lô", () => {
    const { db, ctx, poster, outboxFilesDir } = setup();
    const chain = (name: string) => [{ file_paths: [poster] }, { text: "Mời đi chăn dê sườn đồi" }, { text: `**${name}** nhớ đến sớm nhé` }];
    const r = sendBatchTool(ctx, { items: [{ thread_id: "u-lan", messages: chain("Lan") }, { thread_id: "u-binh", messages: chain("Bình") }] });
    assert.equal(r.ok, true, JSON.stringify(r));
    const items = listOutbox(db, { limit: 10 }).reverse();
    assert.deepEqual(
      items.map((i) => [i.threadId, i.partNo, i.mode, i.files.length, i.text, i.styles.length]),
      [
        ["u-lan", 1, "batch", 1, "", 0],
        ["u-lan", 2, "batch", 0, "Mời đi chăn dê sườn đồi", 0],
        ["u-lan", 3, "batch", 0, "Lan nhớ đến sớm nhé", 1],
        ["u-binh", 1, "batch", 1, "", 0],
        ["u-binh", 2, "batch", 0, "Mời đi chăn dê sườn đồi", 0],
        ["u-binh", 3, "batch", 0, "Bình nhớ đến sớm nhé", 1],
      ],
    );
    const copies = new Set(items.flatMap((i) => i.files.map((f) => f.path)));
    assert.equal(copies.size, 1, "một bản chép dùng chung");
    assert.ok([...copies][0]!.startsWith(outboxFilesDir));
    assert.equal(items[0]!.files[0]!.name, "thu-moi-mau.png");
    assert.equal(fs.readdirSync(outboxFilesDir).length, 1);
  });

  it("text HOẶC messages; lô bị từ chối thì xóa bản chép vừa tạo", () => {
    const { ctx, poster, outboxFilesDir } = setup();
    const both = sendBatchTool(ctx, { items: [{ thread_id: "u-lan", text: "a", messages: [{ text: "b" }] }] });
    assert.equal(both.ok, false);
    const same = [{ file_paths: [poster] }, { text: "Dê xám ngủ gốc me" }];
    const r = sendBatchTool(ctx, { items: [{ thread_id: "u-lan", messages: same }, { thread_id: "u-binh", messages: same }] });
    assert.equal(r.ok, false);
    assert.deepEqual(fs.existsSync(outboxFilesDir) ? fs.readdirSync(outboxFilesDir) : [], []);
  });
});
