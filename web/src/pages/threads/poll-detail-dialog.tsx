import { useEffect, useState } from "react";
import type { PollView } from "../../archive-api-types";
import { useArchiveTimeZone } from "../../layout/dashboard-shell-context";
import { useChotNen } from "../../shared/backdrop-close-guard";
import { IconChevronDown, IconClose } from "../../shared/dashboard-icons";
import { formatDateTime } from "../../shared/format-archive-time";
import { Badge, ErrorNote, LoadingText } from "../../shared/ui-bits";
import { PollDialogActions } from "./poll-dialog-actions";
import { PollOptionsList } from "./poll-options-list";
import { initialSelection, toggleSelection } from "./poll-vote-selection";
import { usePollView } from "./use-poll-view";

/** Dòng trạng thái chung cho thẻ và cửa sổ: chưa lấy được chi tiết / lấy hỏng */
export function PollStatusNote({ view }: { view: PollView }) {
  if (view.status === "pending") return <p className="text-[13px] text-ink-soft">Đang chờ lấy kết quả bình chọn từ Zalo...</p>;
  if (view.status === "error") return <p className="text-[13px] text-red-600 dark:text-red-400">Không lấy được kết quả từ Zalo: {view.error}</p>;
  return null;
}

/**
 * Cửa sổ "Bình chọn" như Zalo PC: câu hỏi, người tạo, chọn nhiều phương án, số người / lượt bình chọn, các phương án với số
 * phiếu + avatar người chọn, dấu tích phương án mình đã chọn. Bình chọn còn mở thì bấm phương án để chọn rồi Xác nhận; thêm
 * phương án, Chia sẻ, Khóa (người tạo) ở cuối - daemon làm trên Zalo bằng nick đang dùng.
 */
export function PollDetailDialog({ pollId, onClose }: { pollId: string; onClose: () => void }) {
  const tz = useArchiveTimeZone();
  const { view, error, replace } = usePollView(pollId);
  const [showNames, setShowNames] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  // Mỗi lần có chi tiết mới (tải lần đầu, sau khi bình chọn...) thì lựa chọn trên cửa sổ trở về đúng như trên Zalo
  useEffect(() => {
    if (view) setSelected(initialSelection(view));
  }, [view]);
  const canPick = view !== null && view.status === "ready" && !view.closed && !(view.expiresAt && Date.parse(view.expiresAt) <= Date.now());
  const nen = useChotNen(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" {...nen} role="dialog" aria-modal="true" aria-label="Bình chọn">
      <div className="flex max-h-[88dvh] w-full max-w-[480px] flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl">
        <header className="flex items-center border-b border-line px-5 py-3">
          <h2 className="flex-1 text-[17px] font-semibold text-ink">Bình chọn</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-full p-1.5 text-ink-soft hover:bg-tile hover:text-ink">
            <IconClose size={22} />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {error && <ErrorNote message={error} />}
          {!view && !error && <LoadingText />}
          {view && (
            <>
              <h3 className="text-[18px] font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{view.question}</h3>
              {view.creator && (
                <p className="text-[13px] text-ink-soft">
                  Tạo bởi {view.creator.isSelf ? "Bạn" : (view.creator.name ?? "thành viên")}
                  {view.createdAt ? ` - ${formatDateTime(view.createdAt, tz)}` : ""}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
                {view.allowMultiChoices && <span>Chọn nhiều phương án</span>}
                {view.isAnonymous && <span>Ẩn danh</span>}
                {view.expiresAt && <span>Hết hạn {formatDateTime(view.expiresAt, tz)}</span>}
                {view.closed && <Badge tone="gray">Đã khóa</Badge>}
              </div>
              <PollStatusNote view={view} />
              {view.status !== "pending" && view.options.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowNames((v) => !v)}
                    disabled={view.isAnonymous}
                    className="flex items-center gap-1 text-[13.5px] font-medium text-zalo-600 hover:underline disabled:no-underline dark:text-zalo-500"
                  >
                    {view.voterCount} người bình chọn, {view.voteCount} lượt bình chọn
                    {!view.isAnonymous && <IconChevronDown size={16} className={showNames ? "rotate-180" : "-rotate-90"} />}
                  </button>
                  <PollOptionsList
                    view={view}
                    variant="dialog"
                    showNames={showNames}
                    selected={canPick ? selected : undefined}
                    onToggle={canPick ? (id) => setSelected((s) => toggleSelection(view, s, id)) : undefined}
                  />
                </>
              )}
            </>
          )}
        </div>
        <footer className="space-y-2 border-t border-line px-5 py-3">
          {view?.status === "ready" && <PollDialogActions view={view} selected={selected} onDone={replace} />}
          {view?.fetchedAt && <p className="text-[12px] text-ink-soft">Kết quả cập nhật lúc {formatDateTime(view.fetchedAt, tz)}.</p>}
        </footer>
      </div>
    </div>
  );
}
