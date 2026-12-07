import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readMp4Info } from "./mp4-frame-size-and-duration.js";
import { buildTestMp4 } from "./mp4-test-file-builder.js";

describe("khung hình và thời lượng đọc từ file MP4", () => {
  it("video ngang: đúng rộng / cao và thời lượng (mili giây)", () => {
    const mp4 = buildTestMp4({ tracks: [{ width: 1280, height: 720 }], durationMs: 12_500 });
    assert.deepEqual(readMp4Info(mp4), { size: { width: 1280, height: 720 }, durationMs: 12_500 });
  });

  it("video quay dọc lưu ngang kèm cờ xoay: khung hiển thị đảo chiều", () => {
    const mp4 = buildTestMp4({ tracks: [{ width: 1920, height: 1080, rotated: true }], durationMs: 3_000 });
    assert.deepEqual(readMp4Info(mp4).size, { width: 1080, height: 1920 });
  });

  it("track âm thanh (0x0) đứng trước thì bỏ qua, lấy track hình", () => {
    const mp4 = buildTestMp4({ tracks: [{ width: 0, height: 0 }, { width: 480, height: 854 }], durationMs: 4_000 });
    assert.deepEqual(readMp4Info(mp4).size, { width: 480, height: 854 });
  });

  it("hộp version 1 (mốc thời gian 8 byte) và `moov` nằm sau `mdat` vẫn đọc được", () => {
    const mp4 = buildTestMp4({ tracks: [{ width: 640, height: 360 }], durationMs: 61_000, version: 1, mdatBytesFirst: 5_000 });
    assert.deepEqual(readMp4Info(mp4), { size: { width: 640, height: 360 }, durationMs: 61_000 });
  });

  it("không phải MP4, file cụt giữa chừng: trả null chứ không ném", () => {
    assert.deepEqual(readMp4Info(Buffer.from("day khong phai video")), { size: null, durationMs: null });
    assert.deepEqual(readMp4Info(Buffer.alloc(0)), { size: null, durationMs: null });
    const mp4 = buildTestMp4({ tracks: [{ width: 1280, height: 720 }], durationMs: 2_000 });
    assert.deepEqual(readMp4Info(mp4.subarray(0, 40)), { size: null, durationMs: null });
  });

  it("thời lượng khai 0 hoặc vô lý (quá một ngày): coi như không biết, khung hình vẫn đọc", () => {
    assert.deepEqual(readMp4Info(buildTestMp4({ tracks: [{ width: 320, height: 240 }], durationMs: 0 })), {
      size: { width: 320, height: 240 },
      durationMs: null,
    });
    assert.equal(readMp4Info(buildTestMp4({ tracks: [{ width: 320, height: 240 }], durationMs: 0xffffffff })).durationMs, null);
  });
});
