import { ZaloApiError, type API } from "zca-js";
import type { ThreadKind } from "../archive/archived-message-types.js";
import { readRenewReply, type MediaUrlBag } from "../media/media-link-renewal-request.js";
import type { RenewLinkReplyWaiter } from "./renew-link-control-listener.js";
import { nextClientId, type CustomApiArgs } from "./zca-forward-to-many-api.js";
import { installRenewMediaLinkApi, type RenewMediaLinkInput } from "./zca-renew-media-link-api.js";

/** Ảnh của tin gốc, đọc từ `content` Zalo đã trả cho tin đó (xem outbox-zalo-forward-content.ts) */
export type ForwardPhotoSource = { oriUrl: string; thumbUrl: string; hdUrl: string; width: number; height: number; hdSize: number | null };
export type ForwardPhotoRequest = { threadType: ThreadKind; threadId: string; isMyDocuments: boolean; photo: ForwardPhotoSource };
/** `sent: false` = Zalo không cấp được link mới, CHƯA có gì được gửi tới nơi này: gửi kiểu thường được mà không sợ trùng */
export type ForwardPhotoResult = { sent: true; msgId: string | null } | { sent: false; reason: string };
export type ForwardPhotoFn = (req: ForwardPhotoRequest) => Promise<ForwardPhotoResult>;

type RenewedLinks = { oriUrl: string; hdUrl: string; thumbUrl: string };

/** Mã loại "chuyển tiếp ảnh" của Zalo Web (dùng cho cả lệnh xin link lẫn lệnh chuyển tiếp) */
const FORWARD_PHOTO_MSG_TYPE = 2;
/** Nguồn gửi Zalo Web ghi cho lệnh chuyển tiếp */
const FORWARD_ZSOURCE = 702;
/** Chờ Zalo báo link mới qua websocket tối đa chừng này; quá thì coi như không cấp được */
const RENEW_WAIT_MS = 15_000;

/** Thông tin ảnh gốc theo thứ tự trường Zalo Web gửi; `isClone` chỉ có khi nơi nhận là My Documents */
export function forwardPhotoInfo(req: ForwardPhotoRequest): Record<string, string | number | null> {
  const p = req.photo;
  return {
    title: "",
    oriUrl: p.oriUrl,
    thumbUrl: p.thumbUrl,
    hdUrl: p.hdUrl,
    width: p.width,
    height: p.height,
    properties: null,
    ...(p.hdSize === null ? {} : { hdSize: p.hdSize }),
    ...(req.isMyDocuments ? { isClone: 1 } : {}),
    url: p.oriUrl,
  };
}

/** Lệnh xin Zalo cấp link ảnh mới cho MỘT nơi nhận; nhóm và My Documents đều đánh dấu `isGroup` như Zalo Web */
export function renewInputOf(req: ForwardPhotoRequest, clientId: string): RenewMediaLinkInput {
  return {
    threadId: req.threadId,
    isGroup: req.threadType === "group" || req.isMyDocuments,
    mediaType: FORWARD_PHOTO_MSG_TYPE,
    msgInfo: forwardPhotoInfo(req),
    clientId,
  };
}

/** Tham số lệnh chuyển tiếp ảnh với link mới (`/api/message/forward` cho người, `/api/group/forward` cho nhóm) */
export function forwardPhotoParams(req: ForwardPhotoRequest, links: RenewedLinks, clientId: string, imei: string): Record<string, unknown> {
  const msgInfo = JSON.stringify({ ...forwardPhotoInfo(req), ...links, normalUrl: "" });
  const common = { ttl: 0, zsource: FORWARD_ZSOURCE, msgType: FORWARD_PHOTO_MSG_TYPE, clientId, msgInfo };
  return req.threadType === "group" ? { grid: req.threadId, visibility: 0, ...common } : { toId: req.threadId, imei, ...common };
}

function linksOf(bag: MediaUrlBag): RenewedLinks | null {
  const oriUrl = bag.normalUrl ?? bag.hdUrl;
  return oriUrl ? { oriUrl, hdUrl: bag.hdUrl ?? "", thumbUrl: bag.thumbUrl ?? "" } : null;
}

export type ForwardPhotoSteps = {
  /** Lệnh `renewlink` (zca-renew-media-link-api.ts) */
  renew: (input: RenewMediaLinkInput) => Promise<unknown>;
  /** Lệnh chuyển tiếp với link mới; trả phần `data` Zalo trả (có `msgId`) */
  forward: (req: ForwardPhotoRequest, links: RenewedLinks, clientId: string) => Promise<unknown>;
  /** Nơi nhận link Zalo hẹn trả sau qua websocket (renew-link-control-listener.ts) */
  replies: RenewLinkReplyWaiter;
  waitMs?: number;
};

