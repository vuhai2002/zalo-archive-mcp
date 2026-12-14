import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import type { API } from "zca-js";
import { PollActionLoop } from "../outbox/poll-action-loop.js";
import { installBoardPinApi } from "../zalo/zca-board-pin-api.js";
import { installCreatePollApi } from "../zalo/zca-create-poll-api.js";

/** Gắn vào daemon: vòng làm việc bình chọn nhóm (tạo, bình chọn, thêm phương án, khóa, chia sẻ) bằng phiên Zalo đang chạy */
export function startPollActionLoop(d: { api: API; db: DatabaseSync; log: Logger; isReadOnly: () => boolean; isListenerConnected: () => boolean }): () => void {
  const { api } = d;
  const loop = new PollActionLoop({
    db: d.db,
    log: d.log.child({ part: "poll-action" }),
    isReadOnly: d.isReadOnly,
    isListenerConnected: d.isListenerConnected,
    zalo: {
      create: installCreatePollApi(api),
      vote: (pollId, optionIds) => api.votePoll(pollId, optionIds),
      // Phương án mới chưa chọn sẵn; lựa chọn hiện có của mình giữ nguyên
      addOptions: (pollId, p) => api.addPollOptions({ pollId, options: p.options.map((content) => ({ content, voted: false })), votedOptionIds: p.votedOptionIds }),
      lock: (pollId) => api.lockPoll(pollId),
      share: (pollId) => api.sharePoll(pollId),
      detail: (pollId) => api.getPollDetail(pollId),
      pinnedTopics: (groupId) => installBoardPinApi(api).list(groupId, true),
    },
  });
  loop.start();
  return () => loop.stop();
}
