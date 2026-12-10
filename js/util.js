/* CarScreen — ตัวช่วยส่วนกลาง: event, การบันทึกข้อมูล, IndexedDB, แจ้งเตือน, คำนวณเวลาพระอาทิตย์ */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  /* ---------- event ภายในแอป ---------- */
  const handlers = {};
  CS.on = (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); };
  CS.emit = (ev, data) => {
    (handlers[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error('[CarScreen]', ev, e); } });
  };

  CS.$ = (sel, root) => (root || document).querySelector(sel);
  CS.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  CS.icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  CS.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  CS.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* ---------- รูปแบบตัวเลข ---------- */
  CS.fmtTime = sec => {
    if (!isFinite(sec) || sec < 0) return '';
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    const pad = n => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  };
  CS.fmtDist = m => (m < 1000 ? `${Math.round(m)} ม.` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} กม.`);
  CS.fmtDur = ms => {
    const min = Math.max(1, Math.round(ms / 60000));
    if (min < 60) return `${min} นาที`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} ชม. ${m} นาที` : `${h} ชม.`;
  };

  /* ---------- โหลดสคริปต์จาก CDN ครั้งเดียว ---------- */
  const scriptCache = {};
  CS.loadScript = src => scriptCache[src] || (scriptCache[src] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { delete scriptCache[src]; s.remove(); reject(new Error('โหลดสคริปต์ไม่ได้: ' + src)); };
    document.head.appendChild(s);
  }));

  /* ---------- แจ้งเตือนบนจอ ---------- */
  CS.toast = (msg, type = 'info', ms = 5000) => {
    const box = CS.$('#toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => el.remove(), ms);
  };

  /* ---------- ข้อมูลที่บันทึกใน localStorage ---------- */
  const KEY = 'carscreen.v1';
  const DEFAULTS = {
    mode: 'pip',          // pip | split | single
    main: 'video',        // จอหลักในโหมด pip / single: video | map
    splitRatio: 0.5,      // สัดส่วนจอซ้าย (หรือบนเมื่อแนวตั้ง)
    splitSwap: false,     // false = วิดีโอซ้าย/บน
    small: { corner: 'br', size: 1, hidden: false },  // มุม tl tr bl br, ขนาด 0 1 2 = เล็ก กลาง ใหญ่
    theme: 'dark',
    night: 'auto',        // auto | day | night
    mapType: 'roadmap',   // roadmap | hybrid
    traffic: false,
    follow: true,
    camera: null,         // {lat, lng, zoom}
    volume: 1,
    muted: false,
    loop: 'off',          // off | all | one
    current: null,        // รายการที่เล่นล่าสุด
    streams: [],          // [{name, url}]
    yt: [],               // [{url, videoId, listId, start, title}]
    recentFiles: [],      // [{name, size, type, lastModified}]
    playlists: [],        // รายชื่อไฟล์ .m3u ที่นำเข้า (ตัวช่องอยู่ใน IndexedDB)
    positions: {}         // จุดที่ดูค้างไว้ key -> {t, d, ts}
  };

  function loadState() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { saved = {}; }
    const st = Object.assign({}, JSON.parse(JSON.stringify(DEFAULTS)), saved);
    st.small = Object.assign({}, DEFAULTS.small, saved.small || {});
    ['streams', 'yt', 'recentFiles', 'playlists'].forEach(k => { if (!Array.isArray(st[k])) st[k] = []; });
    if (!st.positions || typeof st.positions !== 'object') st.positions = {};
    if (!['pip', 'split', 'single'].includes(st.mode)) st.mode = 'pip';
    if (!['video', 'map'].includes(st.main)) st.main = 'video';
    return st;
  }
  CS.state = loadState();
  CS.DEFAULTS = DEFAULTS;

  function writeNow() {
    try {
      localStorage.setItem(KEY, JSON.stringify(CS.state));
    } catch (e) {
      // เต็ม: ตัดจุดที่ดูค้างไว้เก่า ๆ ออกครึ่งหนึ่งแล้วลองใหม่
      try {
        const keys = Object.keys(CS.state.positions).sort((a, b) => CS.state.positions[a].ts - CS.state.positions[b].ts);
        keys.slice(0, Math.ceil(keys.length / 2)).forEach(k => delete CS.state.positions[k]);
        localStorage.setItem(KEY, JSON.stringify(CS.state));
      } catch (e2) { console.warn('[CarScreen] บันทึกไม่ได้', e2); }
    }
  }
  CS.save = CS.debounce(writeNow, 250);
  CS.saveNow = writeNow;
  CS.resetAll = () => { try { localStorage.removeItem(KEY); } catch (e) { /* ไม่เป็นไร */ } };

  /* จุดที่ดูค้างไว้ของแต่ละคลิป (เก็บไม่เกิน 300 รายการ) */
  CS.getPos = key => (key && CS.state.positions[key]) || null;
  CS.setPos = (key, t, d) => {
    if (!key || !isFinite(t)) return;
    const p = CS.state.positions;
    if (d && isFinite(d) && t > d - 8) delete p[key];      // ดูจบแล้ว ไม่ต้องจำ
    else if (t >= 5) p[key] = { t: Math.floor(t), d: isFinite(d) ? Math.floor(d) : 0, ts: Date.now() };
    const keys = Object.keys(p);
    if (keys.length > 300) {
      keys.sort((a, b) => p[a].ts - p[b].ts).slice(0, keys.length - 300).forEach(k => delete p[k]);
    }
    CS.save();
  };

  /* ---------- IndexedDB สำหรับรายชื่อช่องจากไฟล์ .m3u (ใหญ่เกิน localStorage) ---------- */
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('เบราว์เซอร์นี้ไม่มี IndexedDB')); return; }
      const req = indexedDB.open('carscreen', 1);
      req.onupgradeneeded = () => { req.result.createObjectStore('playlists', { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(d => new Promise((resolve, reject) => {
      const t = d.transaction('playlists', mode);
      const store = t.objectStore('playlists');
      const r = fn(store);
      t.oncomplete = () => resolve(r && r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }
  CS.idb = {
    put: obj => tx('readwrite', s => s.put(obj)),
    get: id => tx('readonly', s => s.get(id)),
    del: id => tx('readwrite', s => s.delete(id)),
    clear: () => tx('readwrite', s => s.clear())
  };

  /* ---------- เวลาพระอาทิตย์ขึ้น/ตก (สูตรดาราศาสตร์มาตรฐาน แบบเดียวกับ NOAA/SunCalc) ---------- */
  CS.sunTimes = (date, lat, lng) => {
    const rad = Math.PI / 180, dayMs = 86400000, J1970 = 2440588, J2000 = 2451545, J0 = 0.0009;
    const e = rad * 23.4397;
    const toDays = d => d.valueOf() / dayMs - 0.5 + J1970 - J2000;
    const fromJulian = j => new Date((j + 0.5 - J1970) * dayMs);
    const lw = rad * -lng, phi = rad * lat, d = toDays(date);
    const n = Math.round(d - J0 - lw / (2 * Math.PI));
    const ds = J0 + lw / (2 * Math.PI) + n;
    const M = rad * (357.5291 + 0.98560028 * ds);
    const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    const L = M + C + rad * 102.9372 + Math.PI;
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const Jnoon = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    const h0 = -0.833 * rad;
    const cosW = (Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    if (cosW < -1 || cosW > 1) return null;   // ขั้วโลก: ไม่มีขึ้น/ตกในวันนั้น
    const w = Math.acos(cosW);
    const a = J0 + (w + lw) / (2 * Math.PI) + n;
    const Jset = J2000 + a + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    const Jrise = Jnoon - (Jset - Jnoon);
    return { rise: fromJulian(Jrise), set: fromJulian(Jset) };
  };
  CS.isNightAt = (now, lat, lng) => {
    if (isFinite(lat) && isFinite(lng)) {
      const t = CS.sunTimes(now, lat, lng);
      if (t) return now < t.rise || now > t.set;
    }
    const h = now.getHours();
    return h >= 18 || h < 6;
  };

  /* ---------- ข้อมูลเครื่อง ---------- */
  const ua = navigator.userAgent || '';
  CS.isIOS = /iP(hone|od|ad)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  CS.isAppleWebKit = /AppleWebKit/.test(ua) && /Apple/.test(navigator.vendor || '') && !/CriOS|FxiOS|EdgiOS/.test(ua);
})();
