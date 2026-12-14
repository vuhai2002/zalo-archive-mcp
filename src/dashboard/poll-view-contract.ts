/**
 * Cửa sổ "Bình chọn" trên dashboard: xem kết quả, và làm (xem cuối file).
 * GET /api/polls/:pollId -> PollView | 404 (kho chưa thấy cuộc bình chọn này)
 * Chi tiết do daemon lấy từ Zalo (getPollDetail) sau mỗi đợt hoạt động: `status` "pending" = chưa lấy được lần nào,
 * "error" = lần lấy gần nhất hỏng và chưa có chi tiết cũ (vd nhóm đã rời).
 */
export type PollPerson = { userId: string; name: string | null; avatarUrl: string | null; isSelf: boolean };

export type PollOptionView = {
  id: number;
  content: string;
  votes: number;
  /** Nick đang dùng đã chọn phương án này */
  votedByMe: boolean;
  /** Rỗng khi bình chọn ẩn danh */
  voters: PollPerson[];
};

export type PollView = {
  pollId: string;
  status: "ready" | "pending" | "error";
  question: string;
  creator: PollPerson | null;
  createdAt: string | null;
  /** Hạn bình chọn (null = không có hạn) */
  expiresAt: string | null;
  allowMultiChoices: boolean;
  /** Thành viên được thêm phương án */
  allowAddNewOption: boolean;
  isAnonymous: boolean;
  closed: boolean;
  /** Số người đã bình chọn */
  voterCount: number;
  /** Tổng số lượt chọn (chọn nhiều phương án thì lớn hơn số người) */
  voteCount: number;
  options: PollOptionView[];
  fetchedAt: string | null;
  error: string | null;
};

/**
 * Làm việc bình chọn trên dashboard (như Zalo): mọi lệnh trả PollView mới nhất sau khi daemon làm xong, lỗi trả `{ error }`
 * (504 = daemon chưa làm kịp, đã bỏ). Ngày giờ hạn theo múi giờ của kho; bỏ trống = không hạn.
 * POST /api/polls                     CreatePollRequest -> CreatePollResponse
 * POST /api/polls/:pollId/vote        VotePollRequest (danh sách phương án mình chọn SAU lần này; rỗng = bỏ chọn hết)
 * POST /api/polls/:pollId/options     AddPollOptionsRequest
 * POST /api/polls/:pollId/lock | /share
 */
export type CreatePollRequest = {
  threadId: string;
  question: string;
  options: string[];
  allowMultiChoices: boolean;
  allowAddNewOption: boolean;
  hideVotePreview: boolean;
  isAnonymous: boolean;
  pin: boolean;
  /** YYYY-MM-DD + HH:mm, giờ của kho */
  endDate?: string;
  endTime?: string;
};
/** Kết quả tạo: `notice` = lời nhắn thêm (vd chọn ghim mà Zalo không ghim) */
export type CreatePollResponse = { poll: PollView; notice: string | null };
export type VotePollRequest = { optionIds: number[] };
export type AddPollOptionsRequest = { options: string[] };
