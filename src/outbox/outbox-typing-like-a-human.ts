import type { ThreadKind } from "../archive/archived-message-types.js";
import type { OutboxItem } from "../storage/outbox-store.js";

export type TypingFn = (threadId: string, threadType: ThreadKind) => Promise<void>;

/** zca-js không đặt timeout cho request; "đang soạn" treo thì bỏ qua, không treo vòng gửi */
const TYPING_TIMEOUT_MS = 10_000;

/**
 * Báo "đang soạn" rồi chờ một lúc theo độ dài tin, như người gõ thật. Hỏng / treo thì bỏ qua. Chuyển tiếp không gõ chữ nào
 * (như bấm Chia sẻ trên Zalo); tin kèm file và tin người dùng tự gõ trên dashboard đi ngay, không giả "đang soạn".
 */
export async function typeLikeAHuman(item: OutboxItem, sendTyping: TypingFn | undefined, sleep: (ms: number) => Promise<void>): Promise<void> {
  if (!sendTyping || item.forwardOf !== null || item.files.length > 0 || item.createdBy === "dashboard") return;
  try {
    await Promise.race([
      sendTyping(item.threadId, item.threadType),
      sleep(TYPING_TIMEOUT_MS).then(() => {
        throw new Error("typing timeout");
      }),
    ]);
  } catch {
    return;
  }
  // Tin lẻ người dùng đang chờ thì gõ ngắn; tin lô thì như người gõ thật
  const cap = item.mode === "single" ? 3_000 : 8_000;
  await sleep(Math.min(cap, 1_000 + item.text.length * 50));
}
