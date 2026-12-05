import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { MAX_TEXT_LENGTH } from "../outbox/enqueue-outbox-request.js";
import { FORMAT_HELP } from "./send-text-format-help.js";
import { safeToolHandler, toolOk, type ToolResult } from "./tool-result.js";
import { chatPreviewOfMarkup } from "./zalo-text-chat-preview.js";

/**
 * Lệnh `preview_message`: dựng bản xem trước của một tin (chưa gửi, không ghi gì) để Claude dán vào khung chat cho người dùng
 * duyệt, gần như tin sẽ hiện trên Zalo (người dùng duyệt mẫu 05/12/2026). Kho tự dựng nên lần nào cũng giống nhau và tức thì,
 * Claude không phải tự nghĩ cách trình bày.
 */
export const PASTE_PREVIEW_NOTE =
  "Bản xem trước: DÁN NGUYÊN khối dưới vào phần trả lời cuối cùng cho người dùng duyệt (không viết lại, không bỏ vào khối code, " +
  "giữ các đoạn \\(\\color...\\): khung chat tô màu bằng chúng).";

export function previewWithNote(text: string): string {
  return `${PASTE_PREVIEW_NOTE}\n\n${chatPreviewOfMarkup(text)}`;
}

export function previewMessageTool(args: { text: string }): ToolResult {
  return toolOk(
    `${previewWithNote(args.text)}\n\nNgười dùng duyệt thì gửi ĐÚNG chữ vừa đưa vào lệnh này (send_message, send_file, send_batch, ` +
      "schedule_message, draft_message); bảo sửa thì sửa chữ rồi gọi lại lệnh này.",
  );
}

export function registerPreviewMessageTool(server: McpServer): void {
  server.registerTool(
    "preview_message",
    {
      description:
        "XEM TRƯỚC một tin (không gửi, không lưu) để người dùng duyệt ngay trong khung chat: kho dựng sẵn bản trình bày gần như " +
        "Zalo (đậm, màu chữ, cỡ chữ, danh sách). Dùng mỗi khi đưa bản soạn cho người dùng duyệt, rồi dán nguyên kết quả vào câu trả lời.",
      inputSchema: { text: z.string().min(1).max(MAX_TEXT_LENGTH).describe(`Đúng chữ sẽ gửi. ${FORMAT_HELP}`) },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    safeToolHandler((a) => previewMessageTool(a)),
  );
}
