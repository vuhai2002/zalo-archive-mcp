/**
 * Những gì một hội thoại đang ghim trên Zalo (bảng tin: nhóm `/api/board/pin/list`, 1-1 `/api/friendboard/list`), đưa về một
 * dạng chung. Hội thoại chỉ ghim được tối đa vài mục (`limit`); ghim thêm khi đã đủ thì Zalo tự bỏ ghim mục cũ mà không báo
 * gì - nên mọi việc ghim so danh sách trước / sau để nói cho người dùng biết mục nào vừa bị bỏ, hoặc Zalo đã không ghim.
 */
export type BoardPin = {
  /** Mã mục ghim trên bảng tin (bỏ ghim cần mã này); bình chọn: chính mã bình chọn */
  topicId: string;
  /** 0 ghi chú, 2 tin nhắn, 3 bình chọn */
  type: number;
  params: Record<string, unknown>;
  creatorId: string | null;
  createdAt: string | null;
};
export type BoardPinList = { pins: BoardPin[]; limit: number | null; version: number };

export const PIN_TYPE = { note: 0, message: 2, poll: 3 } as const;
const TYPE_LABEL: Record<number, string> = { 0: "ghi chú", 2: "tin nhắn", 3: "bình chọn" };

const asObject = (v: unknown): Record<string, unknown> => {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v !== "string") return {};
  try {
    const o = JSON.parse(v) as unknown;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

function toPin(v: unknown): BoardPin | null {
  const t = asObject(v);
  if (t.id == null || t.type == null) return null;
  const at = Number(t.createTime);
  return {
    topicId: String(t.id),
    type: Number(t.type),
    params: asObject(t.params),
    creatorId: t.creatorId == null ? null : String(t.creatorId),
    createdAt: Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null,
  };
}

/** Nhóm trả `{ items: [topic], pinLimit, boardVersion }`; 1-1 trả `{ data: [chuỗi JSON topic], version }` */
export function normalizePinList(raw: unknown): BoardPinList {
  const r = asObject(raw);
  const items = Array.isArray(r.items) ? r.items : Array.isArray(r.data) ? r.data : [];
  const limit = Number(r.pinLimit);
  return {
    pins: items.map(toPin).filter((p): p is BoardPin => p !== null),
    limit: Number.isFinite(limit) && limit > 0 ? limit : null,
    version: Number(r.boardVersion ?? r.version) || 0,
  };
}

/** Tên một mục ghim cho người dùng: loại + tiêu đề Zalo lưu (nếu có) */
export function pinLabel(p: BoardPin): string {
  const kind = TYPE_LABEL[p.type] ?? "mục";
  const title = typeof p.params.title === "string" ? p.params.title.trim() : "";
  return title ? `${kind} "${title}"` : `một ${kind}`;
}

const keyOf = (p: BoardPin) => `${p.type}:${p.topicId}`;

/**
 * Lời nhắn sau khi ghim: null = đã ghim và không mục nào bị bỏ. `before` null = không biết danh sách trước (chỉ kiểm đã ghim).
 * `what`: mục vừa ghim, vd "bình chọn này".
 */
export function pinResultNotice(before: BoardPinList | null, after: BoardPinList, isTarget: (p: BoardPin) => boolean, what: string): string | null {
  if (!after.pins.some(isTarget)) return `Zalo không ghim ${what} - ghim lại trên Zalo nếu cần.`;
  const still = new Set(after.pins.map(keyOf));
  const dropped = (before?.pins ?? []).filter((p) => !still.has(keyOf(p)));
  if (dropped.length === 0) return null;
  const why = after.limit ? `Hội thoại chỉ ghim được tối đa ${after.limit} mục nên ` : "";
  return `${why}Zalo đã bỏ ghim ${dropped.map(pinLabel).join(", ")} để ghim ${what}.`;
}

/** Mục ghim là bình chọn này / là tin nhắn này (theo mã tin toàn cục) */
export const isPollPin = (pollId: string) => (p: BoardPin) => p.type === PIN_TYPE.poll && p.topicId === pollId;
export const isMessagePin = (globalMsgId: string) => (p: BoardPin) => p.type === PIN_TYPE.message && String(p.params.global_msg_id ?? "") === globalMsgId;
