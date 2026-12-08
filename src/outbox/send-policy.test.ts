import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEnv } from "../config/env-schema.js";
import { defaultSendSettings } from "../storage/send-settings-store.js";
import { evaluateSendPolicy, randomGapMs, type SendPolicyInput } from "./send-policy.js";

const settings = defaultSendSettings(parseEnv({}));
const NOW = new Date("2026-10-28T03:00:00.000Z");

const base = (o: Partial<SendPolicyInput> = {}): SendPolicyInput => ({
  now: NOW,
  localHour: 10,
  killed: false,
  killReason: null,
  mode: "single",
  recipient: { threadType: "user" },
  continuesSequence: false,
  lastAttemptAt: null,
  lastBatchAttemptAt: null,
  batchGapMs: 60_000,
  settings,
  nextBatchWindowOpenAt: "2026-10-29T00:00:00.000Z",
  ...o,
});

describe("evaluateSendPolicy - tin lẻ (người dùng chốt: thả cửa)", () => {
  it("gửi được cho cả người không phải bạn bè, lúc nửa đêm", () => {
    assert.deepEqual(evaluateSendPolicy(base({ localHour: 2 })), { action: "send" });
  });

  it("chỉ chờ đủ vài giây kể từ tin trước", () => {
    const d = evaluateSendPolicy(base({ lastAttemptAt: new Date(NOW.getTime() - 1_000) }));
    assert.deepEqual(d.action === "wait" && [d.scope, d.retryAt], ["global", "2026-10-28T03:00:02.000Z"]);
    assert.equal(evaluateSendPolicy(base({ lastAttemptAt: new Date(NOW.getTime() - 3_000) })).action, "send");
  });

  it("kill switch chặn cả tin lẻ, và kiểm lại sau 2 giây để mở khóa là tin đi ngay", () => {
    const d = evaluateSendPolicy(base({ killed: true, killReason: "x" }));
    assert.equal(d.action, "wait");
    assert.equal(d.action === "wait" && Date.parse(d.retryAt) - NOW.getTime(), 2_000);
  });
});

describe("evaluateSendPolicy - lô gửi nhiều người", () => {
  const batch = (o: Partial<SendPolicyInput> = {}) =>
    base({ mode: "batch", recipient: { threadType: "user" }, ...o });

  it("lô tới người chưa kết bạn được gửi", () => {
    assert.equal(evaluateSendPolicy(batch()).action, "send");
  });

  it("lô vào nhóm vẫn bị từ chối", () => {
    assert.equal(evaluateSendPolicy(batch({ recipient: { threadType: "group" } })).action, "reject");
  });

  it("ngoài khung giờ / chưa đủ nhịp giữa hai người: chỉ dời riêng tin lô (scope item)", () => {
    for (const o of [
      { localHour: settings.batchWindowEndHour },
      { localHour: settings.batchWindowStartHour - 1 },
      { lastBatchAttemptAt: new Date(NOW.getTime() - 10_000) },
    ]) {
      const d = evaluateSendPolicy(batch(o));
      assert.equal(d.action === "wait" && d.scope, "item", JSON.stringify(o));
    }
    assert.equal(evaluateSendPolicy(batch({ lastBatchAttemptAt: new Date(NOW.getTime() - 61_000) })).action, "send");
  });

  it("phần sau của chuỗi tin tới một người: đi tiếp ngay, không chờ nhịp lô hay khung giờ, chỉ cách vài giây", () => {
    const next = (o: Partial<SendPolicyInput>) => batch({ continuesSequence: true, ...o });
    assert.equal(evaluateSendPolicy(next({ lastBatchAttemptAt: new Date(NOW.getTime() - 5_000) })).action, "send");
    assert.equal(evaluateSendPolicy(next({ localHour: settings.batchWindowEndHour })).action, "send");
    const d = evaluateSendPolicy(next({ lastAttemptAt: new Date(NOW.getTime() - 1_000) }));
    assert.equal(d.action === "wait" && d.scope, "global");
    assert.equal(evaluateSendPolicy(next({ recipient: { threadType: "group" } })).action, "reject");
  });

  it("randomGapMs nằm trong [min, max]", () => {
    assert.equal(randomGapMs(45, 180, () => 0), 45_000);
    assert.equal(randomGapMs(45, 180, () => 1), 180_000);
  });
});
