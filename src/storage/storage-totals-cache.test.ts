import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sampleMessage } from "./archive-store-test-helpers.js";
import { upsertMessage } from "./message-write-store.js";
import { openArchiveDatabase } from "./open-archive-database.js";
import { storedMediaFiles, storedMediaKindTotals } from "./storage-browse-queries.js";
import { cachedUntilArchiveChanges } from "./storage-totals-cache.js";

const AT = "2026-03-10T07:00:00.000Z";

function kho() {
  const db = openArchiveDatabase(":memory:");
  const add = (msgId: string, kind: "photo" | "gif" | "video" | "file" | "voice", local: string, size: number) => {
    upsertMessage(
      db,
      sampleMessage({ msgId, cliMsgId: `c${msgId}`, attachments: [{ kind, remoteUrl: `https://f1.zdn.vn/${msgId}`, fileName: null, declaredSize: null }] }),
      { source: "live", receivedAt: AT },
    );
    db.prepare("UPDATE attachments SET status = 'done', local_path = ?, size_bytes = ? WHERE msg_id = ?").run(local, size, msgId);
  };
  return { db, add };
}

describe("Quản lý dữ liệu: đếm theo loại một lượt, nhớ tới khi kho đổi", () => {
  it("một lượt đếm ra đúng như đếm riêng từng tab (gif vào Ảnh, file dùng chung tính dung lượng một lần)", () => {
    const { db, add } = kho();
    add("1", "photo", "aa/a.jpg", 100);
    add("2", "gif", "bb/b.gif", 50);
    add("3", "video", "cc/c.mp4", 1000);
    add("4", "file", "dd/d.pdf", 300);
    add("5", "file", "dd/d.pdf", 300);
    add("6", "voice", "ee/e.aac", 20);
    const one = storedMediaKindTotals(db);
    const each = (["photo", "video", "file", "voice"] as const).map((tab) => {
      const r = storedMediaFiles(db, { tab, bigOnly: false, sort: "size", limit: 1, offset: 0 });
      return { kind: tab, files: r.total, bytes: r.totalBytes };
    });
    assert.deepEqual(one, each);
    assert.deepEqual(one.find((k) => k.kind === "file"), { kind: "file", files: 2, bytes: 300 });
  });

  it("kho chưa đổi thì dùng lại kết quả; tải xong file mới hay xóa file thì tính lại", () => {
    const { db, add } = kho();
    add("1", "photo", "aa/a.jpg", 100);
    let runs = 0;
    const get = () => cachedUntilArchiveChanges(db, "kinds", () => (runs++, storedMediaKindTotals(db)));
    get();
    get();
    assert.equal(runs, 1, "chưa đổi: không tính lại");
    add("2", "video", "cc/c.mp4", 1000);
    assert.equal(get().find((k) => k.kind === "video")?.files, 1);
    assert.equal(runs, 2);
    db.prepare("UPDATE attachments SET status = 'removed' WHERE msg_id = '2'").run();
    assert.equal(get().find((k) => k.kind === "video")?.files, 0, "xóa file: tính lại");
  });
});
