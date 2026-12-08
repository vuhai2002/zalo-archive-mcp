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
  const add = (msgId: string, msgType: string, content: Record<string, unknown>): number => {
    upsertMessage(db, sampleMessage({ msgId, msgType, text: "", rawJson: JSON.stringify({ content }) }), { source: "live", receivedAt: "2026-03-10T07:00:00.000Z" });
    return (db.prepare("SELECT id FROM messages WHERE msg_id = ?").get(msgId) as { id: number }).id;
  };
  const params = JSON.stringify({ width: 640, height: 480, hd: "https://f1.zdn.vn/a-hd.jpg", hdSize: "2000" });
  const photoId = add("p1", "chat.photo", { href: "https://f1.zdn.vn/a.jpg", thumb: "https://f1.zdn.vn/a-nho.jpg", params });

  it("chữ trơn: loại 1, { message }; chữ có định dạng / nhắc tên / trả lời: gửi kiểu thường", () => {
    assert.deepEqual(zaloForwardContentOf(db, item({ text: "Dê con kêu be be" })), { kind: "many", msgType: "1", msgInfo: { message: "Dê con kêu be be" } });
    assert.equal(zaloForwardContentOf(db, item({ text: "x", styles: [{ start: 0, len: 1, st: "b" }] })), null);
    assert.equal(zaloForwardContentOf(db, item({ text: "@Lan", mentions: [{ uid: "u-lan", pos: 0, len: 4 }] })), null);
    assert.equal(zaloForwardContentOf(db, item({ text: "  " })), null);
  });

  it("một ảnh lẻ: link + kích thước của tin gốc, link chính là bản HD; không có bản HD thì dùng link thường", () => {
    assert.deepEqual(zaloForwardContentOf(db, item({ files: [photoFile], forwardOf: photoId })), {
      kind: "photo",
      photo: { oriUrl: "https://f1.zdn.vn/a-hd.jpg", thumbUrl: "https://f1.zdn.vn/a-nho.jpg", hdUrl: "https://f1.zdn.vn/a-hd.jpg", width: 640, height: 480, hdSize: 2000 },
    });
    const plainId = add("p2", "chat.photo", { href: "https://f1.zdn.vn/b.jpg", params: JSON.stringify({ width: 100, height: 50 }) });
    assert.deepEqual(zaloForwardContentOf(db, item({ files: [photoFile], forwardOf: plainId })), {
      kind: "photo",
      photo: { oriUrl: "https://f1.zdn.vn/b.jpg", thumbUrl: "https://f1.zdn.vn/b.jpg", hdUrl: "", width: 100, height: 50, hdSize: null },
    });
  });

  it("gửi kiểu thường: chùm nhiều ảnh, ảnh kèm chữ, video / file, ảnh thiếu link hay kích thước, dữ liệu gốc hỏng", () => {
    assert.equal(zaloForwardContentOf(db, item({ files: [photoFile, photoFile], forwardOf: photoId })), null);
    assert.equal(zaloForwardContentOf(db, item({ files: [photoFile], forwardOf: photoId, text: "Dê con kêu be be" })), null);
    assert.equal(zaloForwardContentOf(db, item({ files: [photoFile], forwardOf: null })), null);
    const videoId = add("v1", "chat.video.msg", { href: "https://f1.zdn.vn/v.mp4", thumb: "https://f1.zdn.vn/v.jpg", params });
    assert.equal(zaloForwardContentOf(db, item({ files: [photoFile], forwardOf: videoId })), null);
    const noSizeId = add("p3", "chat.photo", { href: "https://f1.zdn.vn/c.jpg", params: "{}" });
    assert.equal(zaloForwardContentOf(db, item({ files: [photoFile], forwardOf: noSizeId })), null);
    const noLinkId = add("p4", "chat.photo", { href: "c.jpg", params });
    assert.equal(zaloForwardContentOf(db, item({ files: [photoFile], forwardOf: noLinkId })), null);
    const brokenId = add("p5", "chat.photo", { href: "https://f1.zdn.vn/d.jpg", params: "{hỏng" });
    assert.equal(zaloForwardContentOf(db, item({ files: [photoFile], forwardOf: brokenId })), null);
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
