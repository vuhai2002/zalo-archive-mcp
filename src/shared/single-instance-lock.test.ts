import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { acquireSingleInstanceLock, lockHolderPid } from "./single-instance-lock.js";

describe("acquireSingleInstanceLock", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zam-lock-"));

  it("tiến trình đang sống giữ khóa thì lần lấy thứ hai bị từ chối; nhả rồi lấy lại được", () => {
    const file = path.join(dir, "a.lock");
    const release = acquireSingleInstanceLock(file);
    assert.throws(() => acquireSingleInstanceLock(file), /một listener/);
    release();
    assert.equal(fs.existsSync(file), false);
    acquireSingleInstanceLock(file)();
  });

  it("khóa ghi trước lần bật máy này là khóa cũ, kể cả khi số tiến trình trong đó đang là của một chương trình khác", () => {
    const file = path.join(dir, "c.lock");
    // Số tiến trình còn sống (chính tiến trình test) đóng vai chương trình khác được Windows cấp lại số cũ sau khi bật máy
    fs.writeFileSync(file, String(process.pid));
    const bootAt = Date.now();
    const beforeBoot = new Date(bootAt - 3 * 60 * 60_000);
    fs.utimesSync(file, beforeBoot, beforeBoot);
    assert.equal(lockHolderPid(file, bootAt), null);
    const release = acquireSingleInstanceLock(file, bootAt);
    assert.equal(fs.readFileSync(file, "utf-8"), String(process.pid));
    assert.equal(lockHolderPid(file, bootAt), process.pid, "khóa vừa ghi sau lần bật máy thì còn hiệu lực");
    release();
  });

  it("khóa ghi sau lần bật máy, tiến trình còn sống: còn hiệu lực; file hỏng hay không có: không ai giữ", () => {
    const file = path.join(dir, "d.lock");
    fs.writeFileSync(file, String(process.pid));
    const bootAt = Date.now() - 60 * 60_000;
    assert.equal(lockHolderPid(file, bootAt), process.pid);
    assert.throws(() => acquireSingleInstanceLock(file, bootAt), /một listener/);
    fs.writeFileSync(file, "dê-lạc-đàn");
    assert.equal(lockHolderPid(file, bootAt), null);
    assert.equal(lockHolderPid(path.join(dir, "khong-co.lock"), bootAt), null);
  });

  it("khóa của tiến trình đã chết thì được thay", () => {
    const file = path.join(dir, "b.lock");
    fs.writeFileSync(file, "999999");
    const release = acquireSingleInstanceLock(file);
    assert.equal(fs.readFileSync(file, "utf-8"), String(process.pid));
    release();
  });
});
