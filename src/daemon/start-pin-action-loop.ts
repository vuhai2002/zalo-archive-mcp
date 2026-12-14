import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import type { API } from "zca-js";
import { PinActionLoop } from "../outbox/pin-action-loop.js";
import { installBoardPinApi } from "../zalo/zca-board-pin-api.js";

/** Gắn vào daemon: vòng làm việc ghim (xem danh sách, ghim tin / bình chọn, bỏ ghim) bằng phiên Zalo đang chạy */
export function startPinActionLoop(d: { api: API; db: DatabaseSync; log: Logger; isReadOnly: () => boolean; isListenerConnected: () => boolean }): () => void {
  const loop = new PinActionLoop({
    db: d.db,
    log: d.log.child({ part: "pin-action" }),
    isReadOnly: d.isReadOnly,
    isListenerConnected: d.isListenerConnected,
    zalo: installBoardPinApi(d.api),
  });
  loop.start();
  return () => loop.stop();
}
