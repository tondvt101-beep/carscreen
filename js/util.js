/* CarScreen — ตัวช่วยส่วนกลาง: event, การบันทึกข้อมูล, แจ้งเตือน, ข้อมูลเครื่อง */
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
    ytKey: '',            // กุญแจ YouTube Data API ของผู้ใช้ (เก็บในเครื่องนี้เท่านั้น)
    ytHistory: [],        // คลิปที่ดูล่าสุด [{id, t, c, d}]
    ytLast: null,         // คลิปล่าสุด + ตำแหน่งที่ดูถึง {id, t, c, d, pos}
    ytQuota: null         // จำนวนครั้งที่ค้นวันนี้ {day (เวลาแปซิฟิก), n}
  };
  // ข้อมูลรุ่นเดิมที่ไม่ใช้แล้ว ลบทิ้งตอนโหลด: เครื่องเล่นวิดีโอ (ก่อน 1.1.0) + ปุ่มแอป (1.1.x) + แผนที่/โหมดจอ (1.x, เอาออกใน 2.0.0) + โหมดแอป YouTube (1.2.2)
  const PLAYER_KEYS = ['volume', 'muted', 'loop', 'current', 'streams', 'yt', 'recentFiles', 'playlists', 'positions'];
  const OLD_KEYS = PLAYER_KEYS.concat(['apps', 'mode', 'main', 'splitRatio', 'splitSwap', 'small', 'theme', 'night', 'mapType', 'traffic', 'follow', 'camera', 'ytPlayIn']);

  function loadState() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { saved = {}; }
    const old = OLD_KEYS.some(k => k in saved);
    const oldPlayer = PLAYER_KEYS.some(k => k in saved);
    OLD_KEYS.forEach(k => { delete saved[k]; });
    const st = Object.assign({}, JSON.parse(JSON.stringify(DEFAULTS)), saved);
    if (typeof st.ytKey !== 'string') st.ytKey = '';
    if (!Array.isArray(st.ytHistory)) st.ytHistory = [];
    if (oldPlayer) {
      // รายชื่อช่อง .m3u ของรุ่นเดิมเก็บใน IndexedDB: ลบฐานข้อมูลนั้นทิ้ง
      try { window.indexedDB && indexedDB.deleteDatabase('carscreen'); } catch (e) { /* ไม่เป็นไร */ }
    }
    if (old) setTimeout(() => writeNow(), 0);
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
  CS.resetAll = () => { try { localStorage.removeItem(KEY); localStorage.removeItem('carscreen.ytCache'); } catch (e) { /* ไม่เป็นไร */ } };

  /* ---------- ข้อมูลเครื่อง ---------- */
  const ua = navigator.userAgent || '';
  CS.isIOS = /iP(hone|od|ad)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  CS.isAndroid = /Android/i.test(ua);
  CS.isStandalone = () => matchMedia('(display-mode: fullscreen), (display-mode: standalone), (display-mode: minimal-ui)').matches || navigator.standalone === true;
  // iPhone: Safari จริง (ไม่ใช่ Chrome/Firefox/Edge บน iPhone หรือหน้าเว็บในแอป LINE/Facebook ที่ใช้คุกกี้คนละชุดกับ Safari)
  CS.isIOSSafari = () => CS.isIOS && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|YaBrowser|DuckDuckGo|Brave|FBAN|FBAV|Instagram|Line\/|MicroMessenger|KAKAOTALK|Twitter/i.test(ua);
})();