/**
 * Chuyển tiếp MỘT ảnh tới một nơi như hộp Chia sẻ của Zalo Web (đo 2026-12-08): không tải ảnh lên lại, mà (1) xin Zalo cấp
 * link ảnh mới dành cho nơi nhận - Zalo trả link ngay hoặc hẹn trả sau qua websocket, (2) gửi lệnh chuyển tiếp kèm link mới.
 * Zalo Web cũng làm riêng từng nơi (không gộp nhiều nơi vào một lần gọi như tin chữ).
 * - Bước 1 không xong (link gốc hết hạn, Zalo trả mã lỗi, hết giờ chờ): trả `sent: false`.
 * - Lỗi mạng ở bước nào, hay Zalo trả mã lỗi ở bước 2: ném nguyên lỗi cho vòng gửi phân loại.
 */
export async function forwardPhotoByRenewLink(req: ForwardPhotoRequest, s: ForwardPhotoSteps): Promise<ForwardPhotoResult> {
  const clientId = nextClientId();
  // Link trả sau được ghép theo link gốc đã gửi: đăng ký chờ TRƯỚC khi gọi, sự kiện có thể về trước cả câu trả lời
  const pending = s.replies.expect([req.photo.oriUrl]);
  let bag: MediaUrlBag;
  try {
    const reply = readRenewReply(await s.renew(renewInputOf(req, clientId)));
    if (reply?.kind === "urls") {
      pending.cancel();
      bag = reply.bag;
    } else if (reply?.kind === "async") {
      const later = await pending.wait(s.waitMs ?? RENEW_WAIT_MS);
      if (!later) return { sent: false, reason: "hết giờ chờ Zalo cấp link ảnh mới" };
      if (!later.ok) return { sent: false, reason: `Zalo không cấp link ảnh mới (${later.error})` };
      bag = later.bag;
    } else {
      pending.cancel();
      return { sent: false, reason: "Zalo trả lời lệnh cấp link ảnh mới không rõ nghĩa" };
    }
  } catch (err) {
    pending.cancel();
    if (err instanceof ZaloApiError && err.code !== null) return { sent: false, reason: `Zalo không cấp link ảnh mới (mã lỗi ${err.code} - ${err.message})` };
    throw err;
  }
  const links = linksOf(bag);
  if (!links) return { sent: false, reason: "Zalo cấp link ảnh mới thiếu link chính" };

  const data = ((await s.forward(req, links, clientId)) ?? {}) as { msgId?: unknown };
  return { sent: true, msgId: data.msgId === undefined || data.msgId === null ? null : String(data.msgId) };
}

type ForwardStepProps = { req: ForwardPhotoRequest; links: RenewedLinks; clientId: string };

/** Gắn lệnh chuyển tiếp ảnh vào instance zca-js (qua `api.custom`, như lệnh xin link) và trả hàm chuyển tiếp trọn hai bước */
export function installForwardPhotoApi(api: API, replies: RenewLinkReplyWaiter): ForwardPhotoFn {
  const a = api as unknown as Record<string, unknown> & {
    custom: (name: string, fn: (args: CustomApiArgs<ForwardStepProps>) => Promise<unknown>) => void;
    zpwServiceMap?: Record<string, string[]>;
  };
  // `api.custom` tạo property không ghi đè được: mỗi instance chỉ gắn một lần
  if (typeof a.forwardPhotoWithRenewedLink !== "function") {
    a.custom("forwardPhotoWithRenewedLink", async ({ ctx, utils, props }) => {
      const fileDomain = a.zpwServiceMap?.file?.[0] ?? ctx.loginInfo?.zpw_service_map_v3?.file?.[0];
      if (!fileDomain) throw new Error("Thiếu file service domain");
      const encrypted = utils.encodeAES(JSON.stringify(forwardPhotoParams(props.req, props.links, props.clientId, ctx.imei)));
      if (!encrypted) throw new Error("Không mã hóa được params chuyển tiếp ảnh");
      const url = utils.makeURL(`${fileDomain}/api/${props.req.threadType === "group" ? "group" : "message"}/forward`);
      return utils.resolve(await utils.request(url, { method: "POST", body: new URLSearchParams({ params: encrypted }) }));
    });
  }
  const forwardStep = a.forwardPhotoWithRenewedLink as (props: ForwardStepProps) => Promise<unknown>;
  const steps: ForwardPhotoSteps = { renew: installRenewMediaLinkApi(api), forward: (req, links, clientId) => forwardStep({ req, links, clientId }), replies };
  return (req) => forwardPhotoByRenewLink(req, steps);
}
