import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { errorText } from "../../../dashboard-api-client";
import { readStorageView, samePageStart, writeStorageView } from "./storage-view-cache";

type Snapshot<T, R> = { items: T[]; last: R | null; scrollTop: number };

/**
 * Danh sách tải theo trang cho mục Quản lý dữ liệu (hội thoại theo dung lượng, lưới file): `fetchPage(offset)` đổi (tab, sắp xếp,
 * chữ tìm...) thì tải lại từ đầu; cuộn xuống gọi `loadMore`. Bỏ kết quả của lần hỏi cũ còn đang về.
 *
 * Quay lại màn đã xem (cùng `cacheKey`): hiện ngay các trang đã tải lần trước + vị trí cuộn (storage-view-cache.ts), rồi hỏi lại
 * trang đầu ở nền. Trang đầu vẫn như cũ thì giữ nguyên mọi thứ (chỉ cập nhật số liệu của trang đầu); khác thì thay bằng trang mới.
 */
export function useStoragePagedList<T, R extends { items: T[]; total: number }>(
  fetchPage: (offset: number) => Promise<R>,
  opts: { cacheKey: string; idOf: (x: T) => unknown; scrollRef: RefObject<HTMLDivElement | null> },
) {
  const { cacheKey, idOf, scrollRef } = opts;
  const cached = readStorageView<Snapshot<T, R>>(cacheKey);
  const [items, setItems] = useState<T[]>(cached?.items ?? []);
  const [last, setLast] = useState<R | null>(cached?.last ?? null);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  // Trang đang tải dở: lưới (cuộn tới đáy) và cửa sổ xem nhanh (gần cuối) cùng gọi loadMore - gọi trùng thì bỏ, không nhân đôi file
  const pendingOffset = useRef<number | null>(null);
  const scrollTop = useRef(cached?.scrollTop ?? 0);
  const shown = useRef<{ items: T[]; last: R | null }>({ items, last });
  shown.current = { items, last };

  const load = useCallback(
    async (offset: number) => {
      if (offset > 0 && pendingOffset.current === offset) return;
      const gen = offset === 0 ? ++generation.current : generation.current;
      pendingOffset.current = offset;
      setLoading(true);
      setError(null);
      try {
        const r = await fetchPage(offset);
        if (gen !== generation.current) return;
        setItems((cur) => (offset === 0 ? r.items : [...cur, ...r.items]));
        setLast(r);
      } catch (err) {
        if (gen === generation.current) setError(errorText(err));
      } finally {
        if (gen === generation.current) {
          pendingOffset.current = null;
          setLoading(false);
        }
      }
    },
    [fetchPage],
  );

  /** Đang hiện dữ liệu nhớ: hỏi lại trang đầu ở nền, giữ các trang sau nếu đầu danh sách không đổi */
  const revalidate = useCallback(async () => {
    const gen = ++generation.current;
    try {
      const r = await fetchPage(0);
      if (gen !== generation.current) return;
      const cur = shown.current;
      if (cur.last && samePageStart(cur.items, r, cur.last.total, idOf)) {
        setItems([...r.items, ...cur.items.slice(r.items.length)]);
        setLast(r);
      } else {
        setItems(r.items);
        setLast(r);
      }
    } catch {
      // Hỏi lại ở nền hỏng (mạng, daemon bận): cứ giữ dữ liệu đang hiện
    }
  }, [fetchPage, idOf]);

  useEffect(() => {
    const snap = readStorageView<Snapshot<T, R>>(cacheKey);
    if (snap) {
      setItems(snap.items);
      setLast(snap.last);
      setLoading(false);
      scrollTop.current = snap.scrollTop;
      void revalidate();
    } else {
      setItems([]);
      scrollTop.current = 0;
      void load(0);
    }
  }, [load, cacheKey]);

  // Về lại đúng chỗ đang cuộn lần trước, rồi theo dõi vị trí cuộn để nhớ cho lần sau
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = scrollTop.current;
    const onScroll = () => {
      scrollTop.current = el.scrollTop;
      const snap = readStorageView<Snapshot<T, R>>(cacheKey);
      if (snap) writeStorageView(cacheKey, { ...snap, scrollTop: el.scrollTop });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [cacheKey, scrollRef]);

  // Mọi lần danh sách đổi thì nhớ lại (kèm vị trí cuộn hiện tại)
  useEffect(() => {
    if (last) writeStorageView(cacheKey, { items, last, scrollTop: scrollTop.current });
  }, [cacheKey, items, last]);

  return {
    items,
    last,
    loading,
    error,
    hasMore: last !== null && items.length < last.total,
    loadMore: () => void load(items.length),
    reload: () => void load(0),
  };
}
