import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { removePathSync } from "../shared/remove-path-sync.js";
import { createWebBuildIdReader } from "./web-build-id.js";

const dist = fs.mkdtempSync(path.join(os.tmpdir(), "kho-web-build-"));
after(() => removePathSync(dist, { recursive: true, force: true }));

const page = (main: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="/assets/${main}"></script>` +
  `<link rel="stylesheet" href="/assets/index-Css1.css"></head><body><script>/* thử */</script></body></html>`;

describe("mã bản giao diện web trên đĩa", () => {
  it("chưa build thì null; có index.html thì là tên file JS chính; dựng lại (file đổi) thì đọc lại tên mới", () => {
    const read = createWebBuildIdReader(dist);
    assert.equal(read(), null);
    const file = path.join(dist, "index.html");
    fs.writeFileSync(file, page("index-Aa11.js"));
    assert.equal(read(), "index-Aa11.js");
    fs.writeFileSync(file, page("index-Bb22.js"));
    // Giờ sửa file đổi theo lần ghi; đặt hẳn giờ khác để không phụ thuộc độ phân giải giờ của ổ đĩa
    const later = new Date(Date.now() + 5_000);
    fs.utimesSync(file, later, later);
    assert.equal(read(), "index-Bb22.js");
  });
});
