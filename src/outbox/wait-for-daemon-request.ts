/**
 * Nơi yêu cầu (MCP / dashboard) chờ daemon làm xong một yêu cầu đã ghi: hỏi lại mỗi nhịp tới khi xong / lỗi. Hết giờ thì tự
 * đánh lỗi yêu cầu để daemon không làm muộn; nếu daemon vừa kịp làm xong đúng lúc đó thì vẫn trả kết quả.
 */
export type DaemonRequestState = { doneAt: string | null; error: string | null };
export type WaitOutcome<R> = { ok: true; req: R } | { ok: false; error: string; timedOut?: boolean };

const POLL_MS = 200;

export async function waitForDaemonRequest<R extends DaemonRequestState>(o: {
  get: () => R | null;
  /** Đánh lỗi nếu còn chờ; false = đã xong / đã lỗi */
  fail: (error: string) => boolean;
  waitMs: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<WaitOutcome<R>> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)));
  const deadline = Date.now() + o.waitMs;
  for (;;) {
    const req = o.get();
    if (req?.error) return { ok: false, error: req.error };
    if (req?.doneAt) return { ok: true, req };
    if (Date.now() >= deadline) break;
    await sleep(POLL_MS);
  }
  if (o.fail("Hết giờ chờ daemon")) {
    return { ok: false, timedOut: true, error: "Daemon chưa làm kịp (có thể đang mất kết nối Zalo) - đã bỏ, thử lại sau." };
  }
  const req = o.get();
  return req?.doneAt ? { ok: true, req } : { ok: false, error: req?.error ?? "Không rõ kết quả." };
}
