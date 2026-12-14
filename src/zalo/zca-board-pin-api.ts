import type { API } from "zca-js";
import type { CustomApiArgs } from "./zca-forward-to-many-api.js";

/**
 * Ghim / bỏ ghim trên bảng tin của hội thoại, như Zalo Web (zca-js 2.2.0 không có): nhóm dùng dịch vụ `group_board`, 1-1 dùng
 * `friend_board`. Tin ghim là mục loại 2 (`params` nêu tin); bình chọn là mục loại 3 mang chính mã bình chọn - kho chỉ ghim được
 * bình chọn lúc tạo (`pinAct` của lệnh tạo). Ghim bình chọn CÓ SẴN: `topic/createv2` loại 3 làm Zalo gắn vào bảng tin một mục lạ
 * không bỏ ghim được, `topic/updatev2` bị từ chối (không đủ quyền), `pinv2` không nhận tham số nào - KHÔNG thử lại. Gắn vào instance
 * zca-js qua `api.custom` như các lệnh khác của kho; mỗi lệnh trả nguyên câu trả lời của Zalo.
 */
export type BoardPinCalls = {
  list: (threadId: string, isGroup: boolean) => Promise<unknown>;
  pinMessage: (threadId: string, isGroup: boolean, params: string) => Promise<unknown>;
  unpin: (threadId: string, isGroup: boolean, topic: { topicId: string; type: number }, version: number) => Promise<unknown>;
};

/** Màu Zalo Web dùng cho mục ghim khi máy chủ không gửi bảng màu (#222222) và biểu tượng ghim */
const DEFAULT_TOPIC_COLOR = -14540254;
const PIN_EMOJI = "📌";

type Ctx = CustomApiArgs<unknown>["ctx"] & { settings?: { group?: { topic_colors?: unknown[] } }; language?: string };
type Utils = CustomApiArgs<unknown>["utils"];
type Raw = { name: string; props: Record<string, unknown> };

export function installBoardPinApi(api: API): BoardPinCalls {
  const a = api as unknown as Record<string, unknown> & {
    custom: (name: string, fn: (args: CustomApiArgs<Raw>) => Promise<unknown>) => void;
    zpwServiceMap?: Record<string, string[]>;
    getFriendBoardList: (conversationId: string) => Promise<unknown>;
  };
  const domain = (ctx: Ctx, key: "group_board" | "friend_board") => {
    const d = a.zpwServiceMap?.[key]?.[0] ?? ctx.loginInfo?.zpw_service_map_v3?.[key]?.[0];
    if (!d) throw new Error(`Thiếu ${key} service domain`);
    return d;
  };
  const color = (ctx: Ctx) => {
    const c = ctx.settings?.group?.topic_colors?.[0];
    return typeof c === "number" && Number.isFinite(c) ? c : DEFAULT_TOPIC_COLOR;
  };
  const send = async (utils: Utils, url: string, params: Record<string, unknown>, method: "GET" | "POST") => {
    const enc = utils.encodeAES(JSON.stringify(params));
    if (!enc) throw new Error("Không mã hóa được params bảng tin");
    const res = method === "GET"
      ? await utils.request(utils.makeURL(url, { params: enc }), { method: "GET" })
      : await utils.request(utils.makeURL(url), { method: "POST", body: new URLSearchParams({ params: enc }) });
    return utils.resolve(res);
  };

  // Một lệnh tùy biến cho mọi việc bảng tin (api.custom tạo property không ghi đè được: gắn một lần mỗi instance)
  if (typeof a.boardPinRaw !== "function") {
    a.custom("boardPinRaw", async ({ ctx: c, utils, props }) => {
      const ctx = c as Ctx;
      const p = props.props;
      const imei = ctx.imei;
      const topic = { color: color(ctx), emoji: PIN_EMOJI, startTime: -1, duration: -1, params: p.params, repeat: 0, src: -1, pinAct: 1 };
      switch (props.name) {
        case "groupList":
          return send(utils, `${domain(ctx, "group_board")}/api/board/pin/list`, { groupId: p.groupId, boardVersion: 0, imei }, "GET");
        case "groupPinMessage":
          return send(utils, `${domain(ctx, "group_board")}/api/board/topic/createv2`, { grid: p.groupId, type: 2, ...topic, imei }, "POST");
        case "groupUnpin":
          return send(utils, `${domain(ctx, "group_board")}/api/board/unpinv2`, { grid: p.groupId, imei, topic: { topicId: p.topicId, topicType: p.type }, boardVersion: p.version }, "GET");
        case "friendPinMessage":
          return send(utils, `${domain(ctx, "friend_board")}/api/friendboard/create`, { conversationId: p.threadId, topic: { ...topic, type: 2 }, version: p.version, lang: ctx.language ?? "vi", imei }, "GET");
        case "friendUnpin":
          return send(utils, `${domain(ctx, "friend_board")}/api/friendboard/multi_unpin`, { conversationId: p.threadId, topics: [{ topicId: p.topicId, topicType: p.type }], version: p.version, lang: ctx.language ?? "vi", imei }, "GET");
        default:
          throw new Error(`Lệnh bảng tin lạ: ${props.name}`);
      }
    });
  }
  const raw = (name: string, props: Record<string, unknown>) => (a.boardPinRaw as (p: Raw) => Promise<unknown>)({ name, props });
  const friendVersion = async (threadId: string) => Number((await a.getFriendBoardList(threadId) as { version?: unknown } | null)?.version) || 0;

  return {
    list: (threadId, isGroup) => (isGroup ? raw("groupList", { groupId: threadId }) : a.getFriendBoardList(threadId)),
    pinMessage: async (threadId, isGroup, params) =>
      isGroup ? raw("groupPinMessage", { groupId: threadId, params }) : raw("friendPinMessage", { threadId, params, version: await friendVersion(threadId) }),
    unpin: (threadId, isGroup, t, version) =>
      isGroup
        ? raw("groupUnpin", { groupId: threadId, topicId: t.topicId, type: t.type, version })
        : raw("friendUnpin", { threadId, topicId: t.topicId, type: t.type, version }),
  };
}
