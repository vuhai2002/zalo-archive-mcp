import { isAlive, lockHolderPid } from "./single-instance-lock.js";

export type StopDaemonResult = { status: "none" } | { status: "stopped"; pid: number } | { status: "stuck"; pid: number };

/**
 * Dừng daemon đang giữ khóa (kể cả daemon chạy ẩn khi đăng nhập Windows) và chờ nó thoát hẳn. Lần chạy sau daemon tự dọn: ghi
 * bù khoảng không nghe tin, tin đang gửi dở đánh failed (KHÔNG gửi lại).
 */
export async function stopRunningDaemon(lockFile: string, waitMs = 10_000): Promise<StopDaemonResult> {
  const pid = lockHolderPid(lockFile);
  if (!pid) return { status: "none" };
  process.kill(pid, "SIGTERM");
  const deadline = Date.now() + waitMs;
  while (isAlive(pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  return { status: isAlive(pid) ? "stuck" : "stopped", pid };
}
