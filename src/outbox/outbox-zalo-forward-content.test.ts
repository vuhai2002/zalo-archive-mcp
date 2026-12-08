import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import type { OutboxItem } from "../storage/outbox-store.js";
import { matchForwardResults } from "../zalo/zca-forward-to-many-api.js";
import { zaloForwardContentOf } from "./outbox-zalo-forward-content.js";

const item = (o: Partial<OutboxItem>): OutboxItem =>
  ({ text: "", files: [], styles: [], mentions: [], replyTo: null, forwardOf: null, ...o }) as OutboxItem;
const photoFile = { path: "C:/kho/a.jpg", name: "a.jpg", size: 1, kind: "image" as const };

describe("nội dung gửi bằng API chuyển tiếp của Zalo", () => {
  const db = openArchiveDatabase(":memory:");
  const params = JSON.stringify({ width: 640, height: 480, is_group_layout: 1, group_layout_id: "chum-de-1", id_in_group: 0, total_item_in_group: 2 });
  upsertMessage(db, sampleMessage({ msgId: "p1", msgType: "chat.photo", text: "", rawJson: JSON.stringify({ content: { href: "https://f1.zdn.vn/a.jpg", params } }) }), {
    source: "live",
    receivedAt: "2026-03-10T07:00:00.000Z",
  });
  const photoId = (db.prepare("SELECT id FROM messages WHERE msg_id = 'p1'").get() as { id: number }).id;

  it("chữ trơn: loại 1, { message }; chữ có định dạng / nhắc tên / trả lời: gửi kiểu thường", () => {
    assert.deepEqual(zaloForwardContentOf(db, item({ text: "Dê con kêu be be" })), { msgType: "1", msgInfo: { message: "Dê con kêu be be" } });
    assert.equal(zaloForwardContentOf(db, item({ text: "x", styles: [{ start: 0, len: 1, st: "b" }] })), null);
    assert.equal(zaloForwardContentOf(db, item({ text: "@Lan", mentions: [{ uid: "u-lan", pos: 0, len: 4 }] })), null);
    assert.equal(zaloForwardContentOf(db, item({ text: "  " })), null);
  });

  it("ảnh: đang tắt thì gửi kiểu thường; bật thì loại 32, dữ liệu tin gốc, bỏ thông tin chùm; chùm nhiều ảnh luôn kiểu thường", () => {
    const one = item({ files: [photoFile], forwardOf: photoId });
    assert.equal(zaloForwardContentOf(db, one), null);
    const c = zaloForwardContentOf(db, one, true);
    assert.equal(c?.msgType, "32");
    assert.equal(c?.msgInfo.href, "https://f1.zdn.vn/a.jpg");
    assert.deepEqual(JSON.parse(String(c?.msgInfo.params)), { width: 640, height: 480 });
    assert.equal(zaloForwardContentOf(db, item({ files: [photoFile, photoFile], forwardOf: photoId }), true), null);
  });
});

describe("ghép câu trả lời của Zalo với từng nơi", () => {
  it("theo mã phía máy: thành công kèm mã tin, từ chối kèm mã lỗi, không nhắc tới thì để trống", () => {
    const r = matchForwardResults(["u-a", "u-b", "u-c"], ["11", "12", "13"], {
      success: [{ clientId: "11", msgId: 900 }],
      fail: [{ clientId: "12", error_code: 114 }],
    });
    assert.deepEqual([...r], [
      ["u-a", { ok: true, msgId: "900" }],
      ["u-b", { ok: false, code: "114" }],
    ]);
  });

  it("một nơi duy nhất, Zalo trả đúng một kết quả không kèm mã phía máy: vẫn nhận", () => {
    assert.deepEqual([...matchForwardResults(["u-a"], ["11"], { success: [{ msgId: "900" }], fail: [] })], [["u-a", { ok: true, msgId: "900" }]]);
    assert.equal(matchForwardResults(["u-a", "u-b"], ["11", "12"], { success: [{ msgId: "900" }] }).size, 0);
  });
});
