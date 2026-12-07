import { useWebBuildWatch } from "./use-web-build-watch";

/**
 * Thanh nhỏ ở đáy màn hình khi tab đang chạy giao diện cũ (kho vừa cập nhật / dựng lại web): bấm "Tải lại" để dùng bản mới.
 * Không tự tải lại khi người dùng đang nhìn trang (tránh mất chữ đang gõ, mất chỗ đang đọc); tab ẩn thì hook tự tải lại.
 */
export function NewWebBuildBanner() {
  const { stale, reload } = useWebBuildWatch();
  if (!stale) return null;
  return (
    <div role="status" className="fixed inset-x-0 bottom-16 z-50 flex justify-center px-4 lg:bottom-5">
      <div className="flex items-center gap-3 rounded-full border border-line bg-surface py-1.5 pl-4 pr-1.5 text-[14px] text-ink shadow-lg">
        <span>Kho vừa có giao diện mới</span>
        <button
          type="button"
          onClick={reload}
          className="rounded-full bg-zalo-500 px-3.5 py-1.5 text-[13.5px] font-semibold text-white hover:bg-zalo-600"
        >
          Tải lại
        </button>
      </div>
    </div>
  );
}
