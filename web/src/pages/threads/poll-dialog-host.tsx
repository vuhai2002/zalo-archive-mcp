import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { PollDetailDialog } from "./poll-detail-dialog";

const OpenPollDialog = createContext<(pollId: string) => void>(() => {});

/**
 * Giữ cửa sổ Bình chọn ở cấp khung chat. Thẻ bình chọn nằm dưới dòng bình chọn MỚI NHẤT nên mỗi lần bình chọn / thêm phương
 * án... Zalo gửi về một dòng mới và thẻ dời xuống đó (dựng lại); cửa sổ mà thuộc thẻ thì bị đóng giữa chừng.
 */
export function PollDialogHost({ children }: { children: ReactNode }) {
  const [pollId, setPollId] = useState<string | null>(null);
  const close = useCallback(() => setPollId(null), []);
  return (
    <OpenPollDialog.Provider value={setPollId}>
      {children}
      {pollId && <PollDetailDialog key={pollId} pollId={pollId} onClose={close} />}
    </OpenPollDialog.Provider>
  );
}

/** Mở cửa sổ Bình chọn của một cuộc bình chọn (thẻ, nút Xem ở dòng bình chọn) */
export const useOpenPollDialog = () => useContext(OpenPollDialog);
