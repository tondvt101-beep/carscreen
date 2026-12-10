/*
 * สร้างไอคอนแอป CarScreen เป็น PNG (ไม่ต้องติดตั้งอะไรเพิ่ม ใช้แค่ Node.js)
 * ใช้: node tools/make-icons.js
 * รูป: พื้นน้ำเงินเข้ม + จอวิดีโอ (ปุ่มเล่น) + หมุดแผนที่ในจอเล็ก
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/* ระยะเครื่องหมาย (signed distance) ของรูปทรงพื้นฐาน หน่วย = สัดส่วนของขนาดภาพ (0..1) */
const sdRoundRect = (x, y, cx, cy, hw, hh, r) => {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const sdCircle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;
function sdTriangle(x, y, a, b, c) {
  // ระยะถึงสามเหลี่ยม (ลบ = ข้างใน)
  const edge = (p, q) => {
    const ex = q[0] - p[0], ey = q[1] - p[1], wx = x - p[0], wy = y - p[1];
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    return Math.hypot(wx - ex * t, wy - ey * t);
  };
  const d = Math.min(edge(a, b), edge(b, c), edge(c, a));
  const s = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const s1 = s(a, b), s2 = s(b, c), s3 = s(c, a);
  const inside = (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  return inside ? -d : d;
}

function draw(size, opts) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.2 / size;
  const pad = opts.maskable ? 0.12 : 0;     // maskable: เนื้อหาอยู่ในวงกลมปลอดภัย 80%
  const S = v => pad + v * (1 - 2 * pad);    // แปลงพิกัดเนื้อหาเข้าในกรอบปลอดภัย
  const layers = [];
  // พื้นหลัง
  if (opts.maskable) layers.push({ d: () => -1, col: [11, 18, 28] });
  else layers.push({ d: (x, y) => sdRoundRect(x, y, 0.5, 0.5, 0.5, 0.5, 0.22), col: [11, 18, 28] });
  // จอใหญ่
  layers.push({ d: (x, y) => sdRoundRect(x, y, S(0.5), S(0.47), 0.37 * (1 - 2 * pad), 0.27 * (1 - 2 * pad), 0.06 * (1 - 2 * pad)), col: [77, 163, 255] });
  layers.push({ d: (x, y) => sdRoundRect(x, y, S(0.5), S(0.47), 0.33 * (1 - 2 * pad), 0.23 * (1 - 2 * pad), 0.035 * (1 - 2 * pad)), col: [18, 30, 46] });
  // ปุ่มเล่น
  layers.push({ d: (x, y) => sdTriangle(x, y, [S(0.36), S(0.33)], [S(0.36), S(0.55)], [S(0.54), S(0.44)]), col: [238, 243, 248] });
  // จอเล็ก (แผนที่) มุมขวาล่าง
  layers.push({ d: (x, y) => sdRoundRect(x, y, S(0.69), S(0.67), 0.17 * (1 - 2 * pad), 0.13 * (1 - 2 * pad), 0.035 * (1 - 2 * pad)), col: [11, 18, 28] });
  layers.push({ d: (x, y) => sdRoundRect(x, y, S(0.69), S(0.67), 0.145 * (1 - 2 * pad), 0.105 * (1 - 2 * pad), 0.025 * (1 - 2 * pad)), col: [65, 209, 139] });
  // หมุดแผนที่
  layers.push({ d: (x, y) => Math.min(sdCircle(x, y, S(0.69), S(0.635), 0.045 * (1 - 2 * pad)), sdTriangle(x, y, [S(0.655), S(0.65)], [S(0.725), S(0.65)], [S(0.69), S(0.72)])), col: [11, 18, 28] });
  layers.push({ d: (x, y) => sdCircle(x, y, S(0.69), S(0.635), 0.018 * (1 - 2 * pad)), col: [65, 209, 139] });

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5) / size, y = (py + 0.5) / size;
      let r = 0, g = 0, b = 0, a = 0;
      for (const L of layers) {
        const cov = Math.max(0, Math.min(1, 0.5 - L.d(x, y) / aa));
        if (cov <= 0) continue;
        r = r * (1 - cov) + L.col[0] * cov; g = g * (1 - cov) + L.col[1] * cov; b = b * (1 - cov) + L.col[2] * cov;
        a = a * (1 - cov) + 255 * cov;
      }
      const i = (py * size + px) * 4;
      // r g b ข้างบนคิดแบบ premultiplied กับพื้นดำ: แปลงกลับ
      const k = a > 0 ? 255 / a : 0;
      buf[i] = Math.round(Math.min(255, r * k)); buf[i + 1] = Math.round(Math.min(255, g * k)); buf[i + 2] = Math.round(Math.min(255, b * k)); buf[i + 3] = Math.round(a);
    }
  }
  return png(size, size, buf);
}

const out = path.join(__dirname, '..', 'icons');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon-192.png'), draw(192, {}));
fs.writeFileSync(path.join(out, 'icon-512.png'), draw(512, {}));
fs.writeFileSync(path.join(out, 'icon-maskable-512.png'), draw(512, { maskable: true }));
fs.writeFileSync(path.join(out, 'apple-touch-icon.png'), draw(180, { maskable: true }));
console.log('สร้างไอคอนแล้วที่', out);
