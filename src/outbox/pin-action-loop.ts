import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import { getKillSwitch } from "../storage/send-control-store.js";
import {
  markPinRequestDone,
  markPinRequestFailed,
  nextPinRequest,
  type PinMessagePayload,
  type PinRequest,
  type UnpinPayload,
} from "../storage/pin-request-store.js";
import type { BoardPinCalls } from "../zalo/zca-board-pin-api.js";
import { isMessagePin, normalizePinList, pinResultNotice, type BoardPinList } from "./board-pin-list.js";

const INTERVAL_MS = 500;
/** Zalo: phiên bản bảng tin đã đổi (ai đó vừa ghim / bỏ ghim) - hỏi lại danh sách rồi thử lại một lần, như Zalo Web */
const INVALID_BOARD_VERSION = 183;

/** Kết quả daemon ghi cho nơi yêu cầu: danh sách ghim SAU khi làm và lời nhắn nếu có */
export type PinActionResult = { list: BoardPinList; notice?: string };

/**
 * Làm việc ghim người dùng yêu cầu qua MCP bằng phiên Zalo đang chạy. Xem danh sách chỉ đọc nên luôn làm; ghim / bỏ ghim bị
 * khóa khẩn cấp và nick Chỉ đọc chặn. Listener đang rớt thì để yêu cầu chờ (nơi yêu cầu hết giờ chờ sẽ tự bỏ). Hỏng thì chỉ
 * đánh lỗi yêu cầu đó, trả lỗi Zalo nguyên văn, không bật khóa khẩn cấp.
 */
export class PinActionLoop {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly d: { db: DatabaseSync; log: Logger; zalo: BoardPinCalls; isReadOnly: () => boolean; isListenerConnected: () => boolean; now?: () => Date },
  ) {}

  start(): void {
    this.timer ??= setInterval(() => void this.tick(), INTERVAL_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const { db, log } = this.d;
      const req = nextPinRequest(db);
      if (!req) return;
      if (req.action !== "list") {
        if (this.d.isReadOnly()) return void markPinRequestFailed(db, req.id, "Nick đang ở chế độ Chỉ đọc - không ghim / bỏ ghim.");
        const kill = getKillSwitch(db);
        if (kill.killed) return void markPinRequestFailed(db, req.id, `Khóa khẩn cấp đang bật (${kill.reason ?? "không rõ lý do"}).`);
      }
      if (!this.d.isListenerConnected()) return;
      try {
        markPinRequestDone(db, req.id, await this.perform(req), this.nowIso());
        log.info({ id: req.id, action: req.action }, "Đã làm việc ghim");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        markPinRequestFailed(db, req.id, `Zalo không nhận: ${message}`);
        log.warn({ id: req.id, action: req.action, err }, "Việc ghim hỏng");
      }
    } finally {
      this.running = false;
    }
  }

  private list(req: PinRequest): Promise<BoardPinList> {
    return this.d.zalo.list(req.threadId, req.isGroup).then(normalizePinList);
  }

  private async perform(req: PinRequest): Promise<PinActionResult> {
    const z = this.d.zalo;
    if (req.action === "list") return { list: await this.list(req) };
    const before = await this.list(req);

    if (req.action === "unpin") {
      const { topicId } = req.payload as UnpinPayload;
      let board = before;
      for (let attempt = 0; ; attempt++) {
        const topic = board.pins.find((p) => p.topicId === topicId);
        if (!topic) throw new Error(`mục ghim ${topicId} không còn trong danh sách ghim (đã bỏ ghim rồi?)`);
        try {
          await z.unpin(req.threadId, req.isGroup, { topicId, type: topic.type }, board.version);
          break;
        } catch (err) {
          if (attempt > 0 || (err as { code?: unknown }).code !== INVALID_BOARD_VERSION) throw err;
          board = await this.list(req);
        }
      }
      return { list: await this.list(req) };
    }

    if (req.action !== "pin_message") throw new Error(`việc ghim lạ: ${req.action}`);
    const isTarget = isMessagePin((req.payload as PinMessagePayload).globalMsgId);
    if (before.pins.some(isTarget)) return { list: before, notice: "Tin này đang được ghim rồi." };
    await z.pinMessage(req.threadId, req.isGroup, (req.payload as PinMessagePayload).params);
    const after = await this.list(req);
    // Zalo nhận lệnh mà không ghim: báo lỗi, không nói "đã ghim"
    if (!after.pins.some(isTarget)) throw new Error("Zalo nhận lệnh nhưng không ghim tin này");
    const notice = pinResultNotice(before, after, isTarget, "tin này");
    return notice ? { list: after, notice } : { list: after };
  }

  private nowIso(): string {
    return (this.d.now ?? (() => new Date()))().toISOString();
  }
}
