import fs from "node:fs/promises";
import type { AttachmentSource, SendVideoOptions, UploadAttachmentType } from "zca-js";
import { imageSize } from "../media/image-dimensions.js";
import { readMp4Info } from "../media/mp4-frame-size-and-duration.js";
import type { VideoPosterMaker } from "../shared/windows-video-poster-image.js";
import type { OutboxFile } from "../storage/outbox-item-mapping.js";

/**
 * Gửi một file mp4 thành VIDEO XEM TRƯỚC (khung video bấm xem ngay trong khung chat, như kéo video vào Zalo), không phải thẻ
 * file. Lệnh gửi đính kèm chung của zca-js đưa mp4 đi đường file nên Zalo hiện thẻ file; khung video cần lệnh `sendVideo`, lệnh
 * này đòi link video và link ảnh bìa ĐỀU nằm trên máy chủ Zalo, kèm đúng rộng / cao / thời lượng. Các bước:
 *
 *   1. đọc rộng / cao / thời lượng từ chính file (khai sai chiều làm Zalo trên điện thoại dựng sai khung phát);
 *   2. lấy một khung hình làm ảnh bìa, tải ảnh bìa lên Zalo (chỉ tải lên, không thành tin);
 *   3. tải video lên Zalo;
 *   4. gọi `sendVideo`.
 *
 * Bước 1-2 không xong (không đọc được khung hình, không lấy được ảnh bìa, Zalo không nhận ảnh bìa) thì trả `null` kèm lý do qua
 * `onFallback`: nơi gọi gửi video đó thành thẻ file như trước, CHƯA có gì được gửi đi. Từ bước 3 trở đi lỗi là lỗi gửi như
 * mọi tin khác (ném ra), không tự gửi lại dạng file để khỏi gửi hai lần.
 */
export type VideoPreviewApi = {
  /** zca-js `uploadAttachment` cho hội thoại của mục: tải lên, chưa gửi tin */
  upload: (sources: AttachmentSource[]) => Promise<UploadAttachmentType[]>;
  /** zca-js `sendVideo` cho hội thoại của mục */
  sendVideo: (options: SendVideoOptions) => Promise<{ msgId: number | string }>;
  makePoster: VideoPosterMaker;
  onFallback?: (fileName: string, reason: string) => void;
};

const source = (data: Buffer, filename: string, extra: Record<string, number> = {}): AttachmentSource =>
  ({ data, filename: filename as `${string}.${string}`, metadata: { totalSize: data.length, ...extra } }) as AttachmentSource;

export async function sendVideoWithPreview(file: OutboxFile, api: VideoPreviewApi): Promise<{ msgId: string | null } | null> {
  const fallback = (reason: string) => {
    api.onFallback?.(file.name, reason);
    return null;
  };
  let data: Buffer;
  try {
    data = await fs.readFile(file.path);
  } catch {
    throw new Error(`Không đọc được file "${file.name}" (${file.path}) - đã bị xóa hoặc di chuyển?`);
  }
  const info = readMp4Info(data);
  if (!info.size) return fallback("không đọc được khung hình của video");

  const poster = await api.makePoster(file.path);
  const posterSize = poster ? imageSize(poster) : null;
  if (!poster || !posterSize) return fallback("không lấy được ảnh bìa của video");
  let posterUrl = "";
  try {
    const [up] = await api.upload([source(poster, "poster.jpg", posterSize)]);
    if (up?.fileType === "image") posterUrl = up.normalUrl || up.hdUrl || up.thumbUrl || "";
  } catch (err) {
    return fallback(`Zalo không nhận ảnh bìa (${err instanceof Error ? err.message : String(err)})`);
  }
  if (!posterUrl) return fallback("Zalo không trả link ảnh bìa");

  const [video] = await api.upload([source(data, file.name)]);
  const videoUrl = video && video.fileType !== "image" ? video.fileUrl : "";
  if (!videoUrl) throw new Error(`Zalo nhận video "${file.name}" nhưng không trả link`);
  const res = await api.sendVideo({
    videoUrl,
    thumbnailUrl: posterUrl,
    duration: info.durationMs ?? 0,
    width: info.size.width,
    height: info.size.height,
  });
  return { msgId: res.msgId === undefined || res.msgId === null ? null : String(res.msgId) };
}
