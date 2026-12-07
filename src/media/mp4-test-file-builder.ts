/**
 * Dựng file MP4 tối thiểu cho test (chỉ có cây hộp, không có khung hình thật): `ftyp`, tùy chọn `mdat` đứng trước, rồi `moov`
 * gồm `mvhd` (thời lượng) và các `trak` > `tkhd` (rộng / cao, cờ xoay). Đủ cho bộ đọc khung hình + thời lượng của kho.
 */
export type TestTrack = { width: number; height: number; rotated?: boolean };

const box = (name: string, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(name, 4, "latin1");
  return Buffer.concat([head, body]);
};

function mvhd(durationMs: number, version: 0 | 1): Buffer {
  const body = Buffer.alloc(version === 1 ? 112 : 100);
  body[0] = version;
  if (version === 1) {
    body.writeUInt32BE(1000, 20);
    body.writeBigUInt64BE(BigInt(durationMs), 24);
  } else {
    body.writeUInt32BE(1000, 12);
    body.writeUInt32BE(durationMs, 16);
  }
  return box("mvhd", body);
}

function tkhd(t: TestTrack, version: 0 | 1): Buffer {
  const shift = version === 1 ? 12 : 0;
  const body = Buffer.alloc(84 + shift);
  body[0] = version;
  // Ma trận: thường là đơn vị (a = 1.0); xoay 90 độ thì a = 0, b = 1.0
  body.writeInt32BE(t.rotated ? 0 : 0x10000, 40 + shift);
  body.writeInt32BE(t.rotated ? 0x10000 : 0, 44 + shift);
  body.writeUInt32BE(t.width * 65536, 76 + shift);
  body.writeUInt32BE(t.height * 65536, 80 + shift);
  return box("tkhd", body);
}

export function buildTestMp4(o: { tracks: TestTrack[]; durationMs: number; version?: 0 | 1; mdatBytesFirst?: number }): Buffer {
  const version = o.version ?? 0;
  const moov = box("moov", mvhd(o.durationMs, version), ...o.tracks.map((t) => box("trak", tkhd(t, version))));
  const ftyp = box("ftyp", Buffer.from("isom0000isom", "latin1"));
  return Buffer.concat([ftyp, ...(o.mdatBytesFirst ? [box("mdat", Buffer.alloc(o.mdatBytesFirst))] : []), moov]);
}
