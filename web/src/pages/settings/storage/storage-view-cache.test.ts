import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clearStorageViewCache, readStorageView, samePageStart, writeStorageView } from "./storage-view-cache";

const id = (x: { id: number }) => x.id;

describe("bộ nhớ tạm của Quản lý dữ liệu", () => {
  it("trang đầu hỏi lại giống phần đầu đang hiện (cùng tổng, cùng thứ tự) thì giữ các trang đã tải", () => {
    const shown = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    assert.equal(samePageStart(shown, { items: [{ id: 1 }, { id: 2 }], total: 4 }, 4, id), true);
    assert.equal(samePageStart(shown, { items: [{ id: 2 }, { id: 1 }], total: 4 }, 4, id), false, "đổi thứ tự");
    assert.equal(samePageStart(shown, { items: [{ id: 1 }, { id: 2 }], total: 5 }, 4, id), false, "có file mới");
  });

  it("nhớ / đọc theo khóa; xóa file xong thì xóa hết", () => {
    writeStorageView("nick-1|overview", { n: 1 });
    assert.deepEqual(readStorageView("nick-1|overview"), { n: 1 });
    assert.equal(readStorageView("nick-2|overview"), undefined, "nick khác không lẫn");
    clearStorageViewCache();
    assert.equal(readStorageView("nick-1|overview"), undefined);
  });
});
