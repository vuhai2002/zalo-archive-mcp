import { useEffect, useState } from "react";
import { api, errorText } from "../../dashboard-api-client";
import { useArchiveTimeZone } from "../../layout/dashboard-shell-context";
import { useChotNen } from "../../shared/backdrop-close-guard";
import { IconClose } from "../../shared/dashboard-icons";
import { BTN_PRIMARY, BTN_SECONDARY } from "../../shared/ui-bits";

/** Khớp giới hạn phía server (src/outbox/poll-action-rules.ts) */
const QUESTION_MAX = 200;
const OPTION_MAX = 100;
const MAX_OPTIONS = 30;

const SETTINGS = [
  ["allowMultiChoices", "Chọn nhiều phương án"],
  ["allowAddNewOption", "Có thể thêm phương án"],
  ["hideVotePreview", "Ẩn kết quả khi chưa bình chọn"],
  ["isAnonymous", "Ẩn người bình chọn"],
  ["pin", "Ghim lên đầu trò chuyện"],
] as const;
type SettingKey = (typeof SETTINGS)[number][0];

/**
 * Cửa sổ "Tạo bình chọn" như Zalo PC: chủ đề, các phương án (thêm / bớt, ít nhất 2), thời hạn tùy chọn, các thiết lập nâng cao.
 * Bấm Tạo thì daemon tạo trên Zalo; tin bình chọn hiện trong khung chat khi Zalo gửi về như mọi tin khác.
 */
export function CreatePollDialog({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const tz = useArchiveTimeZone();
  const nen = useChotNen(onClose);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [settings, setSettings] = useState<Record<SettingKey, boolean>>({ allowMultiChoices: false, allowAddNewOption: false, hideVotePreview: false, isAnonymous: false, pin: false });
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Đã tạo nhưng có điều cần báo (vd Zalo không ghim): giữ cửa sổ, hiện lời nhắn, chỉ còn nút Đóng */
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const canSubmit = !busy && question.trim().length > 0 && filled.length >= 2 && Boolean(endDate) === Boolean(endTime);
  const setOption = (i: number, v: string) => setOptions((list) => list.map((o, j) => (j === i ? v : o)));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.pollCreate({ threadId, question, options: filled, ...settings, ...(endDate && endTime ? { endDate, endTime } : {}) });
      if (!r.notice) return onClose();
      setNotice(r.notice);
      setBusy(false);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" {...nen} role="dialog" aria-modal="true" aria-label="Tạo bình chọn">
      <div className="flex max-h-[88dvh] w-full max-w-[480px] flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl">
        <header className="flex items-center border-b border-line px-5 py-3">
          <h2 className="flex-1 text-[17px] font-semibold text-ink">Tạo bình chọn</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-full p-1.5 text-ink-soft hover:bg-tile hover:text-ink">
            <IconClose size={22} />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <label className="block text-[13px] font-medium text-ink">
            Chủ đề bình chọn
            <textarea
              value={question}
              maxLength={QUESTION_MAX}
              rows={2}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Đặt câu hỏi bình chọn"
              className="gc-input mt-1.5 block w-full resize-none"
            />
            <span className="mt-1 block text-right text-[11px] font-normal tabular-nums text-ink-soft">
              {question.length}/{QUESTION_MAX}
            </span>
          </label>

          <div className="space-y-2">
            <p className="text-[13px] font-medium text-ink">Các phương án</p>
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-2">
                <input value={o} maxLength={OPTION_MAX} onChange={(e) => setOption(i, e.target.value)} placeholder={`Phương án ${i + 1}`} className="gc-input block min-w-0 flex-1" />
                {options.length > 2 && (
                  <button type="button" aria-label="Bỏ phương án này" onClick={() => setOptions((list) => list.filter((_, j) => j !== i))} className="rounded-full p-1 text-ink-soft hover:bg-tile hover:text-ink">
                    <IconClose size={18} />
                  </button>
                )}
              </div>
            ))}
            {options.length < MAX_OPTIONS && (
              <button type="button" onClick={() => setOptions((list) => [...list, ""])} className="text-[13.5px] font-medium text-zalo-600 hover:underline dark:text-zalo-500">
                + Thêm phương án
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[12px] text-ink-soft">
              Thời hạn: ngày
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="gc-input mt-1 block py-1.5" />
            </label>
            <label className="text-[12px] text-ink-soft">
              Giờ
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="gc-input mt-1 block py-1.5" />
            </label>
            <p className="basis-full text-[11px] text-ink-soft">Bỏ trống là không thời hạn. Giờ theo múi giờ của kho ({tz}).</p>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-[13px] font-medium text-ink">Thiết lập nâng cao</legend>
            {SETTINGS.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-[13.5px] text-ink">
                <input type="checkbox" checked={settings[key]} onChange={(e) => setSettings((s) => ({ ...s, [key]: e.target.checked }))} className="h-4 w-4 accent-zalo-500" />
                {label}
              </label>
            ))}
          </fieldset>
          {error && <p className="break-words text-[12.5px] text-red-600 dark:text-red-400">{error}</p>}
          {notice && (
            <p className="break-words rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              Đã tạo bình chọn. {notice}
            </p>
          )}
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
          {notice ? (
            <button type="button" className={BTN_PRIMARY} onClick={onClose}>
              Đóng
            </button>
          ) : (
            <>
              <button type="button" className={BTN_SECONDARY} onClick={onClose} disabled={busy}>
                Hủy
              </button>
              <button type="button" className={BTN_PRIMARY} disabled={!canSubmit} onClick={() => void submit()}>
                {busy ? "Đang tạo..." : "Tạo bình chọn"}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
