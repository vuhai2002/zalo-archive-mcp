import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getOutboxItem } from "../storage/outbox-store.js";
import { getKillSwitch } from "../storage/send-control-store.js";
import type { SendTextFn } from "./outbox-sender-loop.js";
import { setupOutboxSender } from "./outbox-sender-test-setup.js";

const fetchFailed = (code: string) => new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });

/** Hàm gửi giả: ném lần lượt các lỗi trong `failures`, hết thì gửi được; ghi lại chữ của từng lần GỬI ĐƯỢC */
function flakySend(failures: Error[]) {
  const delivered: string[] = [];
  let calls = 0;
  const send: SendTextFn = async (_threadId, _type, text) => {
    calls++;
    const err = failures.shift();
    if (err) throw err;
    delivered.push(text);
    return { msgId: String(500 + delivered.length) };
  };
  return { send, delivered, calls: () => calls };
}

describe("vòng gửi: mạng chưa sẵn sàng", () => {
  it("chưa phân giải được tên miền: tin trả về hàng đợi (không hỏng, không khóa), chờ rồi gửi lại đúng tin đó TRƯỚC các tin sau", async () => {
    const flaky = flakySend([fetchFailed("ENOTFOUND")]);
    const { db, sender, queue, advance } = setupOutboxSender({ send: flaky.send });
    const first = queue("u-lan", "Một");
    queue("u-lan", "Hai");

    const wait = await sender.tick();
    assert.ok(wait >= 10_000, "tạm dừng cả hàng đợi một lúc");
    const item = getOutboxItem(db, first)!;
    assert.deepEqual([item.status, item.error, getKillSwitch(db).killed], ["approved", null, false]);

    advance(5_000);
    assert.ok((await sender.tick()) > 0, "đang tạm dừng thì chưa gửi gì");
    assert.equal(flaky.calls(), 1);

    advance(15_000);
    await sender.tick();
    advance(3_000);
    await sender.tick();
    assert.deepEqual(flaky.delivered, ["Một", "Hai"]);
    assert.equal(getOutboxItem(db, first)!.status, "sent");
  });

  it("mạng chập chờn nhiều lần liền: vẫn chờ và gửi lại, không bao giờ tự khóa", async () => {
    const flaky = flakySend([fetchFailed("ENOTFOUND"), fetchFailed("ECONNREFUSED"), fetchFailed("UND_ERR_CONNECT_TIMEOUT")]);
    const { db, sender, queue, advance } = setupOutboxSender({ send: flaky.send });
    const id = queue("g-nhom", "Dê con gặm cỏ");
    for (let i = 0; i < 4; i++) {
      await sender.tick();
      advance(15_000);
    }
    assert.deepEqual([getOutboxItem(db, id)!.status, getKillSwitch(db).killed, flaky.delivered], ["sent", false, ["Dê con gặm cỏ"]]);
  });

  it("đứt giữa chừng (không rõ Zalo đã nhận chưa): vẫn đánh hỏng + khóa, không gửi lại", async () => {
    const flaky = flakySend([fetchFailed("ECONNRESET")]);
    const { db, sender, queue, advance } = setupOutboxSender({ send: flaky.send });
    const id = queue("u-lan", "x");
    await sender.tick();
    advance(60_000);
    await sender.tick();
    assert.deepEqual([getOutboxItem(db, id)!.status, getKillSwitch(db).killed, flaky.calls()], ["failed", true, 1]);
  });

  it("Zalo không trả mã tin: lý do khóa nói rõ là dấu hiệu gửi dồn dập, nên nghỉ trước khi mở", async () => {
    const { db, sender, queue } = setupOutboxSender({ send: async () => ({ msgId: null, raw: { message: null } }) });
    const id = queue("u-lan", "x");
    await sender.tick();
    assert.equal(getOutboxItem(db, id)!.status, "failed");
    assert.match(getOutboxItem(db, id)!.error ?? "", /không trả mã tin.*gửi nhiều tin dồn dập/);
    assert.match(getKillSwitch(db).reason ?? "", /^Lỗi khi gửi #\d+: Zalo không trả mã tin.*rồi mới mở khóa/);
  });
});

describe("vòng gửi: máy vừa ngủ dậy", () => {
  it("chờ cho mạng ổn định rồi mới gửi tin đến hạn trong lúc ngủ", async () => {
    const flaky = flakySend([]);
    const { sender, queue, advance } = setupOutboxSender({ send: flaky.send });
    queue("u-lan", "tin hẹn giờ");
    sender.holdAfterWake();
    const wait = await sender.tick();
    assert.ok(wait > 0 && wait <= 30_000);
    assert.equal(flaky.calls(), 0);
    advance(29_000);
    await sender.tick();
    assert.equal(flaky.calls(), 0, "chưa hết thời gian chờ");
    advance(1_000);
    await sender.tick();
    assert.deepEqual(flaky.delivered, ["tin hẹn giờ"]);
  });
});
