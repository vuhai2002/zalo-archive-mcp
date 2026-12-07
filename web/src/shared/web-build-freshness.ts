/**
 * Tab dashboard đang chạy giao diện cũ không: so tên file JS chính tab đang chạy (`/assets/index-<hash>.js`, Vite đặt hash nội
 * dung vào tên) với tên server báo đang có trên đĩa (`GET /api/web-build`). Sau khi cập nhật bản hay dựng lại web, tab mở từ
 * trước vẫn chạy JS cũ tới khi tải lại: phần tô xanh / bản xem trước... lệch với server mới. Module thuần.
 */
const MAIN_SCRIPT = /\/assets\/(index-[^/?#]+\.js)(?:[?#].*)?$/;

/** Tên file JS chính trong các `src` của thẻ script; chạy bằng Vite dev (không có file build) thì null: không so */
export function mainBuildFromScriptSrcs(srcs: readonly string[]): string | null {
  for (const src of srcs) {
    const m = MAIN_SCRIPT.exec(src);
    if (m) return m[1]!;
  }
  return null;
}

/** Có giao diện mới hơn bản tab đang chạy không (thiếu một trong hai thì coi như không, không tải lại bừa) */
export function isStaleWebBuild(running: string | null, onDisk: string | null): boolean {
  return running !== null && onDisk !== null && running !== onDisk;
}
