/** Dựng vòng gửi chạy trên DB trong bộ nhớ cho test: hàm gửi giả ghi lại từng tin, đồng hồ chỉnh tay */
import { parseEnv } from "../config/env-schema.js";
import { createSilentLogger } from "../shared/logger.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import { enqueueOutboxItem, type OutboxMode } from "../storage/outbox-store.js";
import { replaceFriendDirectory } from "../storage/thread-directory-store.js";
import { OutboxSender, type SendTextFn, type TypingFn } from "./outbox-sender-loop.js";

const env = parseEnv({});
// 10:00 giờ VN
export const AT_10AM = new Date("2026-10-28T03:00:00.000Z");

export function setupOutboxSender(opts: { now?: Date; connected?: boolean; send?: SendTextFn; typing?: TypingFn } = {}) {
  const db = openArchiveDatabase(":memory:");
  replaceFriendDirectory(db, [
    { threadId: "u-lan", name: "Lan" },
    { threadId: "u-binh", name: "Bình" },
  ]);
  const sent: Array<[string, string]> = [];
  let clock = opts.now ?? AT_10AM;
  let readOnly = false;
  const sender = new OutboxSender({
    db,
    env,
    log: createSilentLogger(),
    sendText:
      opts.send ??
      (async (threadId, _type, text) => {
        sent.push([threadId, text]);
        return { msgId: String(1000 + sent.length) };
      }),
    forwardText: async (threadId, _type, text) => {
      sent.push([threadId, `[chuyển tiếp] ${text}`]);
      return { msgId: String(1000 + sent.length) };
    },
    sendTyping: opts.typing ?? (async () => {}),
    sleep: async () => {},
    isListenerConnected: () => opts.connected ?? true,
    isReadOnly: () => readOnly,
    now: () => clock,
    random: () => 0,
  });
  const queue = (threadId: string, text: string, mode: OutboxMode = "single") =>
    enqueueOutboxItem(db, {
      threadId,
      threadType: "user",
      text,
      mode,
      notBefore: null,
      batchId: mode === "batch" ? "b1" : null,
      createdBy: "mcp",
      note: null,
      status: "approved",
    });
  return {
    db,
    sender,
    sent,
    queue,
    advance: (ms: number) => (clock = new Date(clock.getTime() + ms)),
    setReadOnly: (v: boolean) => (readOnly = v),
  };
}

