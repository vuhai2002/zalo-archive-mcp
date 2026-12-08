// Khởi động lại daemon và chạy nó ẨN qua Explorer của Windows (dùng sau khi cập nhật code).
// Cách dùng: pnpm restart-daemon [--force]
// Daemon mới là con của Explorer, không phải của cửa sổ lệnh đang gõ: đóng cửa sổ lệnh hay ứng dụng đã gọi lệnh, daemon vẫn chạy.
// Có tin đang gửi dở thì từ chối (dừng lúc đó tin bị đánh hỏng, không gửi lại); `--force` để vẫn khởi động lại.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { activeAccount, readAccountRegistry } from "../accounts/zalo-account-registry.js";
import { accountPaths, resolveDataDir } from "../config/account-paths.js";
import { getEnv, PROJECT_ROOT } from "../config/env.js";
import { lockHolderPid } from "../shared/single-instance-lock.js";
import { stopRunningDaemon } from "../shared/stop-running-daemon.js";
import { launchVbsViaExplorerShell } from "../shared/windows-launch-via-explorer-shell.js";
import { buildLauncherVbs, encodeLauncher, LAUNCHER_FILE_NAME } from "../shared/windows-startup-launcher.js";

const START_WAIT_MS = 60_000;

if (process.platform !== "win32") {
  console.error("Lệnh này chỉ dành cho Windows. Máy khác: `pnpm stop` rồi chạy lại `pnpm start` bằng systemd / launchd.");
  process.exit(1);
}

const env = getEnv();
const dataDir = resolveDataDir(env);
const lockFile = path.join(dataDir, "daemon.lock");

/** Số tin nick đang dùng đang gửi dở (daemon chỉ gửi cho nick đang dùng) */
function sendingNow(): number {
  const registry = readAccountRegistry(dataDir);
  const active = registry ? activeAccount(registry) : null;
  const dbFile = active ? accountPaths(dataDir, active.id).databaseFile : null;
  if (!dbFile || !fs.existsSync(dbFile)) return 0;
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    return Number((db.prepare("SELECT count(*) AS c FROM outbox WHERE status = 'sending'").get() as { c: number }).c);
  } finally {
    db.close();
  }
}

const sending = lockHolderPid(lockFile) ? sendingNow() : 0;
if (sending > 0 && !process.argv.includes("--force")) {
  console.error(`Đang có ${sending} tin gửi dở: dừng bây giờ thì tin đó bị đánh hỏng. Chờ vài giây rồi chạy lại, hoặc thêm --force.`);
  process.exit(1);
}

const stopped = await stopRunningDaemon(lockFile);
if (stopped.status === "stuck") {
  console.error(`Daemon (pid ${stopped.pid}) chưa dừng sau 10 giây - chưa khởi động lại.`);
  process.exit(1);
}
console.log(stopped.status === "stopped" ? `Đã dừng daemon cũ (pid ${stopped.pid}).` : "Chưa có daemon nào chạy.");

// File chạy ẩn giống hệt file tự chạy lúc đăng nhập, để trong thư mục dữ liệu (không cần đã cài tự chạy)
const launcher = path.join(dataDir, LAUNCHER_FILE_NAME);
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(launcher, encodeLauncher(buildLauncherVbs({ nodeExe: process.execPath, projectRoot: PROJECT_ROOT })));
try {
  await launchVbsViaExplorerShell(launcher, PROJECT_ROOT);
} catch (err) {
  console.error(`${err instanceof Error ? err.message : String(err)}. Chạy tay: pnpm start`);
  process.exit(1);
}

const deadline = Date.now() + START_WAIT_MS;
let pid: number | null = null;
while (!pid && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 500));
  pid = lockHolderPid(lockFile);
}
if (!pid) {
  console.error(`Chưa thấy daemon mới sau ${START_WAIT_MS / 1000} giây. Xem log: ${path.join(dataDir, "logs", "daemon.log")}`);
  process.exit(1);
}
console.log(`Daemon mới đang chạy ẩn (pid ${pid}) - dashboard http://127.0.0.1:${env.DASHBOARD_PORT}`);
