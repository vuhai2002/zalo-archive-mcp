import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { MessageContent, SendMessageResponse } from "zca-js";
import type { OutboxFile } from "../storage/outbox-item-mapping.js";
import { isNotSentNetworkError, PartlySentError, ZaloNoMsgIdError } from "./outbox-send-failure-kinds.js";
import { sendFilesThenText, splitFilesForSending, toAttachmentSources } from "./outbox-zalo-attachments.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "outbox-files-"));
const file = (name: string, kind: OutboxFile["kind"]): OutboxFile => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, Buffer.from(`noi dung ${name}`));
  return { path: p, name, size: 10, kind };
};

/** Hàm gửi giả: ghi lại từng lần gọi (chữ + tên file), trả mã tin tăng dần như Zalo */
function fakeSend() {
  const calls: Array<{ msg: string; files: string[] }> = [];
  let next = 100;
  const send = async (c: MessageContent): Promise<SendMessageResponse> => {
    const files = (Array.isArray(c.attachments) ? c.attachments : c.attachments ? [c.attachments] : []).map((a) => (typeof a === "string" ? a : a.filename));
    calls.push({ msg: c.msg, files });
    return files.length > 0
      ? { message: null, attachment: files.map(() => ({ msgId: next++ })) as unknown as SendMessageResponse["attachment"] }
      : { message: { msgId: next++ } as unknown as NonNullable<SendMessageResponse["message"]>, attachment: [] };
  };
  return { calls, send };
}

describe("gửi file qua Zalo: chùm ảnh, rồi file khác, rồi chữ sau cùng", () => {
  it("3 ảnh + 1 PDF + chữ: ảnh gửi chung một lần (thành chùm), PDF lần sau, chữ cuối cùng; trả mã tin chữ", async () => {
    const f = fakeSend();
    const files = [file("a.jpg", "image"), file("bao-gia.pdf", "file"), file("b.png", "image"), file("c.webp", "image")];
    const r = await sendFilesThenText({ files, text: "Gửi anh ảnh và báo giá" }, f.send, (t) => t);
    assert.deepEqual(f.calls, [
      { msg: "", files: ["a.jpg", "b.png", "c.webp"] },
      { msg: "", files: ["bao-gia.pdf"] },
      { msg: "Gửi anh ảnh và báo giá", files: [] },
    ]);
    // 3 ảnh mang mã 100-102, PDF 103, tin chữ 104
    assert.deepEqual(r, { msgId: "104" });
  });

  it("không có chữ: chỉ gửi file, trả mã file đầu tiên; chữ chỉ có khoảng trắng coi như không có", async () => {
    const f = fakeSend();
    const r = await sendFilesThenText({ files: [file("x.jpg", "image"), file("y.jpg", "image")], text: "  " }, f.send, (t) => t);
    assert.deepEqual(f.calls, [{ msg: "", files: ["x.jpg", "y.jpg"] }]);
    assert.deepEqual(r, { msgId: "100" });
  });

  it("chữ có nhắc tên / trả lời: đi cùng tin chữ (gửi sau file)", async () => {
    const f = fakeSend();
    await sendFilesThenText({ files: [file("hop-dong.pdf", "file")], text: "@Lan xem giúp" }, f.send, (t) => ({ msg: t, mentions: [{ pos: 0, len: 4, uid: "u-lan" }] }));
    assert.equal(f.calls.length, 2);
    assert.equal(f.calls[1]!.msg, "@Lan xem giúp");
  });

  it("chia nhóm: bỏ nhóm rỗng; mỗi video một lần riêng, file thường đứng liền nhau thì chung một lần, giữ thứ tự", () => {
    const names = (files: OutboxFile[]) => splitFilesForSending(files).map((g) => g.map((x) => x.name));
    assert.deepEqual(names([file("clip.mp4", "video"), file("ghi-chu.txt", "file")]), [["clip.mp4"], ["ghi-chu.txt"]]);
    assert.deepEqual(
      names([file("a.pdf", "file"), file("b.txt", "file"), file("mot.mp4", "video"), file("hai.mp4", "video"), file("c.pdf", "file"), file("anh.jpg", "image")]),
      [["anh.jpg"], ["a.pdf", "b.txt"], ["mot.mp4"], ["hai.mp4"], ["c.pdf"]],
    );
  });
});

