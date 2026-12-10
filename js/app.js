/*
 * CarScreen — เริ่มแอป: ผูกปุ่มทั้งหมด, หน้าต่าง sheet/ป๊อปอัป, กันจอดับ, เต็มจอ, ธีม, Service Worker
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const A = CS.app = {};
  const VERSION = '1.0.2';

  /* ---------- หน้าต่างเต็มจอ (sheet) — ปุ่มย้อนกลับของ Android ปิดได้ ---------- */
  let openSheetEl = null;
  A.openSheet = function (el) {
    if (openSheetEl && openSheetEl !== el) openSheetEl.hidden = true;
    const fresh = !openSheetEl;
    openSheetEl = el;
    el.hidden = false;
    CS.layout.closePops();
    CS.layout.hold('sheet', true);
    if (fresh) { try { history.pushState({ carscreenSheet: 1 }, ''); } catch (e) { /* ไม่เป็นไร */ } }
  };
  A.closeSheet = function (fromPop) {
    if (!openSheetEl) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    openSheetEl.hidden = true;
    openSheetEl = null;
    CS.layout.hold('sheet', false);
    if (!fromPop && history.state && history.state.carscreenSheet) { try { history.back(); } catch (e) { /* ไม่เป็นไร */ } }
  };
  window.addEventListener('popstate', () => { if (openSheetEl) A.closeSheet(true); });

  /* ---------- ป๊อปอัปเสียง / ชั้นแผนที่ ---------- */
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
    if (!e.target.closest('.pop') && !e.target.closest('[data-act="open-volume"],[data-act="open-layers"]')) CS.layout.closePops();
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
      // iPhone: เต็มจอได้เฉพาะตัววิดีโอ (แผนที่จะถูกซ่อนระหว่างนั้น)
      const v = CS.$('#video');
      if (CS.player.engine() === 'video' && v.webkitEnterFullscreen && v.currentSrc) { v.webkitEnterFullscreen(); return; }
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
      ['ลอยนอกแอป', CS.player.pipSupported() ? 'รองรับ (ไฟล์และลิงก์สตรีม)' : 'เบราว์เซอร์นี้ไม่รองรับ'],
      ['ติดตั้งเป็นแอป', matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone ? 'เปิดจากหน้าจอหลักอยู่' : 'เปิดในเบราว์เซอร์']
    ];
    box.innerHTML = rows.map(r => `<div><b>${CS.esc(r[0])}</b>${CS.esc(r[1])}</div>`).join('');
  }

  /* ---------- ปุ่มทั้งหมด (ผูกครั้งเดียวที่ document) ---------- */
  const actions = {
    'open-add': () => CS.library.open(),
    'close-sheet': () => A.closeSheet(),
    'toggle': () => CS.player.toggle(),
    'prev': () => CS.player.prev(),
    'next': () => CS.player.next(false),
    'back10': () => CS.player.seekBy(-10),
    'fwd10': () => CS.player.seekBy(10),
    'loop': () => CS.player.cycleLoop(),
    'pip': () => CS.player.togglePip(),
    'mute': () => CS.player.toggleMute(),
    'open-volume': el => openPop(CS.$('#pop-volume'), el),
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
    'open-settings': () => { renderStatus(); A.openSheet(CS.$('#sheet-settings')); },
    'close-banner': () => { CS.$('#banner').hidden = true; },
    'reset': el => {
      if (!el.classList.contains('armed')) {
        el.classList.add('armed');
        el.querySelector('.lbl').textContent = 'แตะอีกครั้งเพื่อยืนยันการล้างข้อมูล';
        setTimeout(() => { el.classList.remove('armed'); el.querySelector('.lbl').textContent = 'ล้างข้อมูลทั้งหมดของแอป'; }, 4000);
        return;
      }
      CS.resetAll();
      CS.idb.clear().catch(() => {}).finally(() => location.reload());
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
  // ข้อความ "ยังไม่มีวิดีโอ": แตะพื้นที่ว่าง = เรียกแถบควบคุม
  CS.$('#video-empty').addEventListener('click', e => { if (!e.target.closest('.btn')) CS.layout.showBars(); });

  const vr = CS.$('#vol-range');
  vr.addEventListener('input', () => CS.player.setVolume(vr.value / 100));

  /* ---------- คำเตือน HTTPS ---------- */
  function showBanner(text) {
    CS.$('#banner-text').textContent = text;
    CS.$('#banner').hidden = false;
  }

  /* ---------- เริ่ม ---------- */
  function init() {
    CS.$('#app-version').textContent = 'CarScreen ' + VERSION;
    applyTheme();
    CS.layout.init();
    CS.player.init();
    CS.library.init();
    CS.map.init();
    updateFsBtn();

    if (location.protocol === 'file:') {
      showBanner('กำลังเปิดไฟล์ตรง ๆ (file://) — GPS, YouTube, แผนที่ และการติดตั้งแอปจะใช้ไม่ได้ ต้องเปิดผ่านเว็บ HTTPS (ดู README ข้อ 2)');
    } else if (window.CS_INSECURE) {
      showBanner('กำลังเปิดผ่าน http:// — GPS, การติดตั้งแอป และกันจอดับใช้ได้เฉพาะ HTTPS (ดู README ข้อ 2)');
    }

    const shared = CS.library.handleShare();
    if (!shared) CS.library.restore();
    else CS.layout.showBars();

    A.requestWake();
    CS.layout.showBars();

    if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(err => console.warn('[CarScreen] service worker', err));
    }
  }

  init();
})();
