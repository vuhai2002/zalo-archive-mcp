/**
 * Khung hình HIỂN THỊ và thời lượng của một file MP4, đọc thẳng từ cây hộp của file (`tkhd` trong `trak`, `mvhd` trong `moov`),
 * không giải mã khung hình nào. Lệnh gửi video xem trước của Zalo cần đúng rộng / cao: khai sai chiều (video dọc khai thành
 * ngang) làm ứng dụng Zalo trên điện thoại dựng sai khung phát, có ca còn crash. Không đọc được thì trả null, nơi gọi gửi
 * video đó thành thẻ file chứ không đoán.
 *
 * Bộ đọc cố ý hẹp: chỉ đi theo cây hộp, kiểm biên trước mỗi lần đọc, có trần số hộp và trần độ sâu, hỏng thì trả null.
 */
export type Mp4Info = { size: { width: number; height: number } | null; durationMs: number | null };

/** Trần số hộp duyệt qua (file nhồi hàng vạn hộp rỗng) và độ sâu đi vào hộp lồng nhau (`moov` -> `trak`) */
const MAX_BOXES = 300;
const MAX_DEPTH = 3;

/**
 * Vị trí trong THÂN hộp `tkhd` (sau 8 byte cỡ + tên): ma trận biến đổi ở 40, rộng / cao (số 16.16) ở 76. Bản version 1 dùng
 * mốc thời gian 8 byte thay vì 4 ở ba trường nên mọi thứ dịch thêm 12 byte.
 */
const TKHD_MATRIX = 40;
const TKHD_SIZE = 76;
const TKHD_V1_SHIFT = 12;

/** Thân `mvhd`: version 0 có timescale ở 12, duration (4 byte) ở 16; version 1 có timescale ở 20, duration (8 byte) ở 24 */
const MVHD_V0 = { timescale: 12, duration: 16, need: 20 };
const MVHD_V1 = { timescale: 20, duration: 24, need: 32 };

/** Quá một ngày coi như không biết (kể cả giá trị "không rõ" 0xFFFFFFFF) */
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;

function durationMs(timescale: number, duration: number): number | null {
  if (!(timescale > 0) || !(duration > 0) || !Number.isFinite(duration)) return null;
  const ms = Math.round((duration / timescale) * 1000);
  return ms > 0 && ms < MAX_DURATION_MS ? ms : null;
}

export function readMp4Info(b: Buffer): Mp4Info {
  let boxes = 0;
  let size: Mp4Info["size"] = null;
  let duration: number | null = null;

  const readTkhd = (body: number, end: number): Mp4Info["size"] => {
    const shift = b[body] === 1 ? TKHD_V1_SHIFT : 0;
    if (body + TKHD_SIZE + 8 + shift > end) return null;
    const w = b.readUInt32BE(body + TKHD_SIZE + shift) / 65536;
    const h = b.readUInt32BE(body + TKHD_SIZE + shift + 4) / 65536;
    // Track âm thanh cũng có tkhd nhưng khai 0x0
    if (!(w > 0 && h > 0)) return null;
    // Ma trận có a = 0, b != 0 là xoay 90 / 270 độ (video quay dọc bằng điện thoại lưu ngang kèm cờ xoay): khung hiển thị đảo chiều
    const m = body + TKHD_MATRIX + shift;
    const rotated = b.readInt32BE(m) === 0 && b.readInt32BE(m + 4) !== 0;
    return rotated ? { width: Math.round(h), height: Math.round(w) } : { width: Math.round(w), height: Math.round(h) };
  };

  const readMvhd = (body: number, end: number): number | null => {
    if (b[body] === 1) {
      if (body + MVHD_V1.need > end) return null;
      return durationMs(b.readUInt32BE(body + MVHD_V1.timescale), Number(b.readBigUInt64BE(body + MVHD_V1.duration)));
    }
    if (body + MVHD_V0.need > end) return null;
    return durationMs(b.readUInt32BE(body + MVHD_V0.timescale), b.readUInt32BE(body + MVHD_V0.duration));
  };

  const walk = (from: number, to: number, depth: number): void => {
    let i = from;
    while (i + 8 <= to && (size === null || duration === null) && boxes++ < MAX_BOXES) {
      let len = b.readUInt32BE(i);
      const name = b.toString("latin1", i + 4, i + 8);
      let body = i + 8;
      if (len === 1) {
        // Cỡ 64 bit nằm ngay sau tên hộp (hộp `mdat` của video dài)
        if (body + 8 > to) return;
        len = Number(b.readBigUInt64BE(body));
        body += 8;
      }
      if (len === 0) len = to - i; // hộp cuối kéo tới hết file
      if (len < 8 || !Number.isFinite(len)) return;
      const end = Math.min(i + len, to);
      if (name === "tkhd") size ??= readTkhd(body, end);
      else if (name === "mvhd") duration ??= readMvhd(body, end);
      else if ((name === "moov" || name === "trak") && depth < MAX_DEPTH) walk(body, end, depth + 1);
      i += len;
    }
  };

  try {
    walk(0, b.length, 0);
  } catch {
    // File hỏng / không phải MP4: coi như không đọc được
  }
  return { size, durationMs: duration };
}
