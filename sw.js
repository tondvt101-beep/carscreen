/*
 * CarScreen — Service Worker
 * เก็บเฉพาะไฟล์ของแอปไว้ในเครื่อง เพื่อให้ติดตั้งเป็นแอปและเปิดได้เร็ว
 * ไม่ยุ่งกับวิดีโอ สตรีม YouTube หรือ Google Maps (ปล่อยผ่านอินเทอร์เน็ตตามปกติ)
 */
const CACHE = 'carscreen-v1.0.2';
const SHELL = [
  './',
  './index.html',
  './style.css',
  './config.js',
  './manifest.json',
  './js/util.js',
  './js/layout.js',
  './js/player.js',
  './js/library.js',
  './js/map.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

const SHELL_URLS = new Set(SHELL.map(p => new URL(p, self.location.href).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('carscreen-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // CDN, YouTube, Google Maps, สตรีม: ไม่แตะ
  if (req.headers.has('range')) return;                      // วิดีโอแบบช่วงไบต์: ไม่แตะ

  // หน้าเว็บที่เปิดจากการแชร์ (index.html?url=...) ใช้ index.html ตัวเดียวกัน
  const isPage = req.mode === 'navigate';
  // เก็บเฉพาะไฟล์ของแอปตามรายการ SHELL ไฟล์อื่น (วิดีโอ เสียง ฯลฯ) ปล่อยผ่าน ไม่เก็บ
  if (!isPage && !SHELL_URLS.has(url.origin + url.pathname)) return;
  const cacheKey = isPage ? './index.html' : req;

  // ออนไลน์: เอาไฟล์ใหม่ล่าสุดก่อน (แก้ config.js แล้วมีผลทันที) / ออฟไลน์: ใช้ไฟล์ที่เก็บไว้
  event.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(isPage ? './index.html' : req, copy));
        }
        return res;
      })
      .catch(() => caches.match(cacheKey, { ignoreSearch: isPage }).then(hit => hit || caches.match('./index.html')))
  );
});
