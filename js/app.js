/*
 * CarScreen — เริ่มแอป: ผูกปุ่มทั้งหมด, หน้าต่าง sheet/ป๊อปอัป, กันจอดับ, เต็มจอ, ธีม, อัปเดตอัตโนมัติ, Service Worker
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const A = CS.app = {};
  const VERSION = '1.2.2';   // เปลี่ยนด้วย node tools/bump.js <รุ่น> (แก้ version.json + sw.js พร้อมกัน)

  /* ---------- หน้าต่างเต็มจอ (sheet) — ปุ่มย้อนกลับของ Android ปิดได้ ---------- */
  let openSheetEl = null;
  A.openSheet = function (el) {
    if (openSheetEl && openSheetEl !== el) openSheetEl.hidden = true;
    const fresh = !openSheetEl;
    openSheetEl = el;
    el.hidden = false;
    CS.layout.closePops();
    CS.layout.hold('sheet', true);
    CS.emit('sheet', true);
    if (fresh) { try { history.pushState({ carscreenSheet: 1 }, ''); } catch (e) { /* ไม่เป็นไร */ } }
  };
  A.closeSheet = function (fromPop) {
    if (!openSheetEl) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    openSheetEl.hidden = true;
    openSheetEl = null;
    CS.layout.hold('sheet', false);
    CS.emit('sheet', false);
    if (!fromPop && history.state && history.state.carscreenSheet) { try { history.back(); } catch (e) { /* ไม่เป็นไร */ } }
  };
  window.addEventListener('popstate', () => { if (openSheetEl) A.closeSheet(true); });

  /* ---------- ป๊อปอัปชั้นแผนที่ ---------- */
  function openPop(pop, anchor) {
    const wasOpen = !pop.hidden;
    CS.layout.closePops();
    if (wasOpen) return;
    pop.hidden = false;
    CS.layout.hold('pop', true);
    const r = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let left = Math.min(window.innerWidth - pw - 12, Math.max(12, r.left + r.width / 2 - pw / 2));
    let top = r.top - ph - 12;
    if (top < 12) top = Math.min(window.innerHeight - ph - 12, r.bottom + 12);
    if (anchor.closest('.map-tools')) { left = Math.max(12, r.left - pw - 12); top = Math.max(12, Math.min(window.innerHeight - ph - 12, r.top + r.height / 2 - ph / 2)); }
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('.pop') && !e.target.closest('[data-act="open-layers"]')) CS.layout.closePops();
  }, true);

  /* ---------- เต็มจอ + ล็อกแนวนอน ---------- */
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const fsOK = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  A.toggleFullscreen = async function () {
    try {
      if (fsEl()) {
        try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (e) { /* ไม่เป็นไร */ }
        await (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen());
        return;
      }
      if (fsOK()) {
        const el = document.documentElement;
        await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen());
        try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) { /* เบราว์เซอร์ไม่รองรับการล็อก */ }
        return;
      }
      CS.toast('เบราว์เซอร์นี้เต็มจอทั้งหน้าไม่ได้ ให้กดปุ่มแชร์ แล้วเลือก "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดแอปจากไอคอน จะเต็มจอเอง', 'warn', 8000);
    } catch (e) {
      CS.toast('เปิดเต็มจอไม่ได้: ' + (e.message || e), 'warn');
    }
  };
  function updateFsBtn() {
    const on = !!fsEl();
    const b = CS.$('#btn-fs');
    b.querySelector('use').setAttribute('href', on ? '#i-unfull' : '#i-full');
    b.querySelector('.lbl').textContent = on ? 'ออกเต็มจอ' : 'เต็มจอ';
    b.classList.toggle('on', on);
    CS.layout.fitTopbar();
  }
  document.addEventListener('fullscreenchange', updateFsBtn);
  document.addEventListener('webkitfullscreenchange', updateFsBtn);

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

  /* ---------- ธีมแอป ---------- */
  function applyTheme() {
    document.documentElement.dataset.theme = st.theme === 'light' ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = st.theme === 'light' ? '#eef2f6' : '#0b0f14';
    CS.$$('#seg-theme [data-theme-set]').forEach(b => b.classList.toggle('on', b.dataset.themeSet === st.theme));
  }

  /* ---------- หน้าตั้งค่า: สถานะ ---------- */
  function renderStatus() {
    const box = CS.$('#status-list');
    if (!box) return;
    const ms = CS.map ? CS.map.status() : {};
    const wake = { on: 'เปิดอยู่ (จอไม่ดับเอง)', unsupported: 'เบราว์เซอร์นี้ไม่รองรับ', pending: 'รอแตะจอครั้งแรก', released: 'ถูกปล่อย จะขอใหม่เมื่อกลับมาที่แอป' }[wakeState] ||
      'ขอไม่สำเร็จ (' + wakeState.replace('error:', '') + ')';
    const rows = [
      ['การเชื่อมต่อ', window.CS_INSECURE ? 'ไม่ใช่ HTTPS — GPS/ติดตั้งแอป/กันจอดับ ใช้ไม่ได้' : 'HTTPS ปลอดภัย'],
      ['กันจอดับ', wake],
      ['GPS', ms.gpsError ? ms.gpsError : (ms.pos ? 'ได้ตำแหน่งแล้ว' : 'กำลังหาตำแหน่ง')],
      ['แผนที่', !ms.hasKey ? 'ยังไม่ได้ใส่ API key ใน config.js' : ms.failed ? 'API key ใช้ไม่ได้' : ms.ready ? 'พร้อม' : 'กำลังโหลด'],
      ['YouTube', CS.yt.statusText()],
      ['ติดตั้งเป็นแอป', CS.isStandalone() ? 'เปิดจากหน้าจอหลักอยู่' : 'เปิดในเบราว์เซอร์'],
      ['อัปเดต', 'รุ่น ' + VERSION + (newVersion ? ' · มีรุ่นใหม่ ' + newVersion : '') + (lastCheckOk ? ' · ตรวจล่าสุด ' + new Date(lastCheckOk).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '')]
    ];
    box.innerHTML = rows.map(r => `<div><b>${CS.esc(r[0])}</b>${CS.esc(r[1])}</div>`).join('');
  }

  /* ---------- ปุ่มทั้งหมด (ผูกครั้งเดียวที่ document) ---------- */
  const actions = {
    'close-sheet': () => A.closeSheet(),
    'yt-open': () => CS.yt.open(),
    'yt-history': () => CS.yt.showHistory(),
    'yt-key-del': () => CS.yt.clearKey(),
    'yt-app': () => CS.yt.openInApp(),
    'open-yt-settings': () => {
      renderStatus(); CS.yt.refreshSettings(); A.openSheet(CS.$('#sheet-settings'));
      const h = CS.$('#yt-settings'); if (h) h.scrollIntoView({ block: 'start' });
      const d = CS.$('#sheet-settings .howto'); if (d) d.open = true;
    },
    'check-update': () => A.checkUpdate(true),
    'do-update': () => A.applyUpdate(),
    'open-layers': el => openPop(CS.$('#pop-layers'), el),
    'traffic': () => CS.map.toggleTraffic(),
    'fullscreen': () => A.toggleFullscreen(),
    'swap': () => CS.layout.swap(),
    'small-size': () => CS.layout.smallSize(),
    'small-hide': () => CS.layout.smallHide(),
    'small-show': () => CS.layout.smallShow(),
    'follow': () => CS.map.toggleFollow(),
    'open-search': () => CS.map.openSearch(),
    'night': () => CS.map.cycleNight(),
    'nav-app': () => CS.map.openNavApp(),
    'clear-route': () => CS.map.clearRoute(),
    'open-settings': () => { renderStatus(); CS.yt.refreshSettings(); A.openSheet(CS.$('#sheet-settings')); },
    'close-banner': () => { CS.$('#banner').hidden = true; CS.$('#banner-act').hidden = true; },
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
    const el = e.target.closest('[data-act],[data-mode],[data-maptype],[data-theme-set],[data-night-set]');
    if (!el) return;
    if (el.dataset.mode) { CS.layout.setMode(el.dataset.mode); CS.layout.showBars(); return; }
    if (el.dataset.maptype) { CS.map.setMapType(el.dataset.maptype); return; }
    if (el.dataset.themeSet) { st.theme = el.dataset.themeSet; CS.save(); applyTheme(); return; }
    if (el.dataset.nightSet) { CS.map.setNight(el.dataset.nightSet); return; }
    const fn = actions[el.dataset.act];
    if (fn) { fn(el, e); if (el.closest('.bar') || el.closest('.small-ctl') || el.closest('.map-tools')) CS.layout.showBars(); }
  });
  /* ---------- แถบแจ้งด้านบน (คำเตือน HTTPS / มีรุ่นใหม่) ---------- */
  function showBanner(text, withUpdate) {
    CS.$('#banner-text').textContent = text;
    CS.$('#banner-act').hidden = !withUpdate;
    CS.$('#banner').hidden = false;
  }

  /* ---------- อัปเดตอัตโนมัติ ----------
   * แก้โค้ดในคอมแล้ว push ขึ้น GitHub Pages (ใส่เลขรุ่นใหม่ใน version.json) มือถือจะรู้เองภายใน ~2 นาที
   * หรือทันทีที่กลับมาที่แอป ถ้าไม่ได้ใช้เส้นทาง/ดูคลิปอยู่จะโหลดรุ่นใหม่เองเลย ถ้ากำลังใช้อยู่/เปิดหน้าตั้งค่า ให้แตะเมื่อพร้อม */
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
  const routeActive = () => !CS.$('#route-card').hidden;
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
    // กำลังใช้เส้นทางหรือดูคลิป: ไม่โหลดใหม่เองเด็ดขาด (เส้นทาง/คลิปจะหาย) แม้กดตรวจเอง ให้แตะ "อัปเดตเลย" เมื่อพร้อม
    if (routeActive() || CS.yt.isPlaying() || (!manual && openSheetEl)) { ask(); return; }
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
      if (marked && (routeActive() || CS.yt.isPlaying() || openSheetEl)) {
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
    applyTheme();
    CS.yt.init();
    CS.layout.init();
    CS.map.init();
    updateFsBtn();

    if (location.protocol === 'file:') {
      showBanner('กำลังเปิดไฟล์ตรง ๆ (file://) — GPS, แผนที่ และการติดตั้งแอปจะใช้ไม่ได้ ต้องเปิดผ่านเว็บ HTTPS (ดู README ข้อ 2)');
    } else if (window.CS_INSECURE) {
      showBanner('กำลังเปิดผ่าน http:// — GPS, การติดตั้งแอป และกันจอดับใช้ได้เฉพาะ HTTPS (ดู README ข้อ 2)');
    }

    A.requestWake();
    CS.layout.showBars();

    if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(err => console.warn('[CarScreen] service worker', err));
    }
    // ได้รุ่นที่ต้องการแล้ว ล้างเครื่องหมายกันโหลดซ้ำ แล้วตรวจรุ่นใหม่ครั้งแรกหลังเปิดแอป 3 วินาที
    try { const t = JSON.parse(sessionStorage.getItem(TRIED) || 'null'); if (t && t.v === VERSION) sessionStorage.removeItem(TRIED); } catch (e) { /* ไม่เป็นไร */ }
    setTimeout(() => A.checkUpdate(false), 3000);
  }

  init();
})();
