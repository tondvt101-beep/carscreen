/*
 * CarScreen — Service Worker
 * เก็บเฉพาะไฟล์ของแอปไว้ในเครื่อง เพื่อให้ติดตั้งเป็นแอปและเปิดได้แม้เน็ตหลุด
 * ออนไลน์: ดึงไฟล์ใหม่จากเว็บทุกครั้ง (ถามเซิร์ฟเวอร์ว่าเปลี่ยนไหม ไม่ใช้สำเนาเก่าของเบราว์เซอร์) จึงอัปเดตทันทีที่ push
 * ไม่ยุ่งกับ YouTube, เว็บอื่น หรือ version.json (ปล่อยผ่านอินเทอร์เน็ตตามปกติ)
 */
const CACHE = 'carscreen-v3.1.0';
const SHELL = [
  './',
  './index.html',
  './go.html',
  './style.css',
  './manifest.json',
  './js/util.js',
  './js/apps.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

const SHELL_URLS = new Set(SHELL.map(p => new URL(p, self.location.href).href));

self.addEventListener('install', event => {
  // cache: 'reload' = ดึงจากเว็บจริง ไม่เอาสำเนาเก่าของเบราว์เซอร์มาเก็บ
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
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
  if (url.origin !== self.location.origin) return;           // YouTube และเว็บอื่น: ไม่แตะ

  // หน้าหลัก (/, index.html?source=pwa ฯลฯ) ใช้ index.html ตัวเดียวกัน · go.html เก็บแยกของมันเอง
  const isPage = req.mode === 'navigate' && /\/(index\.html)?$/.test(url.pathname);
  // เก็บเฉพาะไฟล์ของแอปตามรายการ SHELL ไฟล์อื่น (เช่น version.json) ปล่อยผ่าน ไม่เก็บ
  if (!isPage && !SHELL_URLS.has(url.origin + url.pathname)) return;
  const cacheKey = isPage ? './index.html' : new Request(url.origin + url.pathname);

  // ออนไลน์: เอาไฟล์ใหม่ล่าสุดก่อน (cache: 'no-cache' = ถามเว็บทุกครั้ง ไม่ใช้สำเนาเก่า 10 นาทีของ GitHub Pages)
  // ออฟไลน์: ใช้ไฟล์ที่เก็บไว้
  event.respondWith(
    (isPage ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req, { cache: 'no-cache' }))
      .then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(cacheKey, copy));
        }
        return res;
      })
      .catch(() => caches.match(cacheKey).then(hit => hit || caches.match('./index.html')))
  );
});
