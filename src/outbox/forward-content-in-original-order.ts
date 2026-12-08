import type { DatabaseSync } from "node:sqlite";
import { photoAlbumOf } from "../archive/zalo-photo-album.js";
import type { OutboxFile, OutboxTextStyle } from "../storage/outbox-item-mapping.js";
import { forwardableStyles, forwardableText, mediaOf, NOT_FORWARDABLE_KINDS, TEXT_ONLY_HERE, type MediaDirs, type SourceRow } from "./forward-source-content.js";
import { MAX_FILES } from "./resolve-outbox-files.js";

/**
 * Các tin sẽ chuyển tiếp -> các PHẦN gửi tới mỗi nơi, ĐÚNG thứ tự gốc (người dùng chốt 2026-12-08: hộp Chia sẻ của Zalo hay
 * đưa chữ lên trước ảnh, kho thì không được):
 * - mỗi tin gốc một phần, theo giờ gửi;
 * - ảnh / video cùng một chùm gốc (cùng mã album) gộp thành MỘT phần để vẫn hiện thành chùm, xếp theo vị trí trong chùm; chùm quá
 *   MAX_FILES món thì tách thành nhiều phần liền nhau;
 * - chú thích của ảnh thành phần chữ ngay sau ảnh (sau cả chùm, vì các ảnh còn lại của chùm gộp ngược vào phần chùm);
 * - chữ trùng y (vd chú thích ảnh và tin chữ cùng nội dung) chỉ gửi một lần, lấy bản có định dạng.
 */
export type ForwardPart =
  | { kind: "media"; sourceId: number; files: OutboxFile[] }
  | { kind: "text"; sourceId: number; text: string; styles: OutboxTextStyle[] };

type MediaDraft = { kind: "media"; sourceId: number; files: Array<{ file: OutboxFile; order: number }> };
type Draft = MediaDraft | Extract<ForwardPart, { kind: "text" }>;

export function collectForwardParts(db: DatabaseSync, messageIds: number[], dirs: MediaDirs | null): { parts: ForwardPart[] } | { error: string } {
  const rows: Array<SourceRow & { sent_at: string }> = [];
  for (const id of messageIds) {
    const row = db.prepare("SELECT id, msg_id, msg_type, text, recalled_at, raw_json, sent_at FROM messages WHERE id = ?").get(id) as
      | (SourceRow & { sent_at: string })
      | undefined;
    if (!row) return { error: `Không thấy tin #${id} trong kho.` };
    if (row.recalled_at) return { error: `Tin #${id} đã bị thu hồi - không chuyển tiếp được.` };
    rows.push(row);
  }
  rows.sort((a, b) => a.sent_at.localeCompare(b.sent_at) || a.id - b.id);

  const drafts: Draft[] = [];
  const albums = new Map<string, MediaDraft>();
  for (const row of rows) {
    const media = mediaOf(db, row, dirs);
    if (typeof media === "string") return { error: media };
    if (media.length > 0) {
      const album = photoAlbumOf(paramsOf(row.raw_json));
      const files = media.map((m, i) => ({ file: m.file, order: (album?.index ?? 0) * 100 + i }));
      const same = album ? albums.get(album.id) : undefined;
      if (same) same.files.push(...files);
      else {
        const draft: MediaDraft = { kind: "media", sourceId: row.id, files };
        drafts.push(draft);
        if (album) albums.set(album.id, draft);
      }
    }
    const text = forwardableText(row);
    if (text !== null) addText(drafts, { kind: "text", sourceId: row.id, text, styles: forwardableStyles(row, text) });
    if (media.length === 0 && text === null) {
      return { error: `Tin #${row.id} (${row.msg_type}) không chuyển tiếp được. ${dirs ? NOT_FORWARDABLE_KINDS : TEXT_ONLY_HERE}` };
    }
  }
  return { parts: drafts.flatMap(finalize) };
}

/** Chữ trùng y một phần chữ trước: không thêm, chỉ giữ bản nhiều định dạng hơn */
function addText(drafts: Draft[], piece: Extract<Draft, { kind: "text" }>): void {
  const same = drafts.findIndex((d) => d.kind === "text" && d.text === piece.text);
  if (same < 0) drafts.push(piece);
  else if (piece.styles.length > (drafts[same] as typeof piece).styles.length) drafts[same] = piece;
}

function finalize(d: Draft): ForwardPart[] {
  if (d.kind === "text") return [d];
  const files = [...d.files].sort((a, b) => a.order - b.order).map((f) => f.file);
  const out: ForwardPart[] = [];
  for (let i = 0; i < files.length; i += MAX_FILES) out.push({ kind: "media", sourceId: d.sourceId, files: files.slice(i, i + MAX_FILES) });
  return out;
}

function paramsOf(raw: string | null): unknown {
  try {
    return raw ? ((JSON.parse(raw) as { content?: { params?: unknown } }).content?.params ?? null) : null;
  } catch {
    return null;
  }
}
