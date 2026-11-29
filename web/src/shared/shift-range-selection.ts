/**
 * Giữ Shift rồi bấm để chọn cả một khoảng, như File Explorer / Gmail: bấm mục đầu, giữ Shift bấm mục cuối thì mọi mục ở giữa
 * cùng được chọn. Mục mốc là mục bấm gần nhất (có hay không Shift). Cả khoảng nhận đúng trạng thái MỚI của mục vừa bấm: mục đó
 * đang chưa chọn thì chọn hết khoảng, đang chọn thì bỏ chọn hết khoảng. Mốc không còn trong danh sách (đổi tab, tải lại) thì
 * chỉ đổi mục vừa bấm. Module thuần.
 */
export function rangeToToggle<K>(order: readonly K[], anchor: K | null, target: K, shift: boolean): K[] {
  const to = order.indexOf(target);
  const from = anchor === null ? -1 : order.indexOf(anchor);
  if (!shift || from < 0 || to < 0) return [target];
  const [a, b] = from <= to ? [from, to] : [to, from];
  return order.slice(a, b + 1);
}

/** Áp một lần bấm vào tập đang chọn: trả tập mới (không sửa tập cũ) */
export function applyRangeToggle<K, V>(
  selected: ReadonlyMap<K, V>,
  keys: readonly K[],
  target: K,
  valueOf: (k: K) => V | undefined,
): Map<K, V> {
  const select = !selected.has(target);
  const next = new Map(selected);
  for (const k of keys) {
    if (!select) next.delete(k);
    else {
      const v = valueOf(k);
      if (v !== undefined) next.set(k, v);
    }
  }
  return next;
}
