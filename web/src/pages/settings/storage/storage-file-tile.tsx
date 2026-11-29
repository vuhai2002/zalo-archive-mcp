import { useState } from "react";
import type { StorageFile } from "../../../archive-api-types";
import { IconPlay } from "../../../shared/action-and-media-icons";
import { IconCheck } from "../../../shared/dashboard-icons";
import { FileTypeBadge } from "../../../shared/file-type-badge";
import { useArchiveTimeZone } from "../../../layout/dashboard-shell-context";
import { formatDayMonthYear } from "../../../shared/format-archive-time";
import { formatFileSize } from "../../../shared/format-file-size";
import { sameOriginUrl } from "../../../shared/same-origin-media-url";
import { formatDuration, previewKind, senderLabel } from "./storage-display-rules";

/**
 * Một ô trong lưới file như Zalo điện thoại: ảnh / video hiện hình (video lấy khung đầu) - kể cả ảnh / video gửi dạng FILE
 * (theo đuôi tên, vd .mp4, .jpg) - file / tin thoại hiện biểu tượng + tên; dưới cùng là người gửi + ngày gửi và dung lượng
 * (+ thời lượng video). Như Zalo PC: bấm vào ô để XEM (`onOpen`), bấm vòng tròn góc trên phải để CHỌN
 * (`onToggle`) - hai nút riêng. File dùng chung với tin khác có nhãn nhỏ.
 */
export function StorageFileTile({
  file: f,
  selected = false,
  compact = false,
  onToggle,
  onOpen,
}: {
  file: StorageFile;
  selected?: boolean;
  /** Ô nhỏ ở dải xem trước (không chọn, không mở được) */
  compact?: boolean;
  /** `shift`: đang giữ Shift (chọn cả khoảng) */
  onToggle?: (shift: boolean) => void;
  onOpen?: (shift: boolean) => void;
}) {
  const tz = useArchiveTimeZone();
  const url = sameOriginUrl(f.url);
  // Theo cách cửa sổ xem hiện file: ảnh / video gửi dạng file cũng có hình (trình duyệt xem được theo đuôi)
  const look = previewKind(f);
  // Hình trình duyệt không giải được (vd video mã HEVC) thì lùi về biểu tượng file
  const [broken, setBroken] = useState(false);
  const visual = !broken && (look === "image" || look === "video");
  const duration = formatDuration(f.durationMs);
  // Ngày gửi năm 2 chữ số cho vừa ô (vd "20/03/25")
  const who = `${senderLabel(f)} · ${formatDayMonthYear(f.sentAt, tz).replace(/\/\d{2}(\d{2})$/, "/$1")}`;
  const title = [f.fileName, who, f.threadName, formatFileSize(f.sizeBytes)].filter(Boolean).join(" - ");

  return (
    <div title={title} className={`relative aspect-square overflow-hidden rounded-md border border-line bg-tile ${selected ? "ring-2 ring-zalo-500" : ""}`}>
      {visual && url ? (
        look === "video" ? (
          <video src={`${url}#t=0.5`} preload="metadata" muted playsInline onError={() => setBroken(true)} className="h-full w-full object-cover" />
        ) : (
          <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        )
      ) : (
        // File / tin thoại như Zalo điện thoại: biểu tượng loại file, tên (2 dòng), dung lượng - xếp dọc, không đè nhau
        <div className="flex h-full flex-col p-2">
          <FileTypeBadge name={f.fileName ?? (f.kind === "voice" ? "tin-thoai.aac" : "file")} size={compact ? 32 : 40} />
          <div className={`mt-1.5 min-h-0 flex-1 overflow-hidden break-all leading-snug text-ink ${compact ? "line-clamp-1 text-[11px]" : "line-clamp-2 text-[12.5px]"}`}>
            {f.fileName ?? (f.kind === "voice" ? "Tin nhắn thoại" : "File")}
          </div>
          {!compact && <div className="truncate text-[11.5px] text-ink-soft">{who}</div>}
          <div className="flex items-center gap-1">
            <span className={`font-semibold tabular-nums text-ink ${compact ? "text-[11px]" : "text-[12.5px]"}`}>{formatFileSize(f.sizeBytes)}</span>
            {!compact && f.sharedWith > 0 && <SharedChip />}
          </div>
        </div>
      )}
      {visual && (
        <>
          {look === "video" && (
            <span className="absolute left-1.5 top-1.5 rounded bg-black/45 p-0.5 text-white">
              <IconPlay size={12} />
            </span>
          )}
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-x-1 bg-gradient-to-t from-black/70 to-transparent px-1.5 pb-1 pt-6 text-white">
            {!compact && <span className="w-full truncate text-[11px] text-white/90">{who}</span>}
            <span className={`font-semibold tabular-nums ${compact ? "text-[11px]" : "text-[12.5px]"}`}>{formatFileSize(f.sizeBytes)}</span>
            {!compact && f.sharedWith > 0 && <SharedChip />}
            {duration && <span className="ml-auto text-[11.5px] tabular-nums">{duration}</span>}
          </div>
        </>
      )}
      {/* Phủ cả ô: bấm để xem nhanh (nằm trên hình / video để video không bắt cú bấm) */}
      {onOpen && (
        <button
          type="button"
          onClick={(e) => onOpen(e.shiftKey)}
          // Shift + bấm không bôi đen chữ trên trang
          onMouseDown={(e) => e.shiftKey && e.preventDefault()}
          aria-label={`Xem ${f.fileName ?? "file"}`}
          className="absolute inset-0 z-[1] cursor-zoom-in hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-zalo-500"
        />
      )}
      {/* Vòng chọn: vùng bấm rộng hơn hình tròn cho dễ trúng */}
      {onToggle && (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={selected ? "Bỏ chọn file" : "Chọn file"}
          onClick={(e) => onToggle(e.shiftKey)}
          onMouseDown={(e) => e.shiftKey && e.preventDefault()}
          title="Chọn - giữ Shift để chọn cả khoảng"
          className="absolute right-0 top-0 z-[2] p-1.5"
        >
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${selected ? "border-zalo-500 bg-zalo-500 text-white" : "border-white bg-black/20 hover:bg-black/40"}`}
          >
            {selected && <IconCheck size={13} strokeWidth={3} />}
          </span>
        </button>
      )}
    </div>
  );
}

/** Nhãn "Dùng chung": tin khác cũng dùng đúng file này - xóa ở đây thì ổ chưa trống ra */
function SharedChip() {
  return (
    <span title="Tin khác cũng dùng đúng file này: xóa ở đây thì file vẫn giữ trên ổ cho tin kia" className="rounded bg-amber-500/90 px-1 text-[10.5px] font-medium text-white">
      Dùng chung
    </span>
  );
}
