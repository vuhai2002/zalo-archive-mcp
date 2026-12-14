import { useState } from "react";
import { IconPoll } from "../../shared/action-and-media-icons";
import { ComposerToolButton } from "./composer-tool-button";
import { CreatePollDialog } from "./create-poll-dialog";

/** Nút "Tạo bình chọn" trên hàng công cụ khung soạn (chỉ nhóm), mở cửa sổ Tạo bình chọn */
export function ComposerCreatePollButton({ threadId, disabled }: { threadId: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ComposerToolButton title="Tạo bình chọn" disabled={disabled} onClick={() => setOpen(true)}>
        <IconPoll size={24} />
      </ComposerToolButton>
      {open && <CreatePollDialog threadId={threadId} onClose={() => setOpen(false)} />}
    </>
  );
}
