import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./windows-launch-via-explorer-shell.ps1", import.meta.url));
const TIMEOUT_MS = 30_000;

/**
 * Chạy một file `.vbs` qua Explorer đang chạy sẵn của Windows, để tiến trình sinh ra KHÔNG phải con cháu của tiến trình gọi.
 *
 * Cần vì ứng dụng mở cửa sổ lệnh (terminal, trình soạn code, ứng dụng AI...) thường gom mọi tiến trình con vào một nhóm và tắt
 * cả nhóm khi nó thoát hay tự cập nhật; daemon chạy từ đó sẽ chết theo, không để lại lỗi gì trong log. `spawn(..., { detached })`
 * không thoát được nhóm đó. Lúc đăng nhập Windows thì chính Explorer chạy file khởi động nên không gặp chuyện này.
 */
export function launchVbsViaExplorerShell(vbsFile: string, workingDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") {
      reject(new Error("Chạy qua Explorer chỉ có trên Windows"));
      return;
    }
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT],
      { env: { ...process.env, ZAM_LAUNCH_FILE: vbsFile, ZAM_LAUNCH_DIR: workingDir }, windowsHide: true, encoding: "utf8", timeout: TIMEOUT_MS },
      (err, _stdout, stderr) => {
        if (!err) return resolve();
        const noShell = stderr.includes("no-desktop-shell");
        reject(new Error(noShell ? "Không thấy màn hình nền của Windows (Explorer chưa chạy)" : `Không nhờ được Explorer chạy file: ${stderr.trim() || err.message}`));
      },
    );
  });
}
