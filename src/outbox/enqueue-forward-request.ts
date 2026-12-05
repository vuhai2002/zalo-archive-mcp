import { randomUUID } from "node:crypto";
import { inTransaction } from "../shared/db-transaction.js";
import { containsUnsafeControlChars } from "../shared/terminal-safe-text.js";
import { findThread, type ThreadSummary } from "../storage/message-read-queries.js";
import { enqueueOutboxItem, type OutboxCreator } from "../storage/outbox-store.js";
import { MAX_TEXT_LENGTH, READ_ONLY_ERROR, type EnqueueContext, type EnqueueResult } from "./enqueue-outbox-request.js";
import { collectForwardContent, type MediaDirs } from "./forward-source-content.js";
import { checkOutboxStyles } from "./outbox-text-styles.js";
import { MAX_FILES } from "./resolve-outbox-files.js";

/**
 * Chuyển tiếp (Chia sẻ) tin trong kho tới nhiều hội thoại, như hộp "Chia sẻ" của Zalo: tối đa 100 nơi mỗi lần, bạn bè lẫn
 * nhóm (người dùng chốt 09/11/2026), kèm lời nhắn tùy chọn. Dùng chung cho nút Chia sẻ của dashboard (một tin, chữ / link) và
 * lệnh MCP `forward_message` (nhiều tin, cả ảnh / video / file - người dùng chốt 05/12/2026).
 *
 * Nội dung lấy NGUYÊN từ kho, giữ định dạng gốc (forward-source-content.ts). Mỗi nơi nhận: ảnh / video / file trước (mỗi mục
 * tối đa 10 file, ảnh thành chùm), rồi từng đoạn chữ theo thời gian, rồi lời nhắn - mỗi phần một mục hàng đợi cùng mã nhóm
 * `batch_id`; daemon gửi lần lượt theo nhịp tin lẻ, qua kill switch như mọi tin.
 */
export const MAX_FORWARD_TARGETS = 100;
export const MAX_FORWARD_MESSAGES = 20;

export type ForwardRequest = {
  messageIds: number[];
  threadIds: string[];
  note?: string;
  /** Định dạng của lời nhắn, theo chữ lời nhắn CHƯA cắt khoảng trắng (lệnh MCP viết kiểu markdown) */
  noteStyles?: unknown;
  createdBy: OutboxCreator;
  /** Có thì chuyển tiếp được cả ảnh / video / file của kho */
  mediaDirs?: MediaDirs;
};

export function enqueueForward(ctx: EnqueueContext, req: ForwardRequest): EnqueueResult {
  if (ctx.readOnly) return { ok: false, error: READ_ONLY_ERROR };
  const messageIds = [...new Set(req.messageIds)];
  if (messageIds.length === 0) return { ok: false, error: "Chưa chọn tin nào để chuyển tiếp." };
  if (messageIds.length > MAX_FORWARD_MESSAGES) return { ok: false, error: `Mỗi lần chuyển tiếp tối đa ${MAX_FORWARD_MESSAGES} tin.` };
  const content = collectForwardContent(ctx.db, messageIds, req.mediaDirs ?? null);
  if ("error" in content) return { ok: false, error: content.error };

  const threadIds = [...new Set(req.threadIds)];
  if (threadIds.length === 0) return { ok: false, error: "Chưa chọn hội thoại nào." };
  if (threadIds.length > MAX_FORWARD_TARGETS) return { ok: false, error: `Mỗi lần chuyển tiếp tối đa ${MAX_FORWARD_TARGETS} hội thoại.` };
  const rawNote = req.note ?? "";
  const note = rawNote.trim();
  if (note.length > MAX_TEXT_LENGTH) return { ok: false, error: `Lời nhắn dài ${note.length} ký tự, tối đa ${MAX_TEXT_LENGTH}.` };
  if (containsUnsafeControlChars(note)) return { ok: false, error: "Lời nhắn chứa ký tự điều khiển - không được phép." };
  const noteStyles = checkOutboxStyles(req.noteStyles, rawNote);
  if ("error" in noteStyles) return { ok: false, error: noteStyles.error };

  const targets: ThreadSummary[] = [];
  for (const id of threadIds) {
    const thread = findThread(ctx.db, id);
    if (!thread) return { ok: false, error: `Không thấy hội thoại thread_id=${id} trong kho. Không tạo tin nào.` };
    targets.push(thread);
  }

  const fileGroups: Array<typeof content.media> = [];
  for (let i = 0; i < content.media.length; i += MAX_FILES) fileGroups.push(content.media.slice(i, i + MAX_FILES));
  const batchId = randomUUID();
  const common = { mode: "single" as const, notBefore: null, batchId, createdBy: req.createdBy, note: null, status: "approved" as const };
  // Mỗi nơi: ảnh / file, rồi chữ, rồi lời nhắn (id tăng dần nên vòng gửi đi đúng thứ tự này)
  const ids = inTransaction(ctx.db, () =>
    targets.flatMap((t) => {
      const target = { threadId: t.threadId, threadType: t.threadType };
      return [
        ...fileGroups.map((g) => enqueueOutboxItem(ctx.db, { ...target, ...common, text: "", files: g.map((m) => m.file), forwardOf: g[0]!.sourceId })),
        ...content.texts.map((x) => enqueueOutboxItem(ctx.db, { ...target, ...common, text: x.text, styles: x.styles, forwardOf: x.sourceId })),
        ...(note ? [enqueueOutboxItem(ctx.db, { ...target, ...common, text: note, styles: noteStyles.styles })] : []),
      ];
    }),
  );
  return { ok: true, ids, batchId, notBefore: null, warnings: [] };
}
