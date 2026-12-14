import type { API } from "zca-js";
import type { CreatePollPayload } from "../storage/poll-request-store.js";
import type { CustomApiArgs } from "./zca-forward-to-many-api.js";

/**
 * Tạo bình chọn trong nhóm (`/api/poll/create` của dịch vụ nhóm), cùng tham số `createPoll` của zca-js nhưng cho chọn GHIM bình
 * chọn lên đầu trò chuyện (`pinAct`; zca-js luôn để false) như ô "Ghim lên đầu trò chuyện" của Zalo. Gắn vào instance zca-js
 * qua `api.custom` như các lệnh khác của kho. Trả chi tiết bình chọn Zalo trả (có `poll_id`).
 */
export type CreatePollFn = (groupId: string, p: CreatePollPayload) => Promise<unknown>;

type Props = { groupId: string; payload: CreatePollPayload };

/** Tham số Zalo nhận: hạn bình chọn là mốc giờ (ms), 0 = không hạn */
export function createPollParams(groupId: string, p: CreatePollPayload, imei: string): Record<string, unknown> {
  return {
    group_id: groupId,
    question: p.question,
    options: p.options,
    expired_time: p.expiresAt ? Date.parse(p.expiresAt) : 0,
    // Zalo nhận cờ ghim dạng số như ghi chú nhóm (1 = ghim); true / false bị bỏ qua lặng lẽ
    pinAct: p.pin ? 1 : 0,
    allow_multi_choices: p.allowMultiChoices,
    allow_add_new_option: p.allowAddNewOption,
    is_hide_vote_preview: p.hideVotePreview,
    is_anonymous: p.isAnonymous,
    poll_type: 0,
    src: 1,
    imei,
  };
}

export function installCreatePollApi(api: API): CreatePollFn {
  const a = api as unknown as Record<string, unknown> & {
    custom: (name: string, fn: (args: CustomApiArgs<Props>) => Promise<unknown>) => void;
    zpwServiceMap?: Record<string, string[]>;
  };
  // `api.custom` tạo property không ghi đè được: mỗi instance chỉ gắn một lần
  if (typeof a.createPollWithPin !== "function") {
    a.custom("createPollWithPin", async ({ ctx, utils, props }) => {
      const groupDomain = a.zpwServiceMap?.group?.[0] ?? ctx.loginInfo?.zpw_service_map_v3?.group?.[0];
      if (!groupDomain) throw new Error("Thiếu group service domain");
      const encrypted = utils.encodeAES(JSON.stringify(createPollParams(props.groupId, props.payload, ctx.imei)));
      if (!encrypted) throw new Error("Không mã hóa được params tạo bình chọn");
      const url = utils.makeURL(`${groupDomain}/api/poll/create`);
      return utils.resolve(await utils.request(url, { method: "POST", body: new URLSearchParams({ params: encrypted }) }));
    });
  }
  const call = a.createPollWithPin as (props: Props) => Promise<unknown>;
  return (groupId, payload) => call({ groupId, payload });
}
