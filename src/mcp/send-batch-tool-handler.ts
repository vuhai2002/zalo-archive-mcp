import { resolveDataDir } from "../config/account-paths.js";
import { enqueueBatch, type BatchPart } from "../outbox/enqueue-batch-request.js";
import { resolveOutboxFiles } from "../outbox/resolve-outbox-files.js";
import { stageFilesForLater, sweepStagedFiles } from "../outbox/stage-scheduled-outbox-files.js";
import { removePathSync } from "../shared/remove-path-sync.js";
import type { OutboxFile } from "../storage/outbox-item-mapping.js";
import { formatLocalTime } from "./format-messages-for-model.js";
import { formattedText, type SendToolContext } from "./outbox-send-tool-handlers.js";
import { toolError, toolOk, type ToolResult } from "./tool-result.js";

/** Một tin trong chuỗi gửi cho một người: chữ, ảnh / file, hay cả hai (ảnh / file trước, chữ sau) */
export type BatchMessageArg = { text?: string; file_paths?: string[]; attachment_ids?: number[]; as_file?: boolean };
export type SendBatchArgs = {
  items: Array<{ thread_id: string; text?: string; messages?: BatchMessageArg[] }>;
  send_date?: string;
  send_time?: string;
  note?: string;
};

/**
 * Lệnh `send_batch`: mỗi người một nội dung riêng, có thể là một chuỗi tin (chữ, ảnh, chữ...). File ngoài kho được chép MỘT
 * lần cho cả lô vào chỗ riêng của nick (lô gửi dần theo nhịp, có khi qua đêm, file gốc có thể bị xóa trước đó); file đã có
 * trong kho giữ nguyên. Xếp không được thì xóa bản chép vừa tạo.
 */
export function sendBatchTool(ctx: SendToolContext, args: SendBatchArgs): ToolResult {
  const messagesOf: BatchMessageArg[][] = [];
  for (const item of args.items) {
    if (item.text !== undefined && item.messages !== undefined) return toolError(`thread_id=${item.thread_id}: dùng \`text\` HOẶC \`messages\`, không cả hai.`);
    const list = item.messages ?? (item.text !== undefined ? [{ text: item.text }] : []);
    if (list.length === 0) return toolError(`thread_id=${item.thread_id}: chưa có tin nào để gửi.`);
    messagesOf.push(list);
  }

  const files = resolveAllFiles(ctx, messagesOf);
  if ("error" in files) return toolError(files.error);
  let stagedDir: string | null = null;
  let staged = new Map<string, OutboxFile>();
  if (files.all.length > 0) {
    if (!ctx.outboxFilesDir || !ctx.mediaRoot) return toolError("Chưa có chỗ cất file gửi lô của nick này.");
    sweepStagedFiles(ctx.db, ctx.outboxFilesDir);
    try {
      const r = stageFilesForLater(files.all, { mediaRoot: ctx.mediaRoot, stagingDir: ctx.outboxFilesDir });
      stagedDir = r.stagedDir;
      staged = new Map(files.all.map((f, i) => [f.path, r.files[i]!]));
    } catch (err) {
      return toolError(`Không chép được file để gửi lô: ${String((err as Error).message ?? err)}`);
    }
  }

  const scheduled = Boolean(args.send_date || args.send_time);
  const r = enqueueBatch(ctx, {
    items: args.items.map((item, i) => ({
      threadId: item.thread_id,
      parts: messagesOf[i]!.map((m, j): BatchPart => ({
        ...formattedText(m.text ?? ""),
        // Chỉ đổi đường dẫn sang bản chép; loại (ảnh / thẻ file) giữ theo từng tin
        files: files.perMessage[i]![j]!.map((f) => ({ ...f, path: staged.get(f.path)?.path ?? f.path })),
      })),
    })),
    when: scheduled ? "schedule" : "now",
    sendDate: args.send_date,
    sendTime: args.send_time,
    note: args.note,
    createdBy: "mcp",
  });
  if (!r.ok) {
    if (stagedDir) removePathSync(stagedDir, { recursive: true, force: true });
    return toolError(r.error);
  }
  const start = r.notBefore ? `bắt đầu sau ${formatLocalTime(r.notBefore, ctx.env.ARCHIVE_TIMEZONE)}` : "bắt đầu ngay";
  const multi = messagesOf.some((m) => m.length > 1);
  return toolOk(
    `Đã xếp lô ${args.items.length} người, ${r.ids.length} tin (${start}): ${r.ids.map((id) => `#${id}`).join(", ")}. ` +
      (multi ? "Mỗi người nhận đủ chuỗi tin liền nhau (cách vài giây), rồi mới nghỉ theo nhịp lô sang người kế tiếp. " : "Daemon gửi từng người có nhịp. ") +
      "Chỉ gửi trong khung giờ của lô; theo dõi bằng list_outbox." +
      (r.warnings.length ? `\nLưu ý: ${r.warnings.join("; ")}.` : ""),
  );
}

/** File của từng tin (theo người, theo tin) + danh sách file khác nhau của cả lô (để chép một lần) */
function resolveAllFiles(ctx: SendToolContext, messagesOf: BatchMessageArg[][]): { perMessage: OutboxFile[][][]; all: OutboxFile[] } | { error: string } {
  const all = new Map<string, OutboxFile>();
  const perMessage: OutboxFile[][][] = [];
  for (const messages of messagesOf) {
    const row: OutboxFile[][] = [];
    for (const m of messages) {
      if (!m.file_paths?.length && !m.attachment_ids?.length) {
        row.push([]);
        continue;
      }
      if (!ctx.mediaRoot) return { error: "Chưa có nick Zalo nào để gửi file." };
      const r = resolveOutboxFiles(ctx.db, { mediaRoot: ctx.mediaRoot, dataDir: resolveDataDir(ctx.env) }, { paths: m.file_paths, attachmentIds: m.attachment_ids });
      if ("error" in r) return { error: r.error };
      // as_file: ảnh / video cũng đi thành thẻ file, như send_file
      const files = m.as_file ? r.files.map((f) => ({ ...f, kind: "file" as const })) : r.files;
      for (const f of files) all.set(f.path, f);
      row.push(files);
    }
    perMessage.push(row);
  }
  return { perMessage, all: [...all.values()] };
}
