/*
 * CarScreen — โหมดหน้าจอ, หน้าต่างเล็ก, เส้นแบ่งจอ, แถบควบคุมซ่อนเอง
 * กฎสำคัญ: จอวิดีโอและจอแผนที่ไม่ถูกย้าย parent เลย เปลี่ยนแค่ตำแหน่ง/ขนาดด้วย CSS
 * (ถ้าย้าย iframe ของ YouTube หรือแผนที่ไปอยู่ใต้ parent ใหม่ มันจะโหลดใหม่)
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const stage = CS.$('#stage');
  const panes = { video: CS.$('#video-pane'), map: CS.$('#map-pane') };
  const divider = CS.$('#divider');
  const SIZES = [0.25, 0.35, 0.45];   // เล็ก / กลาง / ใหญ่ (สัดส่วนของด้านยาวของจอ = ความกว้างเมื่อแนวนอน)
  const MIN = 200;                    // ขนาดขั้นต่ำของ YouTube player
  const MARGIN = 12;

  const L = CS.layout = {};
  let roles = { video: 'main', map: 'small' };
  let insets = { t: 0, r: 0, b: 0, l: 0 };
  let dragging = false;

  function readInsets() {
    const cs = getComputedStyle(CS.$('#inset-probe'));
    insets = {
      t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0,
      b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0
    };
  }

  /* กรอบของหน้าต่างเล็ก: 16:9 แต่ไม่ต่ำกว่า 200×200 */
  function smallRect(w, h) {
    const long = Math.max(w, h);
    const maxW = w - 2 * MARGIN - insets.l - insets.r;
    const maxH = h - 2 * MARGIN - insets.t - insets.b;
    let bw = Math.max(MIN, Math.round(long * (SIZES[st.small.size] || 0.35)));
    bw = Math.min(bw, Math.max(MIN, maxW));
    let bh = Math.max(MIN, Math.round(bw * 9 / 16));
    bh = Math.min(bh, Math.max(MIN, maxH));
    const c = st.small.corner || 'br';
    const x = c[1] === 'l' ? MARGIN + insets.l : w - bw - MARGIN - insets.r;
    const y = c[0] === 't' ? MARGIN + insets.t : h - bh - MARGIN - insets.b;
    return { x, y, w: bw, h: bh };
  }

  function minRatio(total) { return Math.min(0.45, Math.max(0.2, MIN / Math.max(total, 1))); }

  function place(el, r) {
    el.style.left = r.x + 'px'; el.style.top = r.y + 'px';
    el.style.width = r.w + 'px'; el.style.height = r.h + 'px';
  }

  function setRole(name, role) {
    const el = panes[name];
    el.classList.toggle('is-main', role === 'main');
    el.classList.toggle('is-small', role === 'small');
    el.classList.toggle('is-split', role === 'split');
    el.classList.toggle('is-hidden', role === 'hidden');
    roles[name] = role;
  }

  /* จัดตำแหน่งทั้งหมดตามโหมดปัจจุบัน */
  L.apply = function () {
    readInsets();
    const w = stage.clientWidth, h = stage.clientHeight;
    const portrait = h > w;
    const full = { x: 0, y: 0, w, h };
    const main = st.main, other = main === 'video' ? 'map' : 'video';
    let rects = {}, r = {};
    divider.hidden = true;

    if (st.mode === 'split') {
      const total = portrait ? h : w;
      const lo = minRatio(total);
      st.splitRatio = Math.min(1 - lo, Math.max(lo, st.splitRatio || 0.5));
      const cut = Math.round(total * st.splitRatio);
      const first = portrait ? { x: 0, y: 0, w, h: cut } : { x: 0, y: 0, w: cut, h };
      const second = portrait ? { x: 0, y: cut, w, h: h - cut } : { x: cut, y: 0, w: w - cut, h };
      rects.video = st.splitSwap ? second : first;
      rects.map = st.splitSwap ? first : second;
      r = { video: 'split', map: 'split' };
      divider.hidden = false;
      divider.className = portrait ? 'h' : 'v';
      if (portrait) { divider.style.left = '0px'; divider.style.width = w + 'px'; divider.style.top = (cut - 18) + 'px'; divider.style.height = ''; }
      else { divider.style.top = '0px'; divider.style.height = h + 'px'; divider.style.left = (cut - 18) + 'px'; divider.style.width = ''; }
    } else if (st.mode === 'single') {
      rects[main] = full; rects[other] = full;
      r[main] = 'main'; r[other] = 'hidden';
    } else {
      rects[main] = full;
      r[main] = 'main';
      if (st.small.hidden) { rects[other] = full; r[other] = 'hidden'; }
      else { rects[other] = smallRect(w, h); r[other] = 'small'; }
    }

    ['video', 'map'].forEach(n => {
      setRole(n, r[n]);
      place(panes[n], rects[n]);
      // ปุ่มของหน้าต่างเล็กอยู่ฝั่งที่ห่างจากขอบจอ
      const ctl = panes[n].querySelector('.small-ctl');
      const top = (st.small.corner || 'br')[0] === 'b';
      ctl.classList.toggle('at-top', top);
      ctl.classList.toggle('at-bottom', !top);
    });

    // ความเร็วอยู่มุมซ้ายบน ถ้าหน้าต่างเล็กไปอยู่มุมนั้นให้ย้ายไปขวา
    const smallAtTL = st.mode === 'pip' && !st.small.hidden && st.small.corner === 'tl';
    CS.$('#speed').classList.toggle('right', smallAtTL);

    updateButtons();
    updateTapLayers();
    CS.emit('layout', { video: roles.video, map: roles.map, rects });
  };

  L.roles = () => Object.assign({}, roles);
  L.isVisible = name => roles[name] !== 'hidden';

  /* ---------- เปลี่ยนโหมด ---------- */
  L.setMode = function (m) {
    if (m === 'pip-video') { st.mode = 'pip'; st.main = 'video'; st.small.hidden = false; }
    else if (m === 'pip-map') { st.mode = 'pip'; st.main = 'map'; st.small.hidden = false; }
    else if (m === 'split') { st.mode = 'split'; }
    else if (m === 'single') { st.mode = 'single'; }
    CS.save(); L.apply();
  };
  L.swap = function () {
    if (st.mode === 'split') st.splitSwap = !st.splitSwap;
    else st.main = st.main === 'video' ? 'map' : 'video';
    CS.save(); L.apply();
  };
  L.smallSize = function () { st.small.size = (st.small.size + 1) % 3; CS.save(); L.apply(); };
  L.smallHide = function () { st.small.hidden = true; CS.save(); L.apply(); };
  L.smallShow = function () { st.mode = 'pip'; st.small.hidden = false; CS.save(); L.apply(); };

  function updateButtons() {
    const active = st.mode === 'pip' ? (st.main === 'video' ? 'pip-video' : 'pip-map') : st.mode;
    CS.$$('#topbar .btn.mode').forEach(b => b.classList.toggle('on', b.dataset.mode === active));
    CS.$('#btn-restore').hidden = !(st.mode === 'pip' && st.small.hidden);
  }

  /* ---------- แถบควบคุม: ซ่อนเองหลัง 5 วินาที แตะจอเพื่อเรียกกลับ ---------- */
  let barTimer = null;
  const holds = new Set();
  L.barsVisible = () => document.body.classList.contains('bars');
  L.showBars = function () {
    if (!L.barsVisible()) {
      document.body.classList.add('bars');
      CS.emit('bars', true);
      updateTapLayers();
    }
    armBars();
  };
  L.hideBars = function () {
    if (holds.size || dragging) { armBars(); return; }
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT')) { armBars(); return; }
    if (!L.barsVisible()) return;
    document.body.classList.remove('bars');
    closePops();
    CS.emit('bars', false);
    updateTapLayers();
  };
  L.toggleBars = () => (L.barsVisible() ? L.hideBars() : L.showBars());
  L.hold = (key, on) => { if (on) holds.add(key); else holds.delete(key); armBars(); };
  function armBars() { clearTimeout(barTimer); barTimer = setTimeout(L.hideBars, 5000); }
  function closePops() { CS.$$('.pop').forEach(p => { p.hidden = true; }); L.hold('pop', false); }
  L.closePops = closePops;

  /* ชั้นรับการแตะ: เปิดเมื่อเป็นจอเล็ก หรือเป็นจอใหญ่ที่ข้างใต้เป็น iframe และแถบควบคุมซ่อนอยู่ */
  function updateTapLayers() {
    const bars = L.barsVisible();
    ['video', 'map'].forEach(n => {
      const layer = panes[n].querySelector('.tap-layer');
      const role = roles[n];
      let on = false;
      if (role === 'small') on = true;
      else if (role === 'main' || role === 'split') {
        if (n === 'video') {
          const eng = CS.player ? CS.player.engine() : null;
          if (eng === 'video') on = true;                // วิดีโอของเราเอง: แตะสลับแถบ
          else if (eng === 'yt') on = !bars;             // YouTube: จับแตะเฉพาะตอนแถบซ่อน
        }
      }
      layer.classList.toggle('on', on);
    });
  }
  L.updateTapLayers = updateTapLayers;

  /* ---------- ลาก / แตะ / แตะสองครั้ง บนชั้นรับการแตะ ---------- */
  function bindTapLayer(name) {
    const pane = panes[name];
    const layer = pane.querySelector('.tap-layer');
    let start = null, moved = false, lastTap = 0, lastTapPane = '', tapTimer = null;

    layer.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, rect: pane.getBoundingClientRect(), small: roles[name] === 'small' };
      moved = false;
      try { layer.setPointerCapture(e.pointerId); } catch (err) { /* ไม่เป็นไร */ }
    });
    layer.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id || !start.small) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 10) return;
      if (!moved) { moved = true; dragging = true; pane.classList.add('no-anim'); }
      pane.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    const end = e => {
      if (!start || e.pointerId !== start.id) return;
      const s = start; start = null;
      if (moved) {
        // ปล่อยมือ: ชิดเข้ามุมที่ใกล้ที่สุด
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        const cx = s.rect.left + dx + s.rect.width / 2, cy = s.rect.top + dy + s.rect.height / 2;
        const W = stage.clientWidth, H = stage.clientHeight;
        st.small.corner = (cy < H / 2 ? 't' : 'b') + (cx < W / 2 ? 'l' : 'r');
        pane.style.left = (s.rect.left + dx) + 'px';
        pane.style.top = (s.rect.top + dy) + 'px';
        pane.style.transform = '';
        void pane.offsetWidth;            // ให้เบราว์เซอร์รับตำแหน่งที่ปล่อยมือก่อนเริ่มแอนิเมชัน
        pane.classList.remove('no-anim');
        dragging = false;
        CS.save(); L.apply();
        L.showBars();
        return;
      }
      if (e.type === 'pointercancel') return;
      const now = Date.now();
      if (s.small) {
        if (now - lastTap < 350 && lastTapPane === name) { clearTimeout(tapTimer); lastTap = 0; L.swapFromSmall(name); return; }
        lastTap = now; lastTapPane = name;
        // รอให้พ้นช่วงแตะสองครั้งก่อนแสดงแถบ กันแถบบนเลื่อนลงมาบังจุดที่นิ้วจะแตะครั้งที่สอง
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => L.showBars(), 360);
      } else if (name === 'video' && CS.player && CS.player.engine() === 'video') {
        L.toggleBars();
      } else {
        L.showBars();
      }
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
  }

  /* แตะสองครั้งที่จอเล็ก = สลับขึ้นเป็นจอหลัก */
  L.swapFromSmall = function (name) {
    st.main = name;
    st.mode = 'pip';
    CS.save(); L.apply();
    CS.toast(name === 'video' ? 'สลับวิดีโอเป็นจอหลัก' : 'สลับแผนที่เป็นจอหลัก', 'info', 1800);
  };

  /* ---------- ลากเส้นแบ่งจอ ---------- */
  function bindDivider() {
    let active = null;
    divider.addEventListener('pointerdown', e => {
      active = e.pointerId; dragging = true;
      try { divider.setPointerCapture(e.pointerId); } catch (err) { /* ไม่เป็นไร */ }
      panes.video.classList.add('no-anim'); panes.map.classList.add('no-anim');
      L.showBars();
    });
    divider.addEventListener('pointermove', e => {
      if (active !== e.pointerId) return;
      const w = stage.clientWidth, h = stage.clientHeight, portrait = h > w;
      st.splitRatio = portrait ? e.clientY / h : e.clientX / w;
      L.apply();
    });
    const end = e => {
      if (active !== e.pointerId) return;
      active = null; dragging = false;
      panes.video.classList.remove('no-anim'); panes.map.classList.remove('no-anim');
      CS.save(); L.apply();
    };
    divider.addEventListener('pointerup', end);
    divider.addEventListener('pointercancel', end);
  }

  /* ---------- เริ่มทำงาน ---------- */
  L.init = function () {
    bindTapLayer('video');
    bindTapLayer('map');
    bindDivider();
    const re = CS.debounce(() => L.apply(), 60);
    window.addEventListener('resize', re);
    window.addEventListener('orientationchange', () => setTimeout(() => L.apply(), 250));
    // แตะที่ใดก็ได้บนแถบ = นับเวลาใหม่
    CS.$$('.bar').forEach(b => b.addEventListener('pointerdown', () => L.showBars()));
    // คอมพิวเตอร์: ขยับเมาส์ = แสดงแถบ
    let lastMove = 0;
    window.addEventListener('mousemove', () => { const n = Date.now(); if (n - lastMove > 400) { lastMove = n; L.showBars(); } });
    window.addEventListener('keydown', () => L.showBars());
    // ความสูงของแถบ ใช้วางความเร็วและการ์ดเส้นทางไม่ให้ทับ
    const measure = () => {
      document.documentElement.style.setProperty('--topbar-h', CS.$('#topbar').offsetHeight + 'px');
      document.documentElement.style.setProperty('--bottombar-h', CS.$('#bottombar').offsetHeight + 'px');
    };
    if (window.ResizeObserver) { const ro = new ResizeObserver(measure); ro.observe(CS.$('#topbar')); ro.observe(CS.$('#bottombar')); }
    measure();
    // ครั้งแรกวางตำแหน่งทันที ไม่ต้องเลื่อนแบบแอนิเมชัน
    panes.video.classList.add('no-anim'); panes.map.classList.add('no-anim');
    L.apply();
    requestAnimationFrame(() => requestAnimationFrame(() => { panes.video.classList.remove('no-anim'); panes.map.classList.remove('no-anim'); }));
    armBars();
  };
})();
