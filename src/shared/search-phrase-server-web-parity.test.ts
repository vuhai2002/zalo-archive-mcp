import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchRanges, PHRASE_MAX_TOKENS as WEB_PHRASE_MAX_TOKENS } from "../../web/src/shared/search-snippet.js";
import { sampleMessage } from "../storage/archive-store-test-helpers.js";
import { searchMessages } from "../storage/message-search-queries.js";
import { upsertMessage } from "../storage/message-write-store.js";
import { openArchiveDatabase } from "../storage/open-archive-database.js";
import { PHRASE_MAX_TOKENS } from "./fold-vietnamese-for-search.js";

/**
 * Ô Tìm kiếm của dashboard: server chọn tin (FTS5, kiểu nguyên cụm), trình duyệt tô xanh (regex). Hai bên phải luôn đồng ý:
 * tin nào server trả về thì trình duyệt tô được, tin nào trình duyệt tô được thì server phải trả về. Lệch là người dùng thấy
 * tin ra mà không tô, hoặc tin có chữ mà không ra.
 */
const TEXTS = [
  "Chiều nay dắt con dê qua đồi nhé, cầm thêm nắm cỏ non và sợi dây thừng ngắn để buộc nó cạnh gốc sung già.",
  "Con dê lạc lên núi, đồi trọc lốc, dắt về không nổi, qua tuần thử lại.",
  "Có con đò đi qua\nbến sông chiều.",
];

function queries(): string[] {
  const out = new Set<string>(["C", "x", "đ", "...", "sông chiều", "đò con", "CON DÊ", "dắt con dê qua đ", "cỏ non và"]);
  for (const t of TEXTS) {
    for (let i = 1; i <= t.length; i += 2) out.add(t.slice(0, i).trim());
    const words = t.split(" ");
    out.add(`${words.slice(0, 18).join(" ")} qzx`);
    out.add(words.slice(3, 9).join(" "));
  }
  out.add(Array.from({ length: PHRASE_MAX_TOKENS + 6 }, () => "xe").join(" "));
  return [...out].filter((q) => q.length > 0);
}

describe("ô Tìm kiếm: server tìm và trình duyệt tô xanh luôn khớp nhau", () => {
  it("cùng giới hạn số chữ của cụm", () => {
    assert.equal(WEB_PHRASE_MAX_TOKENS, PHRASE_MAX_TOKENS);
  });

  it("mọi câu thử (gõ dở từng bước, hơn 16 chữ, lệch đoạn sau, đảo thứ tự, một chữ cái): tin server trả về = tin tô được", () => {
    const db = openArchiveDatabase(":memory:");
    TEXTS.forEach((text, i) =>
      upsertMessage(db, sampleMessage({ msgId: `m${i}`, cliMsgId: `c${i}`, text, sentAt: `2026-03-10T0${i}:00:00.000Z` }), {
        source: "live",
        receivedAt: "2026-03-10T07:00:00.000Z",
      }),
    );
    const mismatches: string[] = [];
    for (const q of queries()) {
      const server = new Set(searchMessages(db, { query: q, matchMode: "phrase", limit: 50 }).map((m) => m.text));
      for (const t of TEXTS) {
        const highlighted = matchRanges(t, q, "phrase").length > 0;
        if (server.has(t) !== highlighted) mismatches.push(`"${q}" / "${t.slice(0, 20)}": server ${server.has(t)}, tô ${highlighted}`);
      }
    }
    assert.deepEqual(mismatches, []);
  });
});
