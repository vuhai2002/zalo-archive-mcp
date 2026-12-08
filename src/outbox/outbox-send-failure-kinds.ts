/**
 * Phân loại lỗi khi gửi một mục hàng đợi, để vòng gửi biết lỗi nào THỬ LẠI an toàn và lỗi nào phải dừng hẳn.
 *
 * - Lỗi mạng xảy ra TRƯỚC khi yêu cầu rời máy (không phân giải được tên miền, không nối được tới máy chủ): Zalo chưa nhận gì,
 *   gửi lại không thể thành hai lần. Hay gặp nhất lúc máy vừa ngủ dậy, mạng chưa lên. Chỉ tính khi CHƯA phần nào của tin được
 *   gửi (tin kèm file gửi nhiều lần: hỏng sau khi ảnh đã đi thì là `PartlySentError`, không thử lại).
 * - Lỗi đứt giữa chừng (kết nối bị ngắt sau khi đã gửi yêu cầu, quá thời gian chờ trả lời...): không rõ Zalo đã nhận chưa, KHÔNG
 *   thử lại - gửi hai lần trên nick chính tệ hơn thiếu một tin.
 * - Zalo trả "thành công" mà không có mã tin (`ZaloNoMsgIdError`): tin có thể không tới, thường là dấu hiệu Zalo đang chặn bớt
 *   vì gửi dồn dập.
 */

/** Mã lỗi của Node / undici chỉ xảy ra trong lúc dò tên miền hoặc mở kết nối - lúc đó chưa byte nào của yêu cầu được gửi */
const NOT_SENT_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "ENETDOWN", "UND_ERR_CONNECT_TIMEOUT"]);

/** Tin kèm file: một phần (ảnh / file / video) đã gửi được rồi mới hỏng - không được gửi lại cả mục */
export class PartlySentError extends Error {
  constructor(cause: unknown) {
    super(`Đã gửi được một phần (ảnh / file) trước khi hỏng: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "PartlySentError";
  }
}

export const NO_MSG_ID_HINT =
  "thường là dấu hiệu Zalo đang chặn bớt vì gửi nhiều tin dồn dập, tin này có thể chưa tới người nhận. Nghỉ một lúc (vd 15-30 phút) rồi mới mở khóa, và giãn nhịp gửi";

/** Zalo trả lời gửi được nhưng không kèm mã tin. `raw`: phản hồi gốc (ghi log để tra) */
export class ZaloNoMsgIdError extends Error {
  constructor(
    what: string,
    readonly raw: unknown,
  ) {
    super(`Zalo không trả mã tin cho ${what} - ${NO_MSG_ID_HINT}.`);
    this.name = "ZaloNoMsgIdError";
  }
}

const codeOf = (e: unknown): string | undefined =>
  e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : undefined;

/** Mã lỗi mạng của một lỗi: chính nó, nguyên nhân của nó (fetch của Node bọc lỗi thật trong `cause`), và từng lỗi con */
function networkCodes(err: unknown, depth = 0): string[] {
  if (!err || typeof err !== "object" || depth > 3) return [];
  const own = codeOf(err);
  const children = (err as { errors?: unknown }).errors;
  if (Array.isArray(children) && children.length > 0) return children.flatMap((c) => networkCodes(c, depth + 1));
  if (own) return [own];
  return networkCodes((err as { cause?: unknown }).cause, depth + 1);
}

/** Lỗi mạng mà yêu cầu chắc chắn CHƯA rời máy, và chưa phần nào của tin được gửi: trả tin về hàng đợi để gửi lại an toàn */
export function isNotSentNetworkError(err: unknown): boolean {
  if (err instanceof PartlySentError || err instanceof ZaloNoMsgIdError) return false;
  const codes = networkCodes(err);
  return codes.length > 0 && codes.every((c) => NOT_SENT_CODES.has(c));
}

/** Phản hồi gốc rút gọn để ghi log (không đưa vào DB) */
export function shortRaw(raw: unknown, max = 500): string {
  let s: string;
  try {
    s = JSON.stringify(raw) ?? String(raw);
  } catch {
    s = String(raw);
  }
  return s.length > max ? `${s.slice(0, max)}...` : s;
}
