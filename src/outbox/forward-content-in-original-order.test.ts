import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { removePathSync } from "../shared/remove-path-sync.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import { collectForwardParts, type ForwardPart } from "./forward-content-in-original-order.js";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kho-thu-tu-goc-"));
const mediaRoot = path.join(dataDir, "media");
after(() => removePathSync(dataDir, { recursive: true, force: true }));

function setup() {
  const db = openArchiveDatabase(":memory:");
  let minute = 0;
  const at = () => new Date(Date.UTC(2026, 2, 10, 7, minute++)).toISOString();
  const text = (msgId: string, body: string) => upsertMessage(db, sampleMessage({ msgId, cliMsgId: `c${msgId}`, sentAt: at(), text: body }), { source: "live", receivedAt: at() });
  /** Ảnh: `album` = [mã chùm, vị trí trong chùm] */
  const photo = (msgId: string, o: { caption?: string; album?: [string, number] } = {}) => {
    const params = o.album ? JSON.stringify({ is_group_layout: 1, group_layout_id: o.album[0], id_in_group: o.album[1], total_item_in_group: 3 }) : "{}";
    upsertMessage(
      db,
      sampleMessage({
        msgId,
        cliMsgId: `c${msgId}`,
        sentAt: at(),
        msgType: "chat.photo",
        text: o.caption ?? "",
        rawJson: JSON.stringify({ content: { title: o.caption ?? "", params } }),
        attachments: [{ kind: "photo", remoteUrl: `https://f1.zdn.vn/${msgId}.jpg`, fileName: null, declaredSize: null }],
      }),
      { source: "live", receivedAt: at() },
    );
    const local = `ab/anh-${msgId}.jpg`;
    fs.mkdirSync(path.dirname(path.join(mediaRoot, local)), { recursive: true });
    fs.writeFileSync(path.join(mediaRoot, local), "x");
    db.prepare("UPDATE attachments SET status = 'done', local_path = ? WHERE msg_id = ?").run(local, msgId);
  };
  const idOf = (msgId: string) => (db.prepare("SELECT id FROM messages WHERE msg_id = ?").get(msgId) as { id: number }).id;
  const parts = (msgIds: string[]) => {
    const r = collectForwardParts(db, msgIds.map(idOf), { mediaRoot, dataDir });
    assert.ok("parts" in r, "error" in r ? r.error : "");
    return r.parts.map(partLabel);
  };
  return { text, photo, parts };
}

const partLabel = (p: ForwardPart) => (p.kind === "text" ? `chữ: ${p.text}` : `ảnh: ${p.files.map((f) => path.basename(f.path, ".jpg")).join(",")}`);

describe("chuyển tiếp nhiều tin: đúng thứ tự gốc", () => {
  it("chữ, ảnh, chữ: giữ nguyên thứ tự, chọn tin theo thứ tự nào cũng vậy", () => {
    const s = setup();
    s.text("1", "Dê ra khỏi chuồng");
    s.photo("2");
    s.text("3", "Dê về tới chuồng");
    assert.deepEqual(s.parts(["3", "1", "2"]), ["chữ: Dê ra khỏi chuồng", "ảnh: anh-2", "chữ: Dê về tới chuồng"]);
  });

  it("ảnh cùng một chùm gộp thành một phần theo vị trí trong chùm (tới lệch thứ tự); chú thích đi sau cả chùm", () => {
    const s = setup();
    s.photo("a3", { album: ["chum-de-1", 2] });
    s.photo("a1", { album: ["chum-de-1", 0], caption: "Ảnh đàn dê ăn cỏ" });
    s.text("t", "Gửi xem đàn dê");
    s.photo("a2", { album: ["chum-de-1", 1] });
    s.photo("b", {});
    assert.deepEqual(s.parts(["a1", "a2", "a3", "t", "b"]), ["ảnh: anh-a1,anh-a2,anh-a3", "chữ: Ảnh đàn dê ăn cỏ", "chữ: Gửi xem đàn dê", "ảnh: anh-b"]);
  });

  it("chú thích ảnh trùng y một tin chữ: chỉ gửi một lần, ở vị trí xuất hiện đầu tiên", () => {
    const s = setup();
    s.photo("p", { caption: "Lời mời chăn dê" });
    s.text("t", "Lời mời chăn dê");
    assert.deepEqual(s.parts(["p", "t"]), ["ảnh: anh-p", "chữ: Lời mời chăn dê"]);
  });
});
