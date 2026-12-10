/*
 * เซิร์ฟเวอร์ทดสอบในเครื่อง (ไม่ต้องติดตั้งอะไรเพิ่ม ใช้แค่ Node.js)
 * ใช้: node tools/serve.js [พอร์ต]   แล้วเปิด http://localhost:8765
 * localhost นับเป็น "ปลอดภัย" เหมือน HTTPS จึงทดสอบ GPS / Service Worker ได้บนคอมพิวเตอร์
 * (บนมือถือจริงต้องอัปโหลดขึ้นโฮสต์ HTTPS ตาม README ข้อ 2)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +(process.argv[2] || process.env.PORT || 8765);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8', '.m3u': 'audio/x-mpegurl',
  '.mp4': 'video/mp4', '.webm': 'video/webm'
};

http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.resolve(ROOT, '.' + p);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.stat(file, (err, s) => {
    if (err || !s.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('ไม่พบไฟล์'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}).listen(PORT, '127.0.0.1', () => console.log('CarScreen ทดสอบที่ http://localhost:' + PORT));
