import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isStaleWebBuild, mainBuildFromScriptSrcs } from "./web-build-freshness";

describe("tab đang chạy giao diện cũ", () => {
  it("lấy tên file JS chính trong các thẻ script; chạy bằng Vite dev (không có file build) thì không so", () => {
    assert.equal(mainBuildFromScriptSrcs(["http://127.0.0.1:3210/assets/index-AbC_12.js"]), "index-AbC_12.js");
    assert.equal(mainBuildFromScriptSrcs(["", "http://127.0.0.1:3210/assets/docx-preview-X1.js", "/assets/index-Q9.js?v=1"]), "index-Q9.js");
    assert.equal(mainBuildFromScriptSrcs(["http://localhost:5173/src/main.tsx", "/@vite/client"]), null);
  });

  it("khác tên với bản trên đĩa thì là bản cũ; thiếu một bên thì không coi là cũ (không tải lại bừa)", () => {
    assert.equal(isStaleWebBuild("index-A.js", "index-B.js"), true);
    assert.equal(isStaleWebBuild("index-A.js", "index-A.js"), false);
    assert.equal(isStaleWebBuild(null, "index-B.js"), false);
    assert.equal(isStaleWebBuild("index-A.js", null), false);
  });
});
