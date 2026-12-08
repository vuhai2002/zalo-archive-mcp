import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isNotSentNetworkError, PartlySentError, shortRaw, ZaloNoMsgIdError } from "./outbox-send-failure-kinds.js";

/** Lỗi dạng fetch của Node: TypeError "fetch failed", lỗi thật nằm trong `cause` */
const fetchFailed = (cause: unknown) => new TypeError("fetch failed", { cause });
const withCode = (code: string) => Object.assign(new Error(code), { code });

describe("lỗi mạng nào gửi lại được (yêu cầu chưa rời máy)", () => {
  it("chưa phân giải được tên miền, bị từ chối kết nối, nối quá lâu, mạng không tới: gửi lại được", () => {
    for (const code of ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]) {
      assert.equal(isNotSentNetworkError(fetchFailed(withCode(code))), true, code);
    }
  });

  it("thử nhiều địa chỉ cùng hỏng lúc nối (AggregateError): gửi lại được khi MỌI lỗi con đều là lỗi lúc nối", () => {
    assert.equal(isNotSentNetworkError(fetchFailed(new AggregateError([withCode("ECONNREFUSED"), withCode("ENETUNREACH")]))), true);
    assert.equal(isNotSentNetworkError(fetchFailed(new AggregateError([withCode("ECONNREFUSED"), withCode("ECONNRESET")]))), false);
  });

  it("đứt giữa chừng / không rõ Zalo đã nhận chưa / lỗi Zalo trả về: KHÔNG gửi lại", () => {
    for (const code of ["ECONNRESET", "UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT", "ETIMEDOUT", "EPIPE"]) {
      assert.equal(isNotSentNetworkError(fetchFailed(withCode(code))), false, code);
    }
    assert.equal(isNotSentNetworkError(new Error("Zalo báo quá nhiều yêu cầu")), false);
    assert.equal(isNotSentNetworkError(fetchFailed(new Error("bad port"))), false);
    assert.equal(isNotSentNetworkError("chuỗi lạ"), false);
    assert.equal(isNotSentNetworkError(null), false);
  });

  it("đã gửi được một phần, hoặc Zalo đã trả lời mà thiếu mã tin: không gửi lại dù bên trong là lỗi mạng", () => {
    assert.equal(isNotSentNetworkError(new PartlySentError(fetchFailed(withCode("ENOTFOUND")))), false);
    assert.equal(isNotSentNetworkError(new ZaloNoMsgIdError("tin này", { message: null })), false);
  });
});

describe("báo lỗi rõ cho người dùng", () => {
  it("thiếu mã tin: nói rõ là dấu hiệu gửi dồn dập và nên nghỉ trước khi mở khóa", () => {
    const err = new ZaloNoMsgIdError("tin này", { message: null, attachment: [] });
    assert.match(err.message, /^Zalo không trả mã tin cho tin này - /);
    assert.match(err.message, /gửi nhiều tin dồn dập/);
    assert.match(err.message, /rồi mới mở khóa/);
    assert.deepEqual(err.raw, { message: null, attachment: [] });
  });

  it("phản hồi gốc rút gọn khi ghi log", () => {
    assert.equal(shortRaw({ a: 1 }), '{"a":1}');
    assert.equal(shortRaw(undefined), "undefined");
    assert.equal(shortRaw("x".repeat(20), 5), '"xxxx...');
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    assert.equal(shortRaw(loop), "[object Object]");
  });
});
