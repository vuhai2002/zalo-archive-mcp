import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { parseEnv } from "../config/env-schema.js";
import { createSilentLogger } from "../shared/logger.js";
import { removePathSync } from "../shared/remove-path-sync.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import { listOutbox } from "../storage/outbox-store.js";
import { enqueueForward, MAX_FORWARD_MESSAGES } from "./enqueue-forward-request.js";
import { OutboxSender } from "./outbox-sender-loop.js";

const env = parseEnv({});
const NOW = new Date("2026-03-10T07:00:00.000Z");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kho-chuyen-tiep-"));
const mediaRoot = path.join(dataDir, "media");
after(() => removePathSync(dataDir, { recursive: true, force: true }));

const TITLE = "Thư mời xem cò mẫu\nLời dặn: đem trà";
/** Định dạng gốc như Zalo gửi: có mã lạ, đoạn rỗng, màu ngoài 4 màu của thanh định dạng */
const RTF = [
  { start: 0, len: 18, st: "f_18,b,c_db342e" },
  { start: 19, len: 8, st: "b,zz_1" },
  { start: 27, len: 0, st: "b" },
  { start: 28, len: 7, st: "c_123abc" },
];

function setup() {
  const db = openArchiveDatabase(":memory:");
  let sent = 0;
  const add = (msgId: string, o: Parameters<typeof sampleMessage>[0]) => {
    sent += 1;
    upsertMessage(db, sampleMessage({ msgId, cliMsgId: `c${msgId}`, sentAt: new Date(NOW.getTime() + sent * 60_000).toISOString(), ...o }), {
      source: "live",
      receivedAt: NOW.toISOString(),
    });
  };
  const media = (msgId: string, msgType: string, kind: "photo" | "video" | "file" | "voice", local: string | null, title = "") => {
    add(msgId, { msgType, text: title, rawJson: JSON.stringify({ content: { title } }), attachments: [{ kind, remoteUrl: `https://f1.zdn.vn/${msgId}`, fileName: null, declaredSize: null }] });
    if (!local) return;
    fs.mkdirSync(path.dirname(path.join(mediaRoot, local)), { recursive: true });
    fs.writeFileSync(path.join(mediaRoot, local), "x");
    db.prepare("UPDATE attachments SET status = 'done', local_path = ? WHERE msg_id = ?").run(local, msgId);
  };
  media("1", "chat.photo", "photo", "aa/anh-thu-nghiem.jpg", TITLE);
  add("2", { text: TITLE, rawJson: JSON.stringify({ content: { title: TITLE, action: "rtf", params: JSON.stringify({ styles: RTF }) } }) });
  media("3", "share.file", "file", "bb/ho-so-thu-nghiem.mp4");
  media("4", "chat.voice", "voice", "cc/thoai.aac");
  media("5", "chat.photo", "photo", null);
  add("6", { threadId: "g-1", threadType: "group", senderId: "u-x", text: "chào nhóm" });
  const idOf = (msgId: string) => (db.prepare("SELECT id FROM messages WHERE msg_id = ?").get(msgId) as { id: number }).id;
  const ctx = { db, env, readOnly: false, now: () => NOW };
  const fwd = (msgIds: string[], o: { note?: string; noteStyles?: unknown; dirs?: boolean } = {}) =>
    enqueueForward(ctx, {
      messageIds: msgIds.map(idOf),
      threadIds: ["u-lan", "g-1"],
      note: o.note,
      noteStyles: o.noteStyles,
      createdBy: "mcp",
      mediaDirs: o.dirs === false ? undefined : { mediaRoot, dataDir },
    });
  return { db, idOf, fwd };
}

