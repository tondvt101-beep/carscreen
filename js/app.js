/*
 * CarScreen 3 — เริ่มแอป: หน้าปุ่มแอป, หน้าต่าง sheet, กั้นเบราว์เซอร์อื่น, กันจอดับ, อัปเดตอัตโนมัติ, Service Worker
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const A = CS.app = {};
  const VERSION = '3.1.1';   // เปลี่ยนด้วย node tools/bump.js <รุ่น> (แก้ version.json + sw.js พร้อมกัน)

  /* ---------- หน้าต่างเต็มจอ (sheet) — ปุ่มย้อนกลับของ Android ปิดได้ ---------- */
  let openSheetEl = null;
  A.openSheet = function (el) {
    if (openSheetEl && openSheetEl !== el) openSheetEl.hidden = true;
    const fresh = !openSheetEl;
    openSheetEl = el;
    el.hidden = false;
    CS.emit('sheet', true);
    if (fresh) { try { history.pushState({ carscreenSheet: 1 }, ''); } catch (e) { /* ไม่เป็นไร */ } }
  };
  A.closeSheet = function (fromPop) {
    if (!openSheetEl) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    openSheetEl.hidden = true;
    openSheetEl = null;
    CS.emit('sheet', false);
    if (!fromPop && history.state && history.state.carscreenSheet) { try { history.back(); } catch (e) { /* ไม่เป็นไร */ } }
  };
  window.addEventListener('popstate', () => { if (openSheetEl) A.closeSheet(true); });

  /* ---------- ไอคอนบนหน้าจอโฮม (แอปเต็มจอ) หรือ Safari: ใช้ได้ทั้งคู่ ----------
     ผู้ใช้ 10 ธ.ค. 2026 (3.1.0): "การใช้งานไม่ใช่แบบนี้ ให้ใช้ Safari ในแอปเราไง" แทนคำสั่งเดิม "ให้ใช้ได้แค่ Safari"
     ไอคอน CarScreen เปิดเป็นแอปเต็มจอ แตะ YouTube แล้ว iOS เปิด youtube.com ในหน้าต่าง Safari ภายในแอป
     (หน้าต่าง Safari ภายในแอปอาจเก็บการล็อกอินแยกจากแอป Safari: ถ้ายังไม่ล็อกอิน ผู้ใช้ล็อกอิน Premium ในหน้านั้น)
     กั้นเฉพาะเบราว์เซอร์อื่นบน iPhone (Chrome, หน้าเว็บในแอป LINE/Facebook) ให้ไปเปิดใน Safari
     ปุ่มเปิดใน Safari ใช้ลิงก์ x-safari-https:// (iOS 17 ขึ้นไป) ถ้าเปิดไม่ได้ มีปุ่มคัดลอกลิงก์
     คอม/แอนดรอยด์ ไม่บังคับ (ใช้ทดสอบ) */
  const APP_URL = location.origin + location.pathname.replace(/index\.html$/, '');
  A.needSafari = () => CS.isIOS && !CS.isStandalone() && !CS.isIOSSafari();
  function showSafariGate() {
    const gate = CS.$('#safari-only');
    gate.hidden = false;
    CS.$('#gate-url').textContent = APP_URL.replace(/^https?:\/\//, '');
    CS.$('#gate-safari').href = 'x-safari-' + APP_URL;                       // ลิงก์ให้แตะเอง (ไม่ใช้ location.href จากสคริปต์)
  }
  A.showSafariGate = showSafariGate;
  /* แตะปุ่มเปิดใน Safari: ลิงก์พาไปเอง ตรงนี้แค่เฝ้าดูว่าออกจากหน้านี้ไหม ถ้าไม่ไป บอกให้ใช้ปุ่มคัดลอกลิงก์ */
  A.openInSafari = function () {
    let left = false;
    const mark = () => { left = true; };
    document.addEventListener('visibilitychange', mark, { once: true });
    window.addEventListener('pagehide', mark, { once: true });
    setTimeout(() => {
      document.removeEventListener('visibilitychange', mark);
      window.removeEventListener('pagehide', mark);
      if (!left && document.visibilityState === 'visible') {
        CS.toast('iPhone ไม่ยอมเปิด Safari จากตรงนี้ ให้แตะ คัดลอกลิงก์ แล้วเปิดแอป Safari เอง วางในแถบที่อยู่', 'warn', 12000);
        const c = CS.$('[data-act="copy-url"]');
        if (c) { c.classList.remove('pulse'); void c.offsetWidth; c.classList.add('pulse'); }
      }
    }, 2500);
  };
  /* คัดลอกที่อยู่ CarScreen ไปวางใน Safari เอง */
  A.copyUrl = async function () {
    try {
      await navigator.clipboard.writeText(APP_URL);
      CS.toast('คัดลอกลิงก์แล้ว: ปัดขึ้นกลับหน้าโฮม › เปิดแอป Safari › แตะแถบที่อยู่ › วาง › ไป', 'ok', 12000);
    } catch (e) {
      // คัดลอกเองไม่ได้: เลือกข้อความที่อยู่ไว้ให้ กดค้าง › คัดลอก
      const b = CS.$('#gate-url');
      try { const r = document.createRange(); r.selectNodeContents(b); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); } catch (e2) { /* ไม่เป็นไร */ }
      CS.toast('คัดลอกให้ไม่ได้ ให้กดค้างที่ที่อยู่ด้านล่าง › คัดลอก แล้วไปวางใน Safari', 'warn', 12000);
    }
  };
  /* ---------- กันจอดับ (Screen Wake Lock) ---------- */
  let wakeLock = null, wakeState = 'wakeLock' in navigator ? 'pending' : 'unsupported';
  A.requestWake = async function () {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (wakeLock && !wakeLock.released) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeState = 'on';
      wakeLock.addEventListener('release', () => { wakeState = 'released'; renderStatus(); });
    } catch (e) {
      wakeState = 'error:' + (e.name || 'Error');
    }
    renderStatus();
  };
  A.wakeState = () => wakeState;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') A.requestWake(); });
  document.addEventListener('pointerdown', () => { if (wakeState !== 'on' && wakeState !== 'unsupported') A.requestWake(); }, true);

  /* ---------- หน้าตั้งค่า: สถานะ ---------- */
  function renderStatus() {
    const box = CS.$('#status-list');
    if (!box) return;
    const wake = { on: 'เปิดอยู่ (จอไม่ดับเอง)', unsupported: 'เบราว์เซอร์นี้ไม่รองรับ', pending: 'รอแตะจอครั้งแรก', released: 'ถูกปล่อย จะขอใหม่เมื่อกลับมาที่แอป' }[wakeState] ||
      'ขอไม่สำเร็จ (' + wakeState.replace('error:', '') + ')';
    const rows = [
      ['การเชื่อมต่อ', window.CS_INSECURE ? 'ไม่ใช่ HTTPS — กันจอดับและการอัปเดตใช้ไม่ได้' : 'HTTPS ปลอดภัย'],
      ['เปิดใน', A.needSafari() ? 'เบราว์เซอร์อื่น — ให้เปิดจากไอคอนหรือ Safari' : CS.isStandalone() ? 'แอป CarScreen (ไอคอนบนหน้าจอโฮม)' : CS.isIOS ? 'Safari' : 'เบราว์เซอร์ (คอม/แอนดรอยด์)'],
      ['กันจอดับ', wake],
      ['ปุ่มแอป', CS.apps.list().length + ' ปุ่ม · YouTube เปิดในหน้าต่าง Safari ภายในแอป'],
      ['อัปเดต', 'รุ่น ' + VERSION + (newVersion ? ' · มีรุ่นใหม่ ' + newVersion : '') + (lastCheckOk ? ' · ตรวจล่าสุด ' + new Date(lastCheckOk).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '')]
    ];
    box.innerHTML = rows.map(r => `<div><b>${CS.esc(r[0])}</b>${CS.esc(r[1])}</div>`).join('');
  }

  /* ---------- ปุ่มทั้งหมด (ผูกครั้งเดียวที่ document) ---------- */
  const actions = {
    'close-sheet': () => A.closeSheet(),
    'open-safari': () => A.openInSafari(),
    'copy-url': () => A.copyUrl(),
    'open-apps-edit': () => CS.apps.openEditor(),
    'apps-default': () => CS.apps.resetDefault(),
    'check-update': () => A.checkUpdate(true),
    'do-update': () => A.applyUpdate(),
    'open-settings': () => { renderStatus(); A.openSheet(CS.$('#sheet-settings')); },
    'close-banner': () => { CS.$('#banner').hidden = true; CS.$('#banner-act').hidden = true; CS.apps.fit(); },
    'reset': el => {
      if (!el.classList.contains('armed')) {
        el.classList.add('armed');
        el.querySelector('.lbl').textContent = 'แตะอีกครั้งเพื่อยืนยันการล้างข้อมูล';
        setTimeout(() => { el.classList.remove('armed'); el.querySelector('.lbl').textContent = 'ล้างข้อมูลทั้งหมดของแอป'; }, 4000);
        return;
      }
      CS.resetAll();
      location.reload();
    }
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = actions[el.dataset.act];
    if (fn) fn(el, e);
  });
  /* ---------- แถบแจ้งด้านบน (คำเตือน HTTPS / มีรุ่นใหม่) ---------- */
  function showBanner(text, withUpdate) {
    CS.$('#banner-text').textContent = text;
    CS.$('#banner-act').hidden = !withUpdate;
    CS.$('#banner').hidden = false;
    CS.apps.fit();                        // แถบแจ้งกินที่ด้านบน: เลื่อนหน้าปุ่มลง ไม่ให้แถบทับปุ่ม
  }

  /* ---------- อัปเดตอัตโนมัติ ----------
   * แก้โค้ดในคอมแล้ว push ขึ้น GitHub Pages (ใส่เลขรุ่นใหม่ใน version.json) มือถือจะรู้เองภายใน ~2 นาที
   * หรือทันทีที่กลับมาที่หน้านี้ ถ้าอยู่หน้าปุ่มจะโหลดรุ่นใหม่เองเลย ถ้าเปิดหน้าตั้งค่า/แก้ปุ่มอยู่ ให้แตะเมื่อพร้อม */
  const CHECK_EVERY = 2 * 60 * 1000;
  let newVersion = null, lastCheck = 0, lastCheckOk = 0;
  const TRIED = 'carscreen.updateTried';
  A.checkUpdate = async function (manual) {
    if (location.protocol === 'file:') return;
    lastCheck = Date.now();
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const v = String((await r.json()).version || '').trim();
      lastCheckOk = Date.now();
      if (v && v !== VERSION) {
        newVersion = v;
        updateFound(manual);
      } else if (manual) {
        CS.toast('เป็นรุ่นล่าสุดแล้ว (' + VERSION + ')', 'ok', 3000);
      }
    } catch (e) {
      if (manual) CS.toast('ตรวจอัปเดตไม่ได้ (อินเทอร์เน็ตอาจหลุด) ลองใหม่อีกครั้ง', 'warn');
    }
    renderStatus();
  };
  const MAX_TRIES = 3, RETRY_GAP = 60 * 1000;
  /* บันทึกการลองโหลดรุ่นนี้ (กันโหลดวนไม่จบ ถ้าโหลดแล้วยังได้ไฟล์เก่าเพราะเว็บยังเผยแพร่ไม่เสร็จ) */
  function readTries() {
    try { const t = JSON.parse(sessionStorage.getItem(TRIED) || 'null'); return t && t.v === newVersion ? t : { v: newVersion, n: 0, at: 0 }; }
    catch (e) { return null; }      // เขียน/อ่าน sessionStorage ไม่ได้ = กันวนไม่ได้ → ให้แตะอัปเดตเอง
  }
  function markTry() {
    const t = readTries();
    if (!t) return false;
    try { sessionStorage.setItem(TRIED, JSON.stringify({ v: newVersion, n: t.n + 1, at: Date.now() })); return true; }
    catch (e) { return false; }
  }
  function updateFound(manual) {
    const ask = () => showBanner('มี CarScreen รุ่นใหม่ ' + newVersion + ' แตะ "อัปเดตเลย" เมื่อพร้อม', true);
    // เปิดหน้าตั้งค่า/แก้ปุ่มอยู่: ไม่โหลดใหม่เอง ให้แตะ "อัปเดตเลย" เมื่อพร้อม
    if (!manual && openSheetEl) { ask(); return; }
    if (manual) { A.applyUpdate(); return; }
    const t = readTries();
    if (!t || t.n >= MAX_TRIES) { ask(); return; }                 // ลองครบแล้ว หรือกันวนไม่ได้
    if (t.n > 0 && Date.now() - t.at < RETRY_GAP) return;           // เพิ่งลองไป รอรอบตรวจถัดไป
    if (!markTry()) { ask(); return; }
    A.applyUpdate(true);
  }
  A.applyUpdate = async function (marked) {
    if (!newVersion) { A.checkUpdate(true); return; }
    if (!marked) markTry();
    CS.toast('กำลังอัปเดต CarScreen เป็นรุ่น ' + newVersion + ' …', 'info', 4000);
    try {
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
    } catch (e) { /* ไม่เป็นไร โหลดใหม่ได้อยู่ดี */ }
    setTimeout(() => {
      if (marked && openSheetEl) {
        showBanner('มี CarScreen รุ่นใหม่ ' + newVersion + ' แตะ "อัปเดตเลย" เมื่อพร้อม', true);
        return;
      }
      location.reload();
    }, 1200);
  };
  setInterval(() => { if (document.visibilityState === 'visible') A.checkUpdate(false); }, CHECK_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > 20000) A.checkUpdate(false);
  });

  /* ---------- เริ่ม ---------- */
  function init() {
    CS.$('#app-version').textContent = 'CarScreen ' + VERSION;
    CS.apps.init();
    if (A.needSafari()) showSafariGate();

    if (location.protocol === 'file:') {
      showBanner('กำลังเปิดไฟล์ตรง ๆ (file://) — ปุ่ม YouTube และการอัปเดตใช้ไม่ได้ ต้องเปิดผ่านเว็บ HTTPS');
    } else if (window.CS_INSECURE) {
      showBanner('กำลังเปิดผ่าน http:// — กันจอดับและการอัปเดตใช้ได้เฉพาะ HTTPS');
    }

    A.requestWake();

    if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(err => console.warn('[CarScreen] service worker', err));
    }
    // ได้รุ่นที่ต้องการแล้ว ล้างเครื่องหมายกันโหลดซ้ำ แล้วตรวจรุ่นใหม่ครั้งแรกหลังเปิดแอป 3 วินาที
    try { const t = JSON.parse(sessionStorage.getItem(TRIED) || 'null'); if (t && t.v === VERSION) sessionStorage.removeItem(TRIED); } catch (e) { /* ไม่เป็นไร */ }
    setTimeout(() => A.checkUpdate(false), 3000);
  }

  init();
})();
