import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { ZaloApiError } from "zca-js";
import { parseEnv } from "../config/env-schema.js";
import { createSilentLogger } from "../shared/logger.js";
import { removePathSync } from "../shared/remove-path-sync.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { MY_DOCUMENTS_META_KEY } from "../storage/my-documents-deletion-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import { listOutbox } from "../storage/outbox-store.js";
import { getKillSwitch } from "../storage/send-control-store.js";
import { replaceFriendDirectory, setMeta } from "../storage/thread-directory-store.js";
import type { ForwardPhotoRequest, ForwardPhotoResult } from "../zalo/zca-forward-photo-by-renew-link-api.js";
import { enqueueForward } from "./enqueue-forward-request.js";
import { OutboxSender } from "./outbox-sender-loop.js";

const env = parseEnv({});
const T0 = new Date("2026-03-10T03:00:00.000Z");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kho-chuyen-tiep-anh-"));
const mediaRoot = path.join(dataDir, "media");
after(() => removePathSync(dataDir, { recursive: true, force: true }));
const fetchFailed = (code: string) => new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });

/**
 * Kho có một tin ảnh (file đã tải về, dữ liệu gốc có link) rồi một tin chữ. `answer` quyết định Zalo trả gì cho lệnh chuyển tiếp
 * ảnh tới từng nơi (mặc định: thành công).
 */
function setup(answer?: (req: ForwardPhotoRequest, call: number) => ForwardPhotoResult | Error | undefined) {
  const db = openArchiveDatabase(":memory:");
  replaceFriendDirectory(db, [
    { threadId: "u-lan", name: "Lan" },
    { threadId: "u-binh", name: "Bình" },
    { threadId: "u-cat-do", name: "My Documents" },
  ]);
  setMeta(db, MY_DOCUMENTS_META_KEY, "u-cat-do");
  const content = { href: "https://f1.zdn.vn/a.jpg", thumb: "https://f1.zdn.vn/a-nho.jpg", params: JSON.stringify({ width: 640, height: 480, hd: "https://f1.zdn.vn/a-hd.jpg" }) };
  upsertMessage(
    db,
    sampleMessage({ msgId: "p1", msgType: "chat.photo", text: "", sentAt: "2026-03-09T01:00:00.000Z", rawJson: JSON.stringify({ content }), attachments: [{ kind: "photo", remoteUrl: content.href, fileName: null, declaredSize: null }] }),
    { source: "live", receivedAt: T0.toISOString() },
  );
  fs.mkdirSync(path.join(mediaRoot, "aa"), { recursive: true });
  fs.writeFileSync(path.join(mediaRoot, "aa", "anh-de-nui.jpg"), "x");
  db.prepare("UPDATE attachments SET status = 'done', local_path = 'aa/anh-de-nui.jpg' WHERE msg_id = 'p1'").run();
  upsertMessage(db, sampleMessage({ msgId: "s2", text: "Dê đen leo dốc", sentAt: "2026-03-09T01:01:00.000Z" }), { source: "live", receivedAt: T0.toISOString() });
  upsertMessage(db, sampleMessage({ msgId: "s4", threadId: "g-1", threadType: "group", senderId: "u-x", text: "y" }), { source: "live", receivedAt: T0.toISOString() });
  const idOf = (msgId: string) => (db.prepare("SELECT id FROM messages WHERE msg_id = ?").get(msgId) as { id: number }).id;

  const log: string[] = [];
  let calls = 0;
  let msg = 0;
  let clock = T0;
  const sender = new OutboxSender({
    db,
    env,
    log: createSilentLogger(),
    forwardPhoto: async (req) => {
      calls++;
      log.push(`chuyển tiếp ảnh ${req.threadId}${req.isMyDocuments ? " (cất đồ)" : ""}: ${req.photo.oriUrl}`);
      const a = answer?.(req, calls);
      if (a instanceof Error) throw a;
      return a ?? { sent: true, msgId: String(++msg + 500) };
    },
    forwardMany: async (req) => {
      log.push(`chuyển tiếp chữ ${req.threadType} [${req.threadIds.join(",")}]`);
      return new Map(req.threadIds.map((id) => [id, { ok: true, msgId: String(++msg + 600) }] as const));
    },
    sendFiles: async (item) => (log.push(`tải ảnh lên ${item.threadId}: ${item.files.map((f) => f.name).join(",")}`), { msgId: String(++msg + 800) }),
    sendText: async (threadId) => (log.push(`tin thường ${threadId}`), { msgId: String(++msg + 900) }),
    forwardText: async (threadId) => (log.push(`chuyển tiếp lẻ ${threadId}`), { msgId: String(++msg + 700) }),
    sleep: async () => {},
    isListenerConnected: () => true,
    isReadOnly: () => false,
    now: () => clock,
    random: () => 0,
  });
  const forward = (targets: string[], msgIds = ["p1"]) =>
    enqueueForward({ db, env, readOnly: false, now: () => clock }, { messageIds: msgIds.map(idOf), threadIds: targets, createdBy: "mcp", mediaDirs: { mediaRoot, dataDir } });
  const drain = async (maxTicks = 12) => {
    for (let i = 0; i < maxTicks; i++) {
      await sender.tick();
      clock = new Date(clock.getTime() + 3_000);
    }
  };
  const items = () => listOutbox(db, { limit: 50 }).reverse();
  const statusOf = (threadId: string) => items().filter((i) => i.threadId === threadId).map((i) => i.status);
  return { db, log, sender, forward, drain, items, statusOf, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)) };
}