describe("chuyển tiếp giữ nguyên định dạng và ảnh / file của tin gốc", () => {
  it("tin chữ có định dạng: giữ mã gốc (cả màu riêng), bỏ mã lạ và đoạn rỗng; daemon gửi như tin thường kèm định dạng, tới mọi nơi trong một lượt", async () => {
    const s = setup();
    assert.equal(s.fwd(["2"]).ok, true);
    const items = listOutbox(s.db, { limit: 10 }).reverse();
    assert.deepEqual(items.map((i) => [i.threadId, i.text, i.forwardOf]), [
      ["u-lan", TITLE, s.idOf("2")],
      ["g-1", TITLE, s.idOf("2")],
    ]);
    assert.deepEqual(items[0]!.styles, [
      { start: 0, len: 18, st: "f_18,b,c_db342e" },
      { start: 19, len: 8, st: "b" },
      { start: 28, len: 7, st: "c_123abc" },
    ]);

    const calls: string[] = [];
    const sender = new OutboxSender({
      db: s.db,
      env,
      log: createSilentLogger(),
      sendText: async (threadId, _t, _text, _m, _r, styles) => (calls.push(`gửi ${threadId} kèm ${styles.length} định dạng`), { msgId: "901" }),
      forwardText: async (threadId) => (calls.push(`chuyển tiếp ${threadId}`), { msgId: "900" }),
      sleep: async () => {},
      isListenerConnected: () => true,
      isReadOnly: () => false,
      now: () => NOW,
      random: () => 0,
    });
    await sender.tick();
    assert.deepEqual(calls, ["gửi u-lan kèm 3 định dạng", "gửi g-1 kèm 3 định dạng"]);
  });

  it("nhiều tin: đúng thứ tự gốc, mỗi tin một phần (file gửi dạng file vẫn là thẻ file, chú thích trùng chỉ một lần), rồi lời nhắn", () => {
    const s = setup();
    const r = s.fwd(["2", "3", "1"], { note: " Nhờ cả nhà đọc thử ", noteStyles: [{ start: 1, len: 3, st: "b" }] });
    assert.equal(r.ok, true);
    const items = listOutbox(s.db, { limit: 10 }).reverse().filter((i) => i.threadId === "u-lan");
    assert.deepEqual(
      items.map((i) => [i.files.map((f) => `${f.kind}:${path.basename(f.path)}`), i.text, i.styles.length]),
      [
        [["image:anh-thu-nghiem.jpg"], "", 0],
        [[], TITLE, 3],
        [["file:ho-so-thu-nghiem.mp4"], "", 0],
        [[], "Nhờ cả nhà đọc thử", 1],
      ],
    );
    assert.equal(items[0]!.forwardOf, s.idOf("1"));
    assert.equal(items[1]!.forwardOf, s.idOf("2"), "chú thích ảnh trùng chữ: lấy bản có định dạng");
    assert.equal(items[2]!.forwardOf, s.idOf("3"));
    assert.deepEqual(items.map((i) => i.partNo), [1, 2, 3, 4]);
    assert.deepEqual(items[3]!.styles, [{ start: 0, len: 3, st: "b" }]);
  });

  it("từ chối, không tạo mục nào: tin thoại, ảnh chưa tải về kho, quá nhiều tin, Chia sẻ của dashboard với ảnh", () => {
    const s = setup();
    const err = (r: ReturnType<typeof s.fwd>) => (r.ok ? "" : r.error);
    assert.match(err(s.fwd(["2", "4"])), /không chuyển tiếp được.*tin thoại/);
    assert.match(err(s.fwd(["5"])), /chưa tải về kho/);
    assert.match(err(s.fwd(["1"], { dirs: false })), /chỉ chuyển tiếp được tin chữ và link/);
    const many = enqueueForward({ db: s.db, env, readOnly: false }, { messageIds: Array.from({ length: MAX_FORWARD_MESSAGES + 1 }, (_, i) => i + 1), threadIds: ["u-lan"], createdBy: "mcp" });
    assert.match(err(many), /tối đa 20 tin/);
    assert.equal(listOutbox(s.db, { limit: 10 }).length, 0);
  });
});
