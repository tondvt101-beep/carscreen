/*
 * CarScreen — เปลี่ยนเลขรุ่นทีเดียว 3 ที่ (js/app.js, sw.js, version.json) ก่อน push ขึ้นเว็บ
 * มือถือเทียบเลขใน version.json กับรุ่นที่เปิดอยู่ ถ้าต่างกันจะอัปเดตเอง
 *
 * ใช้:  node tools/bump.js            → เพิ่มเลขท้าย (1.1.0 → 1.1.1)
 *       node tools/bump.js 1.2.0      → ตั้งเป็นรุ่นที่ระบุ
 */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const p = f => path.join(root, f);

const appJs = fs.readFileSync(p('js/app.js'), 'utf8');
const m = appJs.match(/const VERSION = '(\d+)\.(\d+)\.(\d+)'/);
if (!m) { console.error('หา VERSION ใน js/app.js ไม่เจอ'); process.exit(1); }
const cur = `${m[1]}.${m[2]}.${m[3]}`;
const next = process.argv[2] || `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
if (!/^\d+\.\d+\.\d+$/.test(next)) { console.error('เลขรุ่นต้องเป็นแบบ 1.2.3'); process.exit(1); }

function swap(file, re, to) {
  const s = fs.readFileSync(p(file), 'utf8');
  if (!re.test(s)) { console.error('หาเลขรุ่นใน ' + file + ' ไม่เจอ'); process.exit(1); }
  fs.writeFileSync(p(file), s.replace(re, to));
}
swap('js/app.js', /const VERSION = '[\d.]+'/, `const VERSION = '${next}'`);
swap('sw.js', /const CACHE = 'carscreen-v[\d.]+'/, `const CACHE = 'carscreen-v${next}'`);
fs.writeFileSync(p('version.json'), JSON.stringify({ version: next }) + '\n');
console.log(`CarScreen ${cur} → ${next} (app.js, sw.js, version.json)`);
