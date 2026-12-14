import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import { notePollActivity, savePollSnapshot } from "../storage/poll-store.js";
import {
  markPollRequestDone,
  markPollRequestFailed,
  nextPollRequest,
  type AddPollOptionsPayload,
  type CreatePollPayload,
  type PollRequest,
  type VotePollPayload,
} from "../storage/poll-request-store.js";
import { getKillSwitch } from "../storage/send-control-store.js";
import { isPollPin, normalizePinList, pinResultNotice } from "./board-pin-list.js";

/**
 * Các lệnh Zalo cho bình chọn nhóm (daemon nối với zca-js). `create` trả chi tiết bình chọn vừa tạo (có `poll_id`); các lệnh
 * khác không cần trả gì - vòng này tự hỏi lại chi tiết sau khi làm.
 */
export type PollZaloCalls = {
  create: (groupId: string, p: CreatePollPayload) => Promise<unknown>;
  vote: (pollId: number, optionIds: number[]) => Promise<unknown>;
  addOptions: (pollId: number, p: AddPollOptionsPayload) => Promise<unknown>;
  lock: (pollId: number) => Promise<unknown>;
  share: (pollId: number) => Promise<unknown>;
  detail: (pollId: number) => Promise<unknown>;
  /** Nhóm đang ghim gì (để biết bình chọn tạo kèm ghim có được ghim thật không) */
  pinnedTopics?: (groupId: string) => Promise<unknown>;
};

const INTERVAL_MS = 500;

/**
 * Làm việc bình chọn người dùng yêu cầu (MCP / dashboard) bằng phiên Zalo đang chạy. Khóa khẩn cấp và nick Chỉ đọc chặn luôn;
 * listener đang rớt thì để yêu cầu chờ (nơi yêu cầu hết giờ chờ sẽ tự bỏ). Làm xong thì hỏi lại chi tiết bình chọn và lưu,
 * để nơi yêu cầu trả kết quả mới ngay. Hỏng thì chỉ đánh lỗi yêu cầu đó và trả lỗi Zalo nguyên văn (không bật khóa khẩn cấp:
 * lỗi hay gặp là nhóm chỉ cho trưởng / phó nhóm tạo bình chọn, hoặc chỉ người tạo được khóa - không phải dấu hiệu bị chặn).
 */
export class PollActionLoop {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly d: { db: DatabaseSync; log: Logger; zalo: PollZaloCalls; isReadOnly: () => boolean; isListenerConnected: () => boolean; now?: () => Date },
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
      const req = nextPollRequest(db);
      if (!req) return;
      if (this.d.isReadOnly()) return void markPollRequestFailed(db, req.id, "Nick đang ở chế độ Chỉ đọc - không làm việc bình chọn.");
      const kill = getKillSwitch(db);
      if (kill.killed) return void markPollRequestFailed(db, req.id, `Khóa khẩn cấp đang bật (${kill.reason ?? "không rõ lý do"}).`);
      if (!this.d.isListenerConnected()) return;
      try {
        const { pollId, notice } = await this.perform(req);
        await this.refreshDetail(pollId, req.groupId);
        markPollRequestDone(db, req.id, notice ? { pollId, notice } : { pollId }, this.nowIso());
        log.info({ id: req.id, action: req.action, pollId }, "Đã làm việc bình chọn");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        markPollRequestFailed(db, req.id, `Zalo không nhận: ${message}`);
        log.warn({ id: req.id, action: req.action, err }, "Việc bình chọn hỏng");
      }
    } finally {
      this.running = false;
    }
  }

  /** Gọi Zalo; trả mã bình chọn (bình chọn vừa tạo: lấy trong câu trả lời của Zalo) và lời nhắn thêm cho người dùng nếu có */
  private async perform(req: PollRequest): Promise<{ pollId: string; notice?: string }> {
    const z = this.d.zalo;
    if (req.action === "create") {
      const pin = (req.payload as CreatePollPayload).pin;
      const before = pin ? await this.pinnedOrNull(req.groupId) : null;
      const created = (await z.create(req.groupId, req.payload as CreatePollPayload)) as { poll_id?: unknown } | null;
      const pollId = created?.poll_id;
      if (typeof pollId !== "number" && typeof pollId !== "string") throw new Error("Zalo không trả mã bình chọn vừa tạo");
      // Lưu ngay chi tiết Zalo trả: kể cả khi hỏi lại hỏng, nơi yêu cầu vẫn có kết quả
      this.saveDetail(String(pollId), req.groupId, created);
      const notice = pin ? await this.checkPinned(req.groupId, String(pollId), before) : null;
      return notice ? { pollId: String(pollId), notice } : { pollId: String(pollId) };
    }
    const pollId = Number(req.pollId);
    if (req.action === "vote") await z.vote(pollId, (req.payload as VotePollPayload).optionIds);
    else if (req.action === "add_options") await z.addOptions(pollId, req.payload as AddPollOptionsPayload);
    else if (req.action === "lock") await z.lock(pollId);
    else await z.share(pollId);
    return { pollId: String(req.pollId) };
  }

  /** Zalo không báo lỗi khi không ghim: hỏi danh sách ghim của nhóm để biết, không ghim được thì có lời nhắn cho người dùng */
  private async checkPinned(groupId: string, pollId: string, before: unknown): Promise<string | null> {
    if (!this.d.zalo.pinnedTopics) return null;
    try {
      const after = normalizePinList(await this.d.zalo.pinnedTopics(groupId));
      return pinResultNotice(before === null ? null : normalizePinList(before), after, isPollPin(pollId), "bình chọn này");
    } catch (err) {
      this.d.log.warn({ pollId, err: err instanceof Error ? err.message : String(err) }, "Hỏi danh sách ghim hỏng");
      return "Không kiểm được bình chọn đã được ghim chưa - xem trên Zalo.";
    }
  }

  /** Danh sách ghim trước khi tạo (để biết Zalo có bỏ ghim mục cũ không); hỏng thì thôi, không cản việc tạo */
  private async pinnedOrNull(groupId: string): Promise<unknown> {
    try {
      return (await this.d.zalo.pinnedTopics?.(groupId)) ?? null;
    } catch {
      return null;
    }
  }

  /** Hỏi lại chi tiết; hỏng thì giữ chi tiết cũ (việc chính đã xong, vòng lấy chi tiết định kỳ sẽ cập nhật sau) */
  private async refreshDetail(pollId: string, groupId: string): Promise<void> {
    try {
      this.saveDetail(pollId, groupId, await this.d.zalo.detail(Number(pollId)));
    } catch (err) {
      this.d.log.warn({ pollId, err: err instanceof Error ? err.message : String(err) }, "Hỏi lại chi tiết bình chọn hỏng");
    }
  }

  private saveDetail(pollId: string, groupId: string, detail: unknown): void {
    const at = this.nowIso();
    const question = (detail as { question?: unknown } | null)?.question;
    notePollActivity(this.d.db, { pollId, groupId, question: typeof question === "string" ? question : "", at });
    savePollSnapshot(this.d.db, pollId, { detailJson: JSON.stringify(detail), error: null, fetchedAt: at });
  }

  private nowIso(): string {
    return (this.d.now ?? (() => new Date()))().toISOString();
  }
}
