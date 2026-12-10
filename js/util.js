/* CarScreen — ตัวช่วยส่วนกลาง: event, การบันทึกข้อมูล, แจ้งเตือน, คำนวณเวลาพระอาทิตย์ */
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
  CS.fmtDist = m => (m < 1000 ? `${Math.round(m)} ม.` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} กม.`);
  CS.fmtDur = ms => {
    const min = Math.max(1, Math.round(ms / 60000));
    if (min < 60) return `${min} นาที`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} ชม. ${m} นาที` : `${h} ชม.`;
  };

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
    main: 'map',          // จอหลักในโหมด pip / single: apps | map (ขับรถ: แผนที่เป็นจอหลัก)
    splitRatio: 0.5,      // สัดส่วนจอซ้าย (หรือบนเมื่อแนวตั้ง)
    splitSwap: false,     // false = ปุ่มแอปซ้าย/บน
    small: { corner: 'br', size: 1, hidden: false },  // มุม tl tr bl br, ขนาด 0 1 2 = เล็ก กลาง ใหญ่
    theme: 'dark',
    night: 'auto',        // auto | day | night
    mapType: 'roadmap',   // roadmap | hybrid
    traffic: false,
    follow: true,
    camera: null,         // {lat, lng, zoom}
    apps: null            // รหัสแอปบนปุ่ม เรียงตามลำดับ (null = ใช้ชุดเริ่มต้นใน apps.js)
  };
  // ข้อมูลของเครื่องเล่นวิดีโอเดิม (ก่อน 1.1.0) ที่ไม่ใช้แล้ว ลบทิ้งตอนโหลด
  const OLD_KEYS = ['volume', 'muted', 'loop', 'current', 'streams', 'yt', 'recentFiles', 'playlists', 'positions'];

  function loadState() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { saved = {}; }
    const old = OLD_KEYS.some(k => k in saved);
    OLD_KEYS.forEach(k => { delete saved[k]; });
    if (saved.main === 'video') saved.main = 'map';           // เดิมวิดีโอเป็นจอหลัก → ให้แผนที่เป็นจอหลัก
    const st = Object.assign({}, JSON.parse(JSON.stringify(DEFAULTS)), saved);
    st.small = Object.assign({}, DEFAULTS.small, saved.small || {});
    if (!Array.isArray(st.apps)) st.apps = null;
    if (!['pip', 'split', 'single'].includes(st.mode)) st.mode = 'pip';
    if (!['apps', 'map'].includes(st.main)) st.main = 'map';
    if (old) {
      // รายชื่อช่อง .m3u ของรุ่นเดิมเก็บใน IndexedDB: ลบฐานข้อมูลนั้นทิ้ง
      try { window.indexedDB && indexedDB.deleteDatabase('carscreen'); } catch (e) { /* ไม่เป็นไร */ }
      setTimeout(() => writeNow(), 0);
    }
    return st;
  }
  CS.state = loadState();
  CS.DEFAULTS = DEFAULTS;

  function writeNow() {
    try { localStorage.setItem(KEY, JSON.stringify(CS.state)); }
    catch (e) { console.warn('[CarScreen] บันทึกไม่ได้', e); }
  }
  CS.save = CS.debounce(writeNow, 250);
  CS.saveNow = writeNow;
  CS.resetAll = () => { try { localStorage.removeItem(KEY); } catch (e) { /* ไม่เป็นไร */ } };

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
  CS.isAndroid = /Android/i.test(ua);
  CS.isStandalone = () => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true;
})();
