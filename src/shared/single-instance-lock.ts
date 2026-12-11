import fs from "node:fs";
import os from "node:os";
import { removePathSync } from "./remove-path-sync.js";

/**
 * Khóa một-tiến-trình theo file pid. Zalo chỉ cho MỘT listener mỗi tài khoản:
 * hai daemon cùng account sẽ đá nhau liên tục - đúng kiểu hành vi dễ bị gắn cờ.
 *
 * Khóa CŨ được nhận ra và ghi đè khi:
 * - tiến trình ghi khóa đã chết (mất điện, kill -9): `process.kill(pid, 0)` báo không còn;
 * - file khóa được ghi TRƯỚC lần bật máy hiện tại. Tắt máy thì Windows tắt ngang daemon, file khóa ở lại; sau khi bật máy,
 *   Windows dùng lại số tiến trình nên số cũ có thể đang là của một chương trình khác. Chỉ hỏi "pid còn sống không" thì
 *   daemon tưởng đã có daemon khác và không chịu chạy, còn `pnpm stop` thì tắt nhầm chương trình đó.
 */

/** Giờ máy bật (ms). Trừ hao vài giây vì `os.uptime()` làm tròn */
const BOOT_TOLERANCE_MS = 10_000;
export const systemBootTimeMs = (): number => Date.now() - os.uptime() * 1000;

/** pid của tiến trình đang giữ khóa nếu khóa còn hiệu lực (ghi trong lần bật máy này + tiến trình còn sống); null nếu không */
export function lockHolderPid(lockFile: string, bootTimeMs: number = systemBootTimeMs()): number | null {
  let pid: number;
  let writtenAt: number;
  try {
    pid = Number(fs.readFileSync(lockFile, "utf-8").trim());
    writtenAt = fs.statSync(lockFile).mtimeMs;
  } catch {
    return null;
  }
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (writtenAt < bootTimeMs - BOOT_TOLERANCE_MS) return null;
  return isAlive(pid) ? pid : null;
}

export function acquireSingleInstanceLock(lockFile: string, bootTimeMs: number = systemBootTimeMs()): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockFile, String(process.pid), { flag: "wx" });
      return () => {
        try {
          if (fs.readFileSync(lockFile, "utf-8").trim() === String(process.pid)) removePathSync(lockFile);
        } catch {
          /* đã bị xóa */
        }
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const holder = lockHolderPid(lockFile, bootTimeMs);
      if (holder !== null) {
        throw new Error(`Đã có daemon khác (pid ${holder}) chạy cho account này. Zalo chỉ cho một listener mỗi tài khoản.`);
      }
      // Chỉ xóa nếu file vẫn là khóa cũ: tiến trình khác có thể vừa thay khóa mới (còn hiệu lực) vào
      if (lockHolderPid(lockFile, bootTimeMs) === null) removePathSync(lockFile, { force: true });
    }
  }
  throw new Error(`Không lấy được khóa ${lockFile}`);
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: tiến trình tồn tại nhưng thuộc người dùng khác
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}
