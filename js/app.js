/*
 * CarScreen 2 — เริ่มแอป: ผูกปุ่มทั้งหมด, หน้าต่าง sheet, ใช้ใน Safari เท่านั้น, กันจอดับ, อัปเดตอัตโนมัติ, Service Worker
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const A = CS.app = {};
  const VERSION = '2.0.0';   // เปลี่ยนด้วย node tools/bump.js <รุ่น> (แก้ version.json + sw.js พร้อมกัน)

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

  /* ---------- ใช้ใน Safari เท่านั้น (ผู้ใช้ 10 ธ.ค. 2026: "ให้ใช้ได้แค่ Safari ได้แค่นั้นครับ") ----------
     iPhone เปิดจากไอคอนเว็บแอปบนหน้าจอโฮม หรือจาก Chrome/แอปอื่น: ตัวเล่น YouTube ใช้การล็อกอิน Premium ของ Safari ไม่ได้
     (เว็บแอปบนหน้าจอโฮมเก็บคุกกี้แยกจาก Safari และบล็อกคุกกี้ข้ามไซต์ในตัวเล่นที่ฝัง) จึงขึ้นหน้าให้ไปเปิดใน Safari
     ปุ่มเปิดใน Safari ใช้ลิงก์ x-safari-https:// (iOS 17 ขึ้นไป) ถ้าเปิดไม่ได้ หน้าเดิมยังบอกที่อยู่ให้พิมพ์เอง
     ข้อมูลในเว็บแอปไม่ตามไป Safari (เก็บแยกกัน) จึงมีปุ่มคัดลอกกุญแจ YouTube ให้ไปวางใน Safari
     คอม/แอนดรอยด์ ไม่บังคับ (ใช้ทดสอบ) */
  const APP_URL = location.origin + location.pathname;
  A.needSafari = () => CS.isIOS && (CS.isStandalone() || !CS.isIOSSafari());
  function showSafariGate() {
    const gate = CS.$('#safari-only');
    gate.hidden = false;
    CS.$('#gate-url').textContent = APP_URL.replace(/^https?:\/\//, '');
    const hasKey = !!st.ytKey;
    CS.$('#gate-copy').hidden = !hasKey;
    CS.$('#gate-paste').hidden = !hasKey;
    CS.$$('.gate-icon').forEach(li => { li.hidden = !CS.isStandalone(); });   // เปิดจาก Chrome/แอปอื่น ไม่มีไอคอนให้ลบ
    if (hasKey) CS.$('#gate-safari').querySelector('span').textContent = '2. เปิดใน Safari';
  }
  A.showSafariGate = showSafariGate;
  A.openInSafari = function () {
    const before = Date.now();
    location.href = 'x-safari-' + APP_URL;
    setTimeout(() => {
      // ยังอยู่หน้านี้ (iOS ไม่ได้ย้ายไป Safari): บอกให้เปิดเอง
      if (document.visibilityState === 'visible' && Date.now() - before < 4000) {
        CS.toast('เปิด Safari ให้ไม่ได้ ให้เปิดแอป Safari เอง แล้วพิมพ์ ' + APP_URL.replace(/^https?:\/\//, ''), 'warn', 10000);
      }
    }, 2500);
  };
  A.copyKey = async function () {
    if (!st.ytKey) return;
    try {
      await navigator.clipboard.writeText(st.ytKey);
      CS.toast('คัดลอกกุญแจ YouTube แล้ว ต่อไปแตะ เปิดใน Safari', 'ok', 5000);
    } catch (e) {
      CS.toast('คัดลอกไม่ได้ ไม่เป็นไร ใน Safari ใส่กุญแจใหม่ได้ที่ ตั้งค่า › กุญแจค้นหา YouTube', 'warn', 8000);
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
      ['เปิดใน', A.needSafari() ? 'ไม่ใช่ Safari — ให้เปิดใน Safari' : CS.isIOS ? 'Safari' : 'เบราว์เซอร์ (คอม/แอนดรอยด์)'],
      ['กันจอดับ', wake],
      ['YouTube', CS.yt.statusText()],
      ['อัปเดต', 'รุ่น ' + VERSION + (newVersion ? ' · มีรุ่นใหม่ ' + newVersion : '') + (lastCheckOk ? ' · ตรวจล่าสุด ' + new Date(lastCheckOk).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '')]
    ];
    box.innerHTML = rows.map(r => `<div><b>${CS.esc(r[0])}</b>${CS.esc(r[1])}</div>`).join('');
  }

  /* ---------- ปุ่มทั้งหมด (ผูกครั้งเดียวที่ document) ---------- */
  const actions = {
    'close-sheet': () => A.closeSheet(),
    'yt-open': () => CS.yt.open(),
    'yt-history': () => CS.yt.showHistory(),
    'yt-recent': () => CS.yt.openRecent(),
    'open-safari': () => A.openInSafari(),
    'copy-key': () => A.copyKey(),
    'yt-key-del': () => CS.yt.clearKey(),
    'open-yt-settings': () => {
      renderStatus(); CS.yt.refreshSettings(); A.openSheet(CS.$('#sheet-settings'));
      const h = CS.$('#yt-settings'); if (h) h.scrollIntoView({ block: 'start' });
      const d = CS.$('#sheet-settings .howto'); if (d) d.open = true;
    },
    'check-update': () => A.checkUpdate(true),
    'do-update': () => A.applyUpdate(),
    'open-settings': () => { renderStatus(); CS.yt.refreshSettings(); A.openSheet(CS.$('#sheet-settings')); },
    'close-banner': () => { CS.$('#banner').hidden = true; CS.$('#banner-act').hidden = true; CS.ui.fit(); },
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
    CS.ui.fit();                          // แถบแจ้งกินที่ด้านบน: ย้ายปุ่มและย่อวิดีโอลง ไม่ให้แถบทับตัวเล่น
  }

  /* ---------- อัปเดตอัตโนมัติ ----------
   * แก้โค้ดในคอมแล้ว push ขึ้น GitHub Pages (ใส่เลขรุ่นใหม่ใน version.json) มือถือจะรู้เองภายใน ~2 นาที
   * หรือทันทีที่กลับมาที่แท็บ ถ้าไม่ได้ดูคลิปอยู่จะโหลดรุ่นใหม่เองเลย ถ้ากำลังดูอยู่/เปิดหน้าตั้งค่า ให้แตะเมื่อพร้อม */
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
    // กำลังดูคลิป: ไม่โหลดใหม่เองเด็ดขาด (คลิปจะสะดุด) แม้กดตรวจเอง ให้แตะ "อัปเดตเลย" เมื่อพร้อม
    if (CS.yt.isPlaying() || (!manual && openSheetEl)) { ask(); return; }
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
      if (marked && (CS.yt.isPlaying() || openSheetEl)) {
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
    CS.ui.init();
    CS.yt.init();
    if (A.needSafari()) showSafariGate();

    if (location.protocol === 'file:') {
      showBanner('กำลังเปิดไฟล์ตรง ๆ (file://) — ตัวเล่น YouTube และการอัปเดตใช้ไม่ได้ ต้องเปิดผ่านเว็บ HTTPS');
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
