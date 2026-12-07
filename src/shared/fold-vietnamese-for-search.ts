/**
 * Đưa chữ tiếng Việt về dạng phẳng để tìm kiếm: bỏ dấu, chữ thường.
 * "Hẹn ĐI ăn" và "hen di an" phải ra cùng một chuỗi.
 *
 * `đ`/`Đ` phải thay TƯỜNG MINH: U+0111 là một chữ cái riêng chứ không phải chữ
 * nền cộng dấu tổ hợp, nên `normalize("NFD")` không tách được (cũng vì vậy mà
 * `remove_diacritics` của FTS5 không xử lý nó).
 *
 * Module thuần.
 */

// Khối dấu phụ tổ hợp U+0300-U+036F, dựng bằng mã số cho dễ đọc trong editor
const COMBINING_MARKS = new RegExp(`[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`, "g");

export function foldVietnameseForSearch(text: string): string {
  return text.replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/** Tối đa chừng này mẩu chữ / số trong một câu tìm kiểu từng từ */
const MAX_TOKENS = 16;
/**
 * Tối đa chừng này chữ trong một câu tìm kiểu nguyên cụm. Trình duyệt tô xanh theo ĐÚNG số chữ này
 * (web/src/shared/search-snippet.ts): server bỏ bớt chữ cuối mà trình duyệt không bỏ thì tin ra nhưng không tô được
 */
export const PHRASE_MAX_TOKENS = 64;

/**
 * Biến câu tìm của người dùng/model thành biểu thức FTS5 an toàn. Các từ cách nhau bằng dấu cách: mỗi từ phải có
 * (AND ngầm), không cần liền nhau. Trong MỘT từ, các mẩu nối bằng dấu (`@ . / - :`...) phải đứng LIỀN nhau đúng thứ tự
 * (cụm FTS5): "admin@example.com" chỉ ra tin có đúng địa chỉ đó (cả "admin.example.com" như Zalo PC), không
 * ra tin chỉ có "admin" ở một chỗ và "example.com" ở chỗ khác; tương tự link, số điện thoại "0900.000.111", ngày
 * "13/10". Mỗi cụm nằm trong ngoặc kép và chỉ gồm chữ / số, nên ký tự đặc biệt của cú pháp FTS5 (`*`, `:`, `NEAR`,
 * `-`...) không bao giờ được hiểu là toán tử.
 *
 * Trả `null` khi không còn từ nào để tìm.
 */
export function buildFtsMatchExpression(query: string): string | null {
  const phrases: string[] = [];
  let budget = MAX_TOKENS;
  for (const word of foldVietnameseForSearch(query).split(/\s+/)) {
    const tokens = word
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length > 0)
      .slice(0, budget);
    if (tokens.length === 0) continue;
    phrases.push(`"${tokens.join(" ")}"`);
    budget -= tokens.length;
    if (budget <= 0) break;
  }
  return phrases.length > 0 ? phrases.join(" ") : null;
}

/**
 * Câu tìm thành MỘT cụm FTS5 như ô Tìm kiếm của Zalo: mọi chữ / số của câu phải đứng LIỀN nhau đúng thứ tự (dấu câu, dấu
 * cách ở giữa là gì cũng được), không phân biệt dấu / hoa thường. "dắt con dê" chỉ ra tin có đúng cụm đó, không ra tin chỉ
 * rải rác "dắt", "con", "dê" ở các chỗ khác nhau (chữ tiếng Việt bỏ dấu ngắn và rất hay gặp nên kiểu đó ra rất nhiều tin).
 * Chữ CUỐI khớp đầu chữ như Zalo khi đang gõ dở ("dắt con d" ra "dắt con dê"), trừ khi cả câu chỉ là MỘT chữ cái: khớp đầu chữ
 * cho một chữ cái quét gần như cả kho (chậm, mà truy vấn chạy đồng bộ trong daemon) nên chữ cái lẻ vẫn khớp nguyên chữ.
 * Chỉ gồm chữ / số trong ngoặc kép (và dấu `*` khớp đầu chữ do code thêm) nên chữ người dùng gõ không thành toán tử FTS5.
 * Trả `null` khi không còn chữ nào để tìm.
 */
export function buildFtsPhraseExpression(query: string): string | null {
  const tokens = phraseTokens(query);
  if (tokens.length === 0) return null;
  return `"${tokens.join(" ")}"${lastTokenIsPrefix(tokens) ? " *" : ""}`;
}

/** Các chữ / số của câu tìm theo kiểu cụm (đã bỏ dấu, chữ thường) */
export function phraseTokens(query: string): string[] {
  return foldVietnameseForSearch(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0)
    .slice(0, PHRASE_MAX_TOKENS);
}

/** Chữ cuối của cụm được khớp đầu chữ không (dùng chung cho server tìm và trình duyệt tô xanh) */
export function lastTokenIsPrefix(tokens: string[]): boolean {
  return tokens.length >= 2 || (tokens[0]?.length ?? 0) >= 2;
}
