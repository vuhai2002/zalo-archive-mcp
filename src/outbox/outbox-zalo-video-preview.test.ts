import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type { AttachmentSource, SendVideoOptions, UploadAttachmentType } from "zca-js";
import { buildTestMp4 } from "../media/mp4-test-file-builder.js";
import { removePathSync } from "../shared/remove-path-sync.js";
import type { OutboxFile } from "../storage/outbox-item-mapping.js";
import { sendVideoWithPreview, type VideoPreviewApi } from "./outbox-zalo-video-preview.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "outbox-video-"));
after(() => removePathSync(dir, { recursive: true, force: true }));

const videoFile = (name: string, data: Buffer): OutboxFile => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, data);
  return { path: p, name, size: data.length, kind: "video" };
};

/** JPEG tối thiểu đủ để đọc cỡ ảnh: SOI + khung SOF0 khai cao x rộng */
function tinyJpeg(width: number, height: number): Buffer {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
}

/** Zalo giả: ghi lại từng lần tải lên / gửi video; ảnh và video trả link trên máy chủ Zalo */
function fakeApi(o: { poster?: Buffer | null; posterUploadFails?: boolean } = {}) {
  const uploads: string[] = [];
  const videos: SendVideoOptions[] = [];
  const fallbacks: string[] = [];
  const api: VideoPreviewApi = {
    upload: async (sources: AttachmentSource[]) => {
      const s = sources[0] as { filename: string };
      uploads.push(s.filename);
      if (s.filename.endsWith(".jpg")) {
        if (o.posterUploadFails) throw new Error("mạng lỗi");
        return [{ fileType: "image", normalUrl: "https://f1.zdn.vn/poster.jpg" }] as unknown as UploadAttachmentType[];
      }
      return [{ fileType: "video", fileUrl: "https://f1.zdn.vn/clip.mp4" }] as unknown as UploadAttachmentType[];
    },
    sendVideo: async (options) => {
      videos.push(options);
      return { msgId: 700 };
    },
    makePoster: async () => (o.poster === undefined ? tinyJpeg(640, 360) : o.poster),
    onFallback: (_name, reason) => fallbacks.push(reason),
  };
  return { api, uploads, videos, fallbacks };
}

describe("gửi mp4 thành video xem trước", () => {
  it("tải ảnh bìa rồi video lên Zalo, gọi sendVideo với đúng link, khung hình, thời lượng đọc từ file", async () => {
    const f = fakeApi();
    const file = videoFile("clip-doc.mp4", buildTestMp4({ tracks: [{ width: 480, height: 854 }], durationMs: 9_000 }));
    assert.deepEqual(await sendVideoWithPreview(file, f.api), { msgId: "700" });
    assert.deepEqual(f.uploads, ["poster.jpg", "clip-doc.mp4"]);
    assert.deepEqual(f.videos, [
      { videoUrl: "https://f1.zdn.vn/clip.mp4", thumbnailUrl: "https://f1.zdn.vn/poster.jpg", duration: 9_000, width: 480, height: 854 },
    ]);
    assert.deepEqual(f.fallbacks, []);
  });

  it("không đọc được khung hình: trả null, không tải gì lên (nơi gọi gửi thành thẻ file)", async () => {
    const f = fakeApi();
    const file = videoFile("hong.mp4", Buffer.from("khong phai mp4"));
    assert.equal(await sendVideoWithPreview(file, f.api), null);
    assert.deepEqual(f.uploads, []);
    assert.equal(f.fallbacks.length, 1);
  });

  it("không lấy được ảnh bìa, hoặc Zalo không nhận ảnh bìa: trả null, video chưa được tải lên hay gửi", async () => {
    const mp4 = buildTestMp4({ tracks: [{ width: 1280, height: 720 }], durationMs: 5_000 });
    const noPoster = fakeApi({ poster: null });
    assert.equal(await sendVideoWithPreview(videoFile("a.mp4", mp4), noPoster.api), null);
    assert.deepEqual(noPoster.uploads, []);

    const badPoster = fakeApi({ poster: Buffer.from("khong phai anh") });
    assert.equal(await sendVideoWithPreview(videoFile("b.mp4", mp4), badPoster.api), null);

    const uploadFails = fakeApi({ posterUploadFails: true });
    assert.equal(await sendVideoWithPreview(videoFile("c.mp4", mp4), uploadFails.api), null);
    assert.deepEqual(uploadFails.uploads, ["poster.jpg"]);
    assert.deepEqual(uploadFails.videos, []);
  });

  it("file đã bị xóa từ lúc xếp hàng: báo lỗi rõ", async () => {
    const f = fakeApi();
    await assert.rejects(sendVideoWithPreview({ path: path.join(dir, "khong-co.mp4"), name: "khong-co.mp4", size: 1, kind: "video" }, f.api), /Không đọc được file/);
  });
});
