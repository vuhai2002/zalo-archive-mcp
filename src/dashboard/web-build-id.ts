import fs from "node:fs";
import path from "node:path";

/**
 * Mã bản giao diện web đang có trên đĩa: tên file JS chính trong `web/dist/index.html` (vd `index-AbC123.js`; Vite đặt hash
 * nội dung vào tên nên giao diện đổi là tên đổi). Trang đang mở so mã này với file JS nó đang chạy để biết đã có giao diện
 * mới (cập nhật bản / dựng lại web) mà tab vẫn chạy bản cũ. Đọc lại khi index.html đổi giờ sửa; chưa build thì null.
 */
const MAIN_SCRIPT = /<script[^>]*\bsrc="\/assets\/(index-[^"/]+\.js)"/;

export function createWebBuildIdReader(distRoot: string): () => string | null {
  const indexFile = path.join(distRoot, "index.html");
  let cached: { mtimeMs: number; id: string | null } | null = null;
  return () => {
    let mtimeMs: number;
    try {
      mtimeMs = fs.statSync(indexFile).mtimeMs;
    } catch {
      return null;
    }
    if (cached?.mtimeMs !== mtimeMs) cached = { mtimeMs, id: MAIN_SCRIPT.exec(fs.readFileSync(indexFile, "utf8"))?.[1] ?? null };
    return cached.id;
  };
}
