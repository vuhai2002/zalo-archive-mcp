import type { PollView } from "../../archive-api-types";

/** Lựa chọn đang chọn trên cửa sổ Bình chọn (chưa gửi): bắt đầu từ các phương án nick đang dùng đã chọn */
export function initialSelection(view: PollView): Set<number> {
  return new Set(view.options.filter((o) => o.votedByMe).map((o) => o.id));
}

/** Đổi chọn một phương án: chọn nhiều thì bật / tắt, chọn một thì thay (bấm lại phương án đang chọn là bỏ chọn) */
export function toggleSelection(view: PollView, current: ReadonlySet<number>, id: number): Set<number> {
  if (!view.allowMultiChoices) return current.has(id) ? new Set() : new Set([id]);
  const next = new Set(current);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export const sameSelection = (a: ReadonlySet<number>, b: ReadonlySet<number>) => a.size === b.size && [...a].every((x) => b.has(x));
