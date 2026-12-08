import type { API } from "zca-js";
import type { ThreadKind } from "../archive/archived-message-types.js";

/** Kết quả chuyển tiếp tới MỘT nơi trong lượt: mã tin Zalo trả, hoặc Zalo từ chối nơi đó (kèm mã lỗi nếu có) */
export type ForwardTargetResult = { ok: true; msgId: string } | { ok: false; code: string | null };
export type ForwardManyRequest = {
  threadType: ThreadKind;
  threadIds: string[];
  /** Loại tin Zalo (chữ = "1"), xem outbox-zalo-forward-content.ts */
  msgType: string;
  /** Nội dung tin chuyển tiếp: chữ = `{ message }` */
  msgInfo: Record<string, unknown>;
};
/** Kết quả theo từng nơi; nơi Zalo không nhắc tới trong câu trả lời thì không có trong Map */
export type ForwardManyFn = (req: ForwardManyRequest) => Promise<Map<string, ForwardTargetResult>>;

/** Thứ zca-js đưa cho một API gắn thêm qua `api.custom` */
export type CustomApiArgs<P> = {
  ctx: { imei: string; loginInfo?: { zpw_service_map_v3?: Record<string, string[]> } };
  utils: {
    encodeAES: (data: string) => string | null;
    makeURL: (base: string, params?: Record<string, unknown>) => string;
    request: (url: string, init?: RequestInit) => Promise<Response>;
    resolve: (response: Response) => Promise<unknown>;
  };
  props: P;
};
type ForwardManyProps = ForwardManyRequest & { clientIds: string[] };
type ForwardManyData = { success?: Array<{ clientId?: unknown; msgId?: unknown }>; fail?: Array<{ clientId?: unknown; error_code?: unknown }> };

/** Mã phía máy (clientId) riêng cho từng nơi, tăng dần, không trùng giữa các lượt liền nhau */
let lastClientId = 0;
export function nextClientId(): string {
  lastClientId = Math.max(Date.now(), lastClientId + 1);
  return String(lastClientId);
}

/**
 * Chuyển tiếp một nội dung tới nhiều hội thoại trong MỘT lần gọi, đúng API mà hộp Chia sẻ của Zalo dùng (`/api/message/mforward`
 * cho người, `/api/group/mforward` cho nhóm; đo trên Zalo Web 2026-12-08: chữ đi đường này, `msgType` "1", `msgInfo` =
 * `{ message }`). zca-js có `forwardMessage` nhưng gán CÙNG một mã phía máy cho mọi nơi nên không biết mã tin của từng nơi;
 * ở đây mỗi nơi một mã riêng để ghép kết quả. Gắn vào instance zca-js qua `api.custom` như lệnh tra số.
 * - Zalo trả lời có lỗi chung (mã lỗi khác 0): zca-js ném `ZaloApiError` có mã - Zalo đã nhận yêu cầu, chưa gửi tin nào.
 * - Lỗi mạng: ném nguyên lỗi fetch, vòng gửi tự phân loại gửi lại được hay không.
 */
export function installForwardToManyApi(api: API): ForwardManyFn {
  const a = api as unknown as Record<string, unknown> & {
    custom: (name: string, fn: (args: CustomApiArgs<ForwardManyProps>) => Promise<unknown>) => void;
    zpwServiceMap?: Record<string, string[]>;
  };
  // `api.custom` tạo property không ghi đè được: mỗi instance chỉ gắn một lần
  if (typeof a.forwardToManyLikeShareDialog !== "function") {
    a.custom("forwardToManyLikeShareDialog", async ({ ctx, utils, props }) => {
      const fileDomain = a.zpwServiceMap?.file?.[0] ?? ctx.loginInfo?.zpw_service_map_v3?.file?.[0];
      if (!fileDomain) throw new Error("Thiếu file service domain");
      const group = props.threadType === "group";
      const common = { ttl: 0, msgType: props.msgType, totalIds: props.threadIds.length, msgInfo: JSON.stringify(props.msgInfo), decorLog: "null" };
      const params = group
        ? { grids: props.threadIds.map((grid, i) => ({ clientId: props.clientIds[i], grid, ttl: 0 })), ...common }
        : { toIds: props.threadIds.map((toUid, i) => ({ clientId: props.clientIds[i], toUid, ttl: 0 })), imei: ctx.imei, ...common };
      const encrypted = utils.encodeAES(JSON.stringify(params));
      if (!encrypted) throw new Error("Không mã hóa được params chuyển tiếp");
      const url = utils.makeURL(`${fileDomain}/api/${group ? "group" : "message"}/mforward`);
      return utils.resolve(await utils.request(url, { method: "POST", body: new URLSearchParams({ params: encrypted }) }));
    });
  }
  const call = a.forwardToManyLikeShareDialog as (props: ForwardManyProps) => Promise<unknown>;

  return async (req) => {
    const clientIds = req.threadIds.map(() => nextClientId());
    const data = ((await call({ ...req, clientIds })) ?? {}) as ForwardManyData;
    return matchForwardResults(req.threadIds, clientIds, data);
  };
}

/**
 * Ghép câu trả lời của Zalo với từng nơi theo mã phía máy. Một nơi duy nhất mà Zalo trả đúng một kết quả không kèm mã thì
 * vẫn nhận (Zalo có lúc bỏ trường này); còn lại nơi nào không ghép được thì để trống (vòng gửi coi là không rõ đã tới chưa).
 */
export function matchForwardResults(threadIds: string[], clientIds: string[], data: ForwardManyData): Map<string, ForwardTargetResult> {
  const out = new Map<string, ForwardTargetResult>();
  const success = Array.isArray(data.success) ? data.success : [];
  const fail = Array.isArray(data.fail) ? data.fail : [];
  const idOf = (v: unknown) => (v === undefined || v === null ? null : String(v));
  threadIds.forEach((threadId, i) => {
    const ok = success.find((s) => idOf(s.clientId) === clientIds[i]);
    const bad = fail.find((f) => idOf(f.clientId) === clientIds[i]);
    if (ok && idOf(ok.msgId)) out.set(threadId, { ok: true, msgId: idOf(ok.msgId)! });
    else if (bad) out.set(threadId, { ok: false, code: idOf(bad.error_code) });
  });
  if (threadIds.length === 1 && out.size === 0 && success.length === 1 && fail.length === 0 && idOf(success[0]!.msgId)) {
    out.set(threadIds[0]!, { ok: true, msgId: idOf(success[0]!.msgId)! });
  }
  return out;
}
