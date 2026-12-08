import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { removePathSync } from "./remove-path-sync.js";
import { isAlive } from "./single-instance-lock.js";
import { stopRunningDaemon } from "./stop-running-daemon.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kho-dung-daemon-"));
after(() => removePathSync(dir, { recursive: true, force: true }));

describe("dừng daemon đang giữ khóa", () => {
  it("không có file khóa, hoặc khóa của tiến trình đã chết: báo không có daemon", async () => {
    assert.deepEqual(await stopRunningDaemon(path.join(dir, "khong-co.lock")), { status: "none" });
    const stale = path.join(dir, "cu.lock");
    fs.writeFileSync(stale, "999999999");
    assert.deepEqual(await stopRunningDaemon(stale), { status: "none" });
  });

  it("tiến trình đang giữ khóa: dừng nó và chờ tới khi thoát hẳn", async () => {
    // Tiến trình con ngồi chờ (không làm gì), đóng vai daemon
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    const lock = path.join(dir, "dang-chay.lock");
    fs.writeFileSync(lock, String(child.pid));
    assert.deepEqual(await stopRunningDaemon(lock), { status: "stopped", pid: child.pid });
    assert.equal(isAlive(child.pid!), false);
  });
});
