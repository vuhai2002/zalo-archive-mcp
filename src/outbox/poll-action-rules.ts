import type { PollView } from "../dashboard/poll-view-contract.js";
import type { CreatePollPayload } from "../storage/poll-request-store.js";

/**
 * Luật kiểm việc bình chọn trước khi ghi yêu cầu cho daemon (thuần, không đụng DB). Giới hạn độ dài / số phương án là của kho
 * (đủ rộng cho cách dùng thường ngày); Zalo chặt hơn thì Zalo từ chối và lỗi về nguyên văn.
 */
export const POLL_QUESTION_MAX = 200;
export const POLL_OPTION_MAX = 100;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 30;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** Bỏ khoảng trắng thừa hai đầu, gộp dòng; phương án trùng (không kể hoa thường) chỉ giữ một */
function cleanOptions(options: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of options) {
    const o = raw.replace(/\s+/g, " ").trim();
    const key = o.toLocaleLowerCase("vi");
    if (!o || seen.has(key)) continue;
    seen.add(key);
    out.push(o);
  }
  return out;
}

function checkOptionTexts(options: string[]): string | null {
  const long = options.find((o) => o.length > POLL_OPTION_MAX);
  return long ? `Phương án "${long.slice(0, 30)}..." dài quá ${POLL_OPTION_MAX} ký tự.` : null;
}

/** Hạn bình chọn (`expiresAt`) đã đổi sang ISO trước khi kiểm */
export function checkCreatePoll(input: CreatePollPayload, nowMs: number): Result<CreatePollPayload> {
  const question = input.question.trim();
  if (!question) return { ok: false, error: "Chưa có câu hỏi bình chọn." };
  if (question.length > POLL_QUESTION_MAX) return { ok: false, error: `Câu hỏi dài quá ${POLL_QUESTION_MAX} ký tự.` };
  const options = cleanOptions(input.options);
  if (options.length < POLL_MIN_OPTIONS) return { ok: false, error: `Cần ít nhất ${POLL_MIN_OPTIONS} phương án khác nhau.` };
  if (options.length > POLL_MAX_OPTIONS) return { ok: false, error: `Tối đa ${POLL_MAX_OPTIONS} phương án.` };
  const tooLong = checkOptionTexts(options);
  if (tooLong) return { ok: false, error: tooLong };
  if (input.expiresAt !== null && Date.parse(input.expiresAt) <= nowMs) return { ok: false, error: "Hạn bình chọn đã qua." };
  return { ok: true, value: { ...input, question, options } };
}

/** Bình chọn: mã phương án phải có trong cuộc, bình chọn chưa khóa / hết hạn, một phương án nếu không cho chọn nhiều */
export function checkVote(view: PollView, optionIds: number[], nowMs: number): Result<number[]> {
  const closed = closedReason(view, nowMs);
  if (closed) return { ok: false, error: closed };
  const ids = [...new Set(optionIds)];
  const known = new Set(view.options.map((o) => o.id));
  const unknown = ids.find((id) => !known.has(id));
  if (unknown !== undefined) return { ok: false, error: `Phương án mã ${unknown} không có trong bình chọn này.` };
  if (ids.length > 1 && !view.allowMultiChoices) return { ok: false, error: "Bình chọn này chỉ cho chọn MỘT phương án." };
  return { ok: true, value: ids };
}

/** Thêm phương án: chưa khóa, chữ mới không trùng phương án có sẵn. Lựa chọn hiện có của mình giữ nguyên */
export function checkAddOptions(view: PollView, options: string[], nowMs: number): Result<{ options: string[]; votedOptionIds: number[] }> {
  const closed = closedReason(view, nowMs);
  if (closed) return { ok: false, error: closed };
  const existing = new Set(view.options.map((o) => o.content.trim().toLocaleLowerCase("vi")));
  const fresh = cleanOptions(options).filter((o) => !existing.has(o.toLocaleLowerCase("vi")));
  if (fresh.length === 0) return { ok: false, error: "Không có phương án mới (trống hoặc trùng phương án đã có)." };
  if (view.options.length + fresh.length > POLL_MAX_OPTIONS) return { ok: false, error: `Bình chọn tối đa ${POLL_MAX_OPTIONS} phương án.` };
  const tooLong = checkOptionTexts(fresh);
  if (tooLong) return { ok: false, error: tooLong };
  return { ok: true, value: { options: fresh, votedOptionIds: view.options.filter((o) => o.votedByMe).map((o) => o.id) } };
}

/** Lý do không bình chọn / thêm phương án được nữa, hoặc null */
export function closedReason(view: PollView, nowMs: number): string | null {
  if (view.closed) return "Bình chọn đã bị khóa.";
  if (view.expiresAt && Date.parse(view.expiresAt) <= nowMs) return "Bình chọn đã hết hạn.";
  return null;
}
