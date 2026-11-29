/**
 * Bộ nhớ tạm của các màn Quản lý dữ liệu trong tab trình duyệt (kiểu "stale-while-revalidate" của SWR / React Query): rời một
 * màn rồi quay lại thì hiện NGAY dữ liệu lần trước (kể cả các trang đã tải và vị trí cuộn), đồng thời hỏi máy chủ ở nền;
 * không có gì đổi thì màn hình đứng yên. Khóa luôn kèm mã nick để đổi nick không lẫn dữ liệu. Mất khi tải lại trang; xóa file
 * xong thì `clearStorageViewCache()` để không hiện số cũ.
 */
const store = new Map<string, unknown>();
const MAX_ENTRIES = 30;

export function readStorageView<T>(key: string): T | undefined {
  return store.get(key) as T | undefined;
}

export function writeStorageView<T>(key: string, value: T): void {
  store.delete(key);
  store.set(key, value);
  while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value!);
}

export function clearStorageViewCache(): void {
  store.clear();
}

/** Trang đầu vừa hỏi lại có giống phần đầu đang hiện không (cùng tổng số, cùng các mục theo đúng thứ tự) */
export function samePageStart<T>(shown: readonly T[], fresh: { items: readonly T[]; total: number }, shownTotal: number, idOf: (x: T) => unknown): boolean {
  if (fresh.total !== shownTotal || shown.length < fresh.items.length) return false;
  return fresh.items.every((x, i) => idOf(x) === idOf(shown[i]!));
}
