import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../dashboard-api-client";
import { useArchiveLiveChanges } from "../shared/use-archive-live-changes";
import { isStaleWebBuild, mainBuildFromScriptSrcs } from "../shared/web-build-freshness";

/** Ngoài các lúc nối lại daemon / quay lại tab, vẫn hỏi định kỳ (dựng lại web mà không khởi động lại daemon) */
const RECHECK_MS = 5 * 60_000;

/** Có chữ đang soạn dở (khung soạn tin, ô lời nhắn...): tự tải lại sẽ mất chữ đó, nên chỉ hiện nút để người dùng tự bấm */
function hasUnsavedTyping(): boolean {
  if ([...document.querySelectorAll("textarea")].some((t) => t.value.trim() !== "")) return true;
  return [...document.querySelectorAll<HTMLElement>('[contenteditable="true"]')].some((el) => (el.textContent ?? "").trim() !== "");
}

/**
 * Tab đang chạy giao diện cũ thì báo (`stale`) để hiện nút "Tải lại". Hỏi server khi vừa mở trang, khi nối lại daemon (daemon
 * chạy lại sau cập nhật), khi quay lại tab và mỗi vài phút. Tab đang ẩn, không có chữ soạn dở thì tự tải lại luôn, người dùng
 * quay lại là đã ở bản mới.
 */
export function useWebBuildWatch(): { stale: boolean; reload: () => void } {
  const running = useRef(mainBuildFromScriptSrcs([...document.scripts].map((s) => s.src)));
  const [stale, setStale] = useState(false);
  const staleRef = useRef(false);
  const reload = useCallback(() => window.location.reload(), []);

  const reloadIfAway = useCallback(() => {
    if (staleRef.current && document.hidden && !hasUnsavedTyping()) window.location.reload();
  }, []);

  const check = useCallback(async () => {
    if (!running.current || staleRef.current) return;
    const info = await api.webBuild().catch(() => null);
    if (info && isStaleWebBuild(running.current, info.build)) {
      staleRef.current = true;
      setStale(true);
      reloadIfAway();
    }
  }, [reloadIfAway]);

  // Nối lại sau khi mất kết nối (thường là daemon vừa chạy lại sau cập nhật): hỏi ngay
  useArchiveLiveChanges((change) => {
    if (change === "all") void check();
  });

  useEffect(() => {
    void check();
    const onVisibility = () => (document.hidden ? reloadIfAway() : void check());
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(() => {
      if (!document.hidden) void check();
    }, RECHECK_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, [check, reloadIfAway]);

  return { stale, reload };
}
