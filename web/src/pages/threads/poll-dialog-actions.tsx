import { useState } from "react";
import type { PollView } from "../../archive-api-types";
import { api, errorText } from "../../dashboard-api-client";
import { useConfirmDialog } from "../../shared/confirm-dialog";
import { BTN_PRIMARY, BTN_SECONDARY } from "../../shared/ui-bits";
import { initialSelection, sameSelection } from "./poll-vote-selection";

/**
 * Phần làm của cửa sổ Bình chọn (như Zalo): Xác nhận lựa chọn, thêm phương án (khi bình chọn cho thêm hoặc mình tạo), Chia sẻ,
 * Khóa bình chọn (chỉ người tạo). Mỗi nút gửi yêu cầu cho daemon và thay cửa sổ bằng kết quả mới nhất.
 */
export function PollDialogActions({
  view,
  selected,
  onDone,
}: {
  view: PollView;
  selected: ReadonlySet<number>;
  onDone: (v: PollView) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newOption, setNewOption] = useState("");
  const { confirm, confirmDialog } = useConfirmDialog();
  const mine = view.creator?.isSelf === true;
  const open = !view.closed && !(view.expiresAt && Date.parse(view.expiresAt) <= Date.now());
  const changed = !sameSelection(selected, initialSelection(view));

  const run = async (what: string, call: () => Promise<PollView>) => {
    setBusy(what);
    setError(null);
    try {
      onDone(await call());
      if (what === "add") setNewOption("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };
  const lock = async () => {
    const ok = await confirm({
      title: "Khóa bình chọn?",
      message: "Sau khi khóa, không ai bình chọn hay thêm phương án được nữa, và không mở lại được.",
      confirmLabel: "Khóa bình chọn",
    });
    if (ok) void run("lock", () => api.pollLock(view.pollId));
  };

  return (
    <div className="space-y-3">
      {open && (view.allowAddNewOption || mine) && (
        <div className="flex gap-2">
          <input value={newOption} maxLength={100} onChange={(e) => setNewOption(e.target.value)} placeholder="Thêm phương án" className="gc-input block min-w-0 flex-1" />
          <button type="button" className={BTN_SECONDARY} disabled={busy !== null || !newOption.trim()} onClick={() => void run("add", () => api.pollAddOptions(view.pollId, [newOption]))}>
            {busy === "add" ? "Đang thêm..." : "Thêm"}
          </button>
        </div>
      )}
      {error && <p className="break-words text-[12.5px] text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {open && mine && (
          <button type="button" className={BTN_SECONDARY} disabled={busy !== null} onClick={() => void lock()}>
            {busy === "lock" ? "Đang khóa..." : "Khóa bình chọn"}
          </button>
        )}
        <button type="button" className={BTN_SECONDARY} disabled={busy !== null} onClick={() => void run("share", () => api.pollShare(view.pollId))}>
          {busy === "share" ? "Đang chia sẻ..." : "Chia sẻ"}
        </button>
        {open && (
          <button type="button" className={BTN_PRIMARY} disabled={busy !== null || !changed} onClick={() => void run("vote", () => api.pollVote(view.pollId, [...selected]))}>
            {busy === "vote" ? "Đang gửi..." : "Xác nhận"}
          </button>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}