describe("mp4 gửi thành video xem trước", () => {
  it("từng video đi qua hàm gửi video theo đúng thứ tự, không qua lệnh gửi đính kèm; chữ vẫn sau cùng", async () => {
    const f = fakeSend();
    const sent: string[] = [];
    const files = [file("mot.mp4", "video"), file("hai.mp4", "video"), file("ba.mp4", "video")];
    const r = await sendFilesThenText({ files, text: "Ba clip đây nhé" }, f.send, (t) => t, async (v) => {
      sent.push(v.name);
      return { msgId: `v-${sent.length}` };
    });
    assert.deepEqual(sent, ["mot.mp4", "hai.mp4", "ba.mp4"]);
    assert.deepEqual(f.calls, [{ msg: "Ba clip đây nhé", files: [] }]);
    assert.deepEqual(r, { msgId: "100" });
  });

  it("không có chữ: trả mã của video đầu tiên", async () => {
    const f = fakeSend();
    const r = await sendFilesThenText({ files: [file("mot.mp4", "video"), file("hai.mp4", "video")], text: "" }, f.send, (t) => t, async (v) => ({ msgId: `v-${v.name}` }));
    assert.deepEqual(r, { msgId: "v-mot.mp4" });
    assert.deepEqual(f.calls, []);
  });

  it("không dựng được video xem trước (hàm trả null), hoặc không có hàm đó: video đó đi thành thẻ file, các file khác không đổi", async () => {
    const f = fakeSend();
    const files = [file("mot.mp4", "video"), file("hai.mp4", "video")];
    const r = await sendFilesThenText({ files, text: "" }, f.send, (t) => t, async (v) => (v.name === "mot.mp4" ? null : { msgId: "v-hai" }));
    assert.deepEqual(f.calls, [{ msg: "", files: ["mot.mp4"] }]);
    assert.deepEqual(r, { msgId: "100" });

    const g = fakeSend();
    await sendFilesThenText({ files, text: "" }, g.send, (t) => t);
    assert.deepEqual(g.calls, [{ msg: "", files: ["mot.mp4"] }, { msg: "", files: ["hai.mp4"] }]);
  });

  it("mp4 chọn gửi dạng file (as_file / nút Đính kèm File) không đi qua hàm gửi video", async () => {
    const f = fakeSend();
    let called = 0;
    await sendFilesThenText({ files: [file("ban-goc.mp4", "file")], text: "" }, f.send, (t) => t, async () => {
      called++;
      return { msgId: "v" };
    });
    assert.equal(called, 0);
    assert.deepEqual(f.calls, [{ msg: "", files: ["ban-goc.mp4"] }]);
  });
});

/** Lỗi như fetch của Node khi chưa phân giải được tên miền (mạng chưa lên) */
const dnsError = () => new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND chat.example.com"), { code: "ENOTFOUND" }) });

describe("gửi file hỏng giữa chừng / Zalo không trả mã tin", () => {
  it("ảnh tới nhưng phần chữ không có mã tin: báo hỏng (ZaloNoMsgIdError), không lấy mã ảnh thế vào", async () => {
    const f = fakeSend();
    const send = async (c: MessageContent) => (c.attachments ? f.send(c) : ({ message: null, attachment: [] } as SendMessageResponse));
    await assert.rejects(sendFilesThenText({ files: [file("anh.jpg", "image")], text: "chữ kèm ảnh" }, send, (t) => t), (err: unknown) => {
      assert.ok(err instanceof ZaloNoMsgIdError);
      assert.match(err.message, /ảnh \/ file đã tới/);
      assert.match(err.message, /gửi nhiều tin dồn dập/);
      return true;
    });
  });

  it("hỏng ngay phần đầu (chưa gửi được gì): giữ nguyên lỗi gốc - lỗi mạng chưa rời máy thì vòng gửi gửi lại được", async () => {
    const send = async (): Promise<SendMessageResponse> => {
      throw dnsError();
    };
    await assert.rejects(sendFilesThenText({ files: [file("anh.jpg", "image")], text: "chữ" }, send, (t) => t), (err: unknown) => {
      assert.ok(!(err instanceof PartlySentError));
      assert.equal(isNotSentNetworkError(err), true);
      return true;
    });
  });

  it("hỏng sau khi ảnh đã đi: PartlySentError, KHÔNG coi là gửi lại được dù cùng lỗi mạng", async () => {
    const f = fakeSend();
    const send = async (c: MessageContent) => {
      if (!c.attachments) throw dnsError();
      return f.send(c);
    };
    await assert.rejects(sendFilesThenText({ files: [file("anh.jpg", "image")], text: "chữ" }, send, (t) => t), (err: unknown) => {
      assert.ok(err instanceof PartlySentError);
      assert.match(err.message, /Đã gửi được một phần/);
      assert.equal(isNotSentNetworkError(err), false);
      return true;
    });
    assert.equal(f.calls.length, 1);
  });
});

describe("ảnh / video chọn bằng nút Đính kèm File", () => {
  it("mục loại file mang cờ asFile để zca-js gửi thẻ file; ảnh của chùm thì không", async () => {
    const [asFile, asPhoto] = await toAttachmentSources([file("anh-mau.jpg", "file"), file("anh-chum.jpg", "image")]);
    const meta = (s: unknown) => (s as { metadata: Record<string, unknown> }).metadata;
    assert.equal(meta(asFile).asFile, true);
    assert.equal(meta(asPhoto).asFile, undefined);
  });

  it("ảnh dạng file đi chung nhóm file thường, không vào chùm ảnh", () => {
    const groups = splitFilesForSending([file("anh-mau.jpg", "file"), file("anh-chum.jpg", "image")]);
    assert.deepEqual(groups.map((g) => g.map((x) => x.name)), [["anh-chum.jpg"], ["anh-mau.jpg"]]);
  });
});
