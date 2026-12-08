import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ZaloApiError } from "zca-js";
import { RenewLinkReplyWaiter } from "./renew-link-control-listener.js";
import { forwardPhotoByRenewLink, forwardPhotoParams, renewInputOf, type ForwardPhotoRequest, type ForwardPhotoSteps } from "./zca-forward-photo-by-renew-link-api.js";

const photo = { oriUrl: "https://f1.zdn.vn/a-hd.jpg", thumbUrl: "https://f1.zdn.vn/a-nho.jpg", hdUrl: "https://f1.zdn.vn/a-hd.jpg", width: 640, height: 480, hdSize: 2000 };
const toUser: ForwardPhotoRequest = { threadType: "user", threadId: "u-lan", isMyDocuments: false, photo };
const renewed = { oriUrl: "https://f2.zdn.vn/moi.jpg", hdUrl: "https://f2.zdn.vn/moi-hd.jpg", thumbUrl: "https://f2.zdn.vn/moi-nho.jpg" };

describe("tham số chuyển tiếp ảnh không tải lên lại", () => {
  it("xin link mới: thông tin ảnh gốc, link gốc lặp lại ở `url`; nhóm và My Documents đánh dấu isGroup, My Documents thêm isClone", () => {
    assert.deepEqual(renewInputOf(toUser, "11"), {
      threadId: "u-lan",
      isGroup: false,
      mediaType: 2,
      msgInfo: { title: "", oriUrl: photo.oriUrl, thumbUrl: photo.thumbUrl, hdUrl: photo.hdUrl, width: 640, height: 480, properties: null, hdSize: 2000, url: photo.oriUrl },
      clientId: "11",
    });
    assert.equal(renewInputOf({ ...toUser, threadType: "group", threadId: "g-1" }, "11").isGroup, true);
    const mine = renewInputOf({ ...toUser, isMyDocuments: true }, "11");
    assert.deepEqual([mine.isGroup, mine.msgInfo.isClone], [true, 1]);
  });

  it("lệnh chuyển tiếp: link mới thay link gốc, `url` vẫn là link gốc; người dùng toId + imei, nhóm dùng grid", () => {
    const p = forwardPhotoParams(toUser, renewed, "11", "may-1");
    assert.deepEqual({ ...p, msgInfo: JSON.parse(String(p.msgInfo)) }, {
      toId: "u-lan",
      imei: "may-1",
      ttl: 0,
      zsource: 702,
      msgType: 2,
      clientId: "11",
      msgInfo: { title: "", ...renewed, width: 640, height: 480, properties: null, hdSize: 2000, url: photo.oriUrl, normalUrl: "" },
    });
    const g = forwardPhotoParams({ ...toUser, threadType: "group", threadId: "g-1" }, renewed, "11", "may-1");
    assert.deepEqual([g.grid, g.visibility, "toId" in g, "imei" in g], ["g-1", 0, false, false]);
  });
});

describe("chuyển tiếp ảnh hai bước: xin link mới rồi chuyển tiếp", () => {
  /** `renew` trả gì thì Zalo "trả lời" lệnh xin link như vậy; ghi lại các lệnh chuyển tiếp đã gửi */
  function steps(renew: ForwardPhotoSteps["renew"], forwardAnswer: unknown = { msgId: 900 }) {
    const replies = new RenewLinkReplyWaiter();
    const forwards: Array<{ threadId: string; links: unknown; clientId: string }> = [];
    const s: ForwardPhotoSteps = {
      renew,
      replies,
      waitMs: 20,
      forward: async (req, links, clientId) => {
        forwards.push({ threadId: req.threadId, links, clientId });
        if (forwardAnswer instanceof Error) throw forwardAnswer;
        return forwardAnswer;
      },
    };
    return { s, replies, forwards };
  }

  it("Zalo trả link ngay: chuyển tiếp với link đó, cùng mã phía máy với lệnh xin link", async () => {
    let renewClientId = "";
    const t = steps(async (input) => ((renewClientId = input.clientId ?? ""), { normal: renewed.oriUrl, hd: renewed.hdUrl, thumb: renewed.thumbUrl }));
    assert.deepEqual(await forwardPhotoByRenewLink(toUser, t.s), { sent: true, msgId: "900" });
    assert.deepEqual(t.forwards, [{ threadId: "u-lan", links: renewed, clientId: renewClientId }]);
  });

  it("Zalo hẹn trả sau: chờ link về qua websocket (ghép theo link gốc) rồi mới chuyển tiếp", async () => {
    const t = steps(async () => {
      // Sự kiện về trước cả câu trả lời của lệnh xin link
      t.replies.deliver([{ key: photo.oriUrl, ok: true, bag: { normalUrl: renewed.oriUrl } }]);
      return { async: true };
    });
    assert.deepEqual(await forwardPhotoByRenewLink(toUser, t.s), { sent: true, msgId: "900" });
    assert.deepEqual(t.forwards[0]!.links, { oriUrl: renewed.oriUrl, hdUrl: "", thumbUrl: "" });
  });

  it("không cấp được link (Zalo báo lỗi qua websocket, trả mã lỗi, hết giờ chờ, trả lời lạ): chưa gửi gì, không gọi lệnh chuyển tiếp", async () => {
    const byEvent = steps(async () => (byEvent.replies.deliver([{ key: photo.oriUrl, ok: false, error: "mã lỗi 5" }]), { async: true }));
    assert.deepEqual(await forwardPhotoByRenewLink(toUser, byEvent.s), { sent: false, reason: "Zalo không cấp link ảnh mới (mã lỗi 5)" });
    const byCode = steps(async () => Promise.reject(new ZaloApiError("tham số sai", 112)));
    assert.equal((await forwardPhotoByRenewLink(toUser, byCode.s)).sent, false);
    const late = steps(async () => ({ async: true }));
    assert.deepEqual(await forwardPhotoByRenewLink(toUser, late.s), { sent: false, reason: "hết giờ chờ Zalo cấp link ảnh mới" });
    const odd = steps(async () => ({ gi_do: 1 }));
    assert.equal((await forwardPhotoByRenewLink(toUser, odd.s)).sent, false);
    assert.deepEqual([byEvent.forwards, byCode.forwards, late.forwards, odd.forwards], [[], [], [], []]);
  });

  it("lỗi mạng khi xin link, lỗi ở lệnh chuyển tiếp: ném nguyên lỗi; Zalo báo xong mà thiếu mã tin: msgId null", async () => {
    const net = steps(async () => Promise.reject(new TypeError("fetch failed")));
    await assert.rejects(forwardPhotoByRenewLink(toUser, net.s), /fetch failed/);
    const direct = async () => ({ normal: renewed.oriUrl });
    await assert.rejects(forwardPhotoByRenewLink(toUser, steps(direct, new ZaloApiError("cổng dê đóng", 114)).s), /cổng dê đóng/);
    assert.deepEqual(await forwardPhotoByRenewLink(toUser, steps(direct, {}).s), { sent: true, msgId: null });
  });
});
