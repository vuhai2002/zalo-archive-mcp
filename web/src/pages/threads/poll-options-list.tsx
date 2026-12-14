import type { PollPerson, PollView } from "../../archive-api-types";
import { ContactAvatar } from "../../shared/contact-avatar";
import { IconCheck } from "../../shared/dashboard-icons";

const nameOf = (p: PollPerson) => (p.isSelf ? "Bạn" : (p.name ?? "Thành viên"));

/**
 * Các phương án của một cuộc bình chọn như Zalo: thanh nền theo tỉ lệ người chọn, dấu tích ở phương án nick đang dùng đã chọn,
 * số phiếu bên phải. `variant="dialog"`: thêm avatar người chọn (tối đa 3 + "+N"); `showNames`: liệt kê tên dưới mỗi phương án;
 * `limit`: chỉ hiện chừng này phương án đầu (thẻ trong khung chat). Có `onToggle` thì bấm vào phương án để chọn / bỏ chọn
 * (`selected` = các phương án đang chọn, chưa gửi Zalo); không có thì chỉ để xem.
 */
export function PollOptionsList({
  view,
  variant,
  showNames = false,
  limit,
  selected,
  onToggle,
}: {
  view: PollView;
  variant: "card" | "dialog";
  showNames?: boolean;
  limit?: number;
  selected?: ReadonlySet<number>;
  onToggle?: (optionId: number) => void;
}) {
  return (
    <ul className="space-y-2">
      {view.options.slice(0, limit).map((o) => {
        const pct = view.voterCount > 0 ? Math.min(100, Math.round((o.votes / view.voterCount) * 100)) : 0;
        const picked = selected ? selected.has(o.id) : o.votedByMe;
        return (
          <li key={o.id}>
            <div className="flex items-center gap-3">
              <div
                role={onToggle ? (view.allowMultiChoices ? "checkbox" : "radio") : undefined}
                aria-checked={onToggle ? picked : undefined}
                tabIndex={onToggle ? 0 : undefined}
                onClick={onToggle ? () => onToggle(o.id) : undefined}
                onKeyDown={onToggle ? (e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), onToggle(o.id)) : undefined}
                className={`relative flex min-h-[42px] min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-lg px-3 py-2 ${picked ? "bg-zalo-50 dark:bg-zalo-500/15" : "bg-tile"} ${onToggle ? "cursor-pointer hover:ring-1 hover:ring-zalo-500/40" : ""}`}
              >
                <div aria-hidden="true" className="absolute inset-y-0 left-0 bg-zalo-500/15" style={{ width: `${pct}%` }} />
                <span className="relative min-w-0 flex-1 text-[14px] leading-snug text-ink [overflow-wrap:anywhere]">{o.content}</span>
                {variant === "dialog" && o.voters.length > 0 && <VoterStack voters={o.voters} />}
                {picked && (
                  <span title={selected ? "Đang chọn" : "Bạn đã chọn"} className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zalo-500 text-white">
                    <IconCheck size={12} strokeWidth={3} />
                  </span>
                )}
              </div>
              <span className="w-7 shrink-0 text-right text-[14px] tabular-nums text-ink">{o.votes}</span>
            </div>
            {showNames && o.voters.length > 0 && <p className="mt-1 pl-3 text-[12.5px] text-ink-soft">{o.voters.map(nameOf).join(", ")}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function VoterStack({ voters }: { voters: PollPerson[] }) {
  const shown = voters.slice(0, 3);
  return (
    <span className="relative flex shrink-0 items-center" title={voters.map(nameOf).join(", ")}>
      {shown.map((p, i) => (
        <span key={p.userId} className={`rounded-full ring-2 ring-surface ${i > 0 ? "-ml-2" : ""}`}>
          <ContactAvatar name={nameOf(p)} seed={p.userId} url={p.avatarUrl} size="xs" />
        </span>
      ))}
      {voters.length > 3 && (
        <span className="-ml-2 flex h-7 w-7 items-center justify-center rounded-full bg-slate-300 text-[11px] font-semibold text-slate-700 ring-2 ring-surface dark:bg-slate-600 dark:text-slate-100">
          +{voters.length - 3}
        </span>
      )}
    </span>
  );
}
