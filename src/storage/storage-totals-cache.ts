import type { DatabaseSync } from "node:sqlite";

/**
 * Nhớ kết quả các phép đếm nặng của Quản lý dữ liệu (đếm file theo loại, hội thoại theo dung lượng: vài trăm ms trên kho lớn)
 * cho tới khi kho đổi. "Kho đổi" đo bằng dấu vân tay rẻ (vài ms, đều dùng chỉ mục): số đính kèm đã tải, mã đính kèm mới nhất,
 * lúc tải xong gần nhất, lúc đổi tên / thông tin hội thoại gần nhất. Tải xong file mới, xóa file (đổi trạng thái), xóa tin
 * (mất dòng đính kèm), đổi tên hội thoại đều làm vân tay đổi nên không bao giờ hiện số cũ.
 * Nhớ theo từng DB (mỗi nick một bản), tối đa vài chục mục.
 */
const MAX_ENTRIES = 40;
const caches = new WeakMap<DatabaseSync, Map<string, { fp: string; value: unknown }>>();

export function storageFingerprint(db: DatabaseSync): string {
  const done = db.prepare("SELECT COUNT(*) AS n FROM attachments WHERE status = 'done'").get() as { n: number };
  const maxId = db.prepare("SELECT MAX(id) AS v FROM attachments").get() as { v: number | null };
  const fetched = db.prepare("SELECT MAX(fetched_at) AS v FROM attachments").get() as { v: string | null };
  const threads = db.prepare("SELECT MAX(updated_at) AS v FROM threads").get() as { v: string | null };
  return [done.n, maxId.v, fetched.v, threads.v].join("|");
}

/** Lấy kết quả đã nhớ của `key` nếu kho chưa đổi, không thì tính lại bằng `compute` rồi nhớ */
export function cachedUntilArchiveChanges<T>(db: DatabaseSync, key: string, compute: () => T): T {
  let cache = caches.get(db);
  if (!cache) caches.set(db, (cache = new Map()));
  const fp = storageFingerprint(db);
  const hit = cache.get(key);
  if (hit && hit.fp === fp) return hit.value as T;
  const value = compute();
  cache.delete(key);
  cache.set(key, { fp, value });
  // Bỏ mục cũ nhất khi quá nhiều (Map giữ thứ tự thêm vào)
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  return value;
}
