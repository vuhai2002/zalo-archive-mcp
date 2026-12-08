// Dừng daemon đang chạy (kể cả daemon chạy ẩn khi đăng nhập Windows).
// Cách dùng: pnpm stop
// Lần chạy sau daemon tự dọn: ghi bù khoảng không nghe tin, tin đang gửi dở đánh failed (KHÔNG gửi lại).
import path from "node:path";
import { resolveDataDir } from "../config/account-paths.js";
import { getEnv } from "../config/env.js";
import { stopRunningDaemon } from "../shared/stop-running-daemon.js";

const r = await stopRunningDaemon(path.join(resolveDataDir(getEnv()), "daemon.lock"));
if (r.status === "none") {
  console.log("Không có daemon nào đang chạy.");
} else if (r.status === "stuck") {
  console.error(`Daemon (pid ${r.pid}) chưa dừng sau 10 giây.`);
  process.exit(1);
} else {
  console.log(`Đã dừng daemon (pid ${r.pid}). Chạy lại: pnpm start, hoặc pnpm restart-daemon để chạy ẩn (Windows).`);
}