describe("chuyển tiếp một ảnh: Zalo cấp link mới cho từng nơi, không tải ảnh lên lại", () => {
  it("lần lượt từng nơi (người, nhóm, My Documents), không tải ảnh lên; tin chữ sau ảnh chỉ đi khi ảnh đã tới mọi nơi", async () => {
    const s = setup();
    assert.equal(s.forward(["u-lan", "g-1", "u-cat-do"], ["p1", "s2"]).ok, true);
    await s.drain();
    assert.deepEqual(s.log, [
      "chuyển tiếp ảnh u-lan: https://f1.zdn.vn/a-hd.jpg",
      "chuyển tiếp ảnh g-1: https://f1.zdn.vn/a-hd.jpg",
      "chuyển tiếp ảnh u-cat-do (cất đồ): https://f1.zdn.vn/a-hd.jpg",
      "chuyển tiếp chữ user [u-lan,u-cat-do]",
      "chuyển tiếp chữ group [g-1]",
    ]);
    assert.ok(s.items().every((i) => i.status === "sent" && i.sentMsgId));
  });

  it("Zalo không cấp được link mới (link gốc hết hạn): nơi đó và các nơi còn lại tải ảnh từ kho lên, không hỏng, không khóa", async () => {
    const s = setup((_req, call) => (call === 2 ? { sent: false, reason: "Zalo không cấp link ảnh mới (mã 5)" } : undefined));
    s.forward(["u-lan", "u-binh", "g-1"]);
    await s.drain();
    assert.deepEqual(s.log, ["chuyển tiếp ảnh u-lan: https://f1.zdn.vn/a-hd.jpg", "chuyển tiếp ảnh u-binh: https://f1.zdn.vn/a-hd.jpg", "tải ảnh lên u-binh: photo-1.jpg", "tải ảnh lên g-1: photo-1.jpg"]);
    assert.ok(s.items().every((i) => i.status === "sent"));
    assert.equal(getKillSwitch(s.db).killed, false);
  });

  it("Zalo trả mã lỗi cho một nơi: chỉ nơi đó tải ảnh lên, nơi khác vẫn chuyển tiếp", async () => {
    const s = setup((req) => (req.threadId === "u-lan" ? new ZaloApiError("tham số sai", 112) : undefined));
    s.forward(["u-lan", "u-binh"]);
    await s.drain();
    assert.deepEqual(s.log, ["chuyển tiếp ảnh u-lan: https://f1.zdn.vn/a-hd.jpg", "chuyển tiếp ảnh u-binh: https://f1.zdn.vn/a-hd.jpg", "tải ảnh lên u-lan: photo-1.jpg"]);
    assert.deepEqual([s.statusOf("u-lan"), s.statusOf("u-binh")], [["sent"], ["sent"]]);
  });

  it("mạng chưa sẵn sàng giữa chừng: nơi đã gửi giữ nguyên, nơi chưa gửi trở về hàng đợi rồi gửi lại, không gửi trùng", async () => {
    const s = setup((_req, call) => (call === 2 ? fetchFailed("ENOTFOUND") : undefined));
    s.forward(["u-lan", "u-binh", "g-1"]);
    assert.ok((await s.sender.tick()) >= 10_000);
    assert.deepEqual([s.statusOf("u-lan"), s.statusOf("u-binh"), s.statusOf("g-1")], [["sent"], ["approved"], ["approved"]]);
    assert.equal(getKillSwitch(s.db).killed, false);
    s.advance(15_000);
    await s.drain();
    assert.deepEqual(s.log.filter((l) => l.includes("u-lan")).length, 1);
    assert.ok(s.items().every((i) => i.status === "sent"));
  });

  it("Zalo báo xong mà không có mã tin, hoặc lỗi không rõ đã tới chưa: hỏng + khóa, không tải ảnh lên gửi lại", async () => {
    const noId = setup(() => ({ sent: true, msgId: null }));
    noId.forward(["u-lan", "u-binh"]);
    await noId.drain();
    assert.deepEqual([noId.statusOf("u-lan"), noId.statusOf("u-binh")], [["failed"], ["approved"]]);
    assert.match(noId.items()[0]!.error ?? "", /không trả mã tin/);
    assert.equal(getKillSwitch(noId.db).killed, true);

    const unknown = setup(() => new Error("đứt giữa chừng"));
    unknown.forward(["u-lan"]);
    await unknown.drain();
    assert.deepEqual(unknown.statusOf("u-lan"), ["failed"]);
    assert.match(unknown.items()[0]!.error ?? "", /không rõ đã tới chưa/);
    assert.deepEqual(unknown.log, ["chuyển tiếp ảnh u-lan: https://f1.zdn.vn/a-hd.jpg"]);
  });
});
