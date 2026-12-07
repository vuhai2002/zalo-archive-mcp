import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Ảnh bìa (poster) của một file video trên máy, dạng JPEG. Zalo chỉ hiện khung video bấm xem ngay khi tin có ảnh bìa nằm trên
 * máy chủ Zalo, nên kho phải tự có một khung hình của video để tải lên. Node không giải mã được video; thay vì đòi cài ffmpeg,
 * nhờ bộ tạo ảnh thu nhỏ có sẵn của Windows (cái Explorer dùng) qua một script PowerShell. Trả null khi không lấy được (không
 * phải Windows, Windows không đọc được loại video đó, quá giờ): nơi gọi gửi video thành thẻ file.
 */
export type VideoPosterMaker = (videoPath: string) => Promise<Buffer | null>;

const SCRIPT = fileURLToPath(new URL("./windows-video-poster-image.ps1", import.meta.url));
/** Cạnh dài tối đa của ảnh bìa (điểm ảnh); Windows giữ tỉ lệ của video và không phóng to video nhỏ hơn */
const POSTER_MAX_SIDE = 1280;
/** Thường dưới một giây; video lớn / ổ chậm thì lâu hơn, quá mức này bỏ để không giữ vòng gửi */
const POSTER_TIMEOUT_MS = 30_000;

export const makeWindowsVideoPoster: VideoPosterMaker = async (videoPath) => {
  if (process.platform !== "win32") return null;
  const out = path.join(os.tmpdir(), `zam-poster-${crypto.randomUUID()}.jpg`);
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT],
        {
          env: { ...process.env, ZAM_VIDEO_PATH: path.resolve(videoPath), ZAM_POSTER_OUT: out, ZAM_POSTER_MAX: String(POSTER_MAX_SIDE) },
          windowsHide: true,
          timeout: POSTER_TIMEOUT_MS,
          maxBuffer: 1 << 20,
        },
        (err) => (err ? reject(err) : resolve()),
      );
    });
    const data = await fs.readFile(out);
    return data.length > 0 ? data : null;
  } catch {
    return null;
  } finally {
    await fs.unlink(out).catch(() => undefined);
  }
};
