/*
 * CarScreen — โหมดหน้าจอ, หน้าต่างเล็ก, เส้นแบ่งจอ, แถบควบคุมซ่อนเอง
 * กฎสำคัญ: จอ YouTube และจอแผนที่ไม่ถูกย้าย parent เลย เปลี่ยนแค่ตำแหน่ง/ขนาดด้วย CSS (คลิปเล่นต่อ ไม่โหลดใหม่)
 * (ถ้าย้ายแผนที่ไปอยู่ใต้ parent ใหม่ มันจะโหลดใหม่)
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const stage = CS.$('#stage');
  const panes = { apps: CS.$('#apps-pane'), map: CS.$('#map-pane') };
  const divider = CS.$('#divider');
  const SIZES = [0.25, 0.35, 0.45];   // เล็ก / กลาง / ใหญ่ (สัดส่วนของด้านยาวของจอ = ความกว้างเมื่อแนวนอน)
  const MIN = 200;                    // ขนาดขั้นต่ำของจอเล็ก
  const MARGIN = 12;
  const STRIP = 48;                   // แถบจับของจอ YouTube เล็ก (อยู่นอกตัววิดีโอ ข้อกำหนด YouTube ห้ามมีอะไรทับตัวเล่น)
  const YT_PAD_TOP = 100, YT_PAD_SIDE = 16, YT_PAD_BOTTOM = 14;   // ตรงกับ .yt-wrap ใน style.css

  const L = CS.layout = {};
  let roles = { apps: 'small', map: 'main' };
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
  /* มุมจริงของหน้าต่างเล็ก: จอ YouTube อยู่มุมล่างเท่านั้น (มุมบนจะโดนแถบบน กล่องความเร็ว และข้อความแจ้งเตือนทับวิดีโอ) */
  function cornerOf(name) { const c = st.small.corner || 'br'; return name === 'apps' ? 'b' + (c[1] || 'r') : c; }

  function smallRect(w, h, name) {
    const long = Math.max(w, h);
    const maxW = w - 2 * MARGIN - insets.l - insets.r;
    const maxH = h - 2 * MARGIN - insets.t - insets.b;
    const strip = name === 'apps' ? STRIP : 0;      // จอ YouTube: วิดีโอไม่เล็กกว่า 200×200 + แถบจับ
    let bw = Math.max(MIN, Math.round(long * (SIZES[st.small.size] || 0.35)));
    bw = Math.min(bw, Math.max(MIN, maxW));
    let bh = Math.max(MIN, Math.round(bw * 9 / 16)) + strip;
    bh = Math.min(bh, Math.max(MIN + strip, maxH));
    const c = cornerOf(name);
    const x = c[1] === 'l' ? MARGIN + insets.l : w - bw - MARGIN - insets.r;
    const y = c[0] === 't' ? MARGIN + insets.t : h - bh - MARGIN - insets.b;
    return { x, y, w: bw, h: bh };
  }

  function minRatio(total) { return Math.min(0.45, Math.max(0.2, MIN / Math.max(total, 1))); }
  /* แบ่งครึ่ง: จอ YouTube ต้องเหลือที่ให้วิดีโออย่างน้อย 200×200 หลังหักขอบ (ข้อกำหนดขนาดตัวเล่นของ YouTube) */
  function ytNeed(portrait, appsFirst) {
    if (!portrait) return MIN + 2 * YT_PAD_SIDE + insets.l + insets.r + 4;
    const top = appsFirst ? YT_PAD_TOP + insets.t : 12;
    return MIN + top + YT_PAD_BOTTOM + insets.b + 4;
  }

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
    const main = st.main, other = main === 'apps' ? 'map' : 'apps';
    let rects = {}, r = {};
    divider.hidden = true;

    if (st.mode === 'split') {
      const total = portrait ? h : w;
      const appsFirst = !st.splitSwap;
      const loMap = minRatio(total), loApps = Math.min(0.6, ytNeed(portrait, appsFirst) / Math.max(total, 1));
      const loFirst = appsFirst ? loApps : loMap, loSecond = appsFirst ? loMap : loApps;
      st.splitRatio = Math.min(1 - loSecond, Math.max(loFirst, st.splitRatio || 0.5));
      const cut = Math.round(total * st.splitRatio);
      const first = portrait ? { x: 0, y: 0, w, h: cut } : { x: 0, y: 0, w: cut, h };
      const second = portrait ? { x: 0, y: cut, w, h: h - cut } : { x: cut, y: 0, w: w - cut, h };
      rects.apps = st.splitSwap ? second : first;
      rects.map = st.splitSwap ? first : second;
      r = { apps: 'split', map: 'split' };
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
      else { rects[other] = smallRect(w, h, other); r[other] = 'small'; }
    }

    ['apps', 'map'].forEach(n => {
      setRole(n, r[n]);
      place(panes[n], rects[n]);
      // ปุ่มของหน้าต่างเล็กอยู่ฝั่งที่ห่างจากขอบจอ
      const ctl = panes[n].querySelector('.small-ctl');
      const top = cornerOf(n)[0] === 'b';
      ctl.classList.toggle('at-top', top);
      ctl.classList.toggle('at-bottom', !top);
    });

    // ความเร็วอยู่มุมซ้ายบน ถ้าหน้าต่างเล็กไปอยู่มุมนั้น (หรือจอ YouTube เล็กมุมซ้ายล่างที่สูงถึงกล่องความเร็ว) ให้ย้ายไปขวา
    const smallName = st.mode === 'pip' && !st.small.hidden ? other : null;
    const sc = smallName ? cornerOf(smallName) : '';
    CS.$('#speed').classList.toggle('right', sc === 'tl' || (smallName === 'apps' && sc === 'bl'));
    // จอ YouTube หลัก + แผนที่เล็ก: วิดีโอหลบให้แผนที่ลอยข้าง ๆ ไม่ทับตัววิดีโอ (ข้อกำหนด YouTube ห้ามมีอะไรทับตัวเล่น)
    const av = { t: 0, r: 0, b: 0, l: 0 };
    if (r.apps === 'main' && r.map === 'small') {
      const m = rects.map, gap = 10;
      if (portrait) { if (m.y + m.h / 2 < h / 2) av.t = m.y + m.h + gap; else av.b = h - m.y + gap; }
      else if (m.x + m.w / 2 < w / 2) av.l = m.x + m.w + gap;
      else av.r = w - m.x + gap;
    }
    Object.keys(av).forEach(k => panes.apps.style.setProperty('--av-' + k, av[k] + 'px'));
    // จอ YouTube ไม่ได้ชิดขอบบนจอ (แบ่งครึ่งแนวตั้ง อยู่ล่าง): ไม่ต้องเว้นที่ให้แถบบน
    panes.apps.classList.toggle('below-top', r.apps === 'split' && rects.apps.y > 0);
    // แถบจับของจอ YouTube เล็กอยู่ฝั่งที่ห่างจากขอบจอ
    panes.apps.classList.toggle('strip-bottom', cornerOf('apps')[0] === 't');
    // จอ YouTube อยู่มุมซ้ายบน (จอหลัก หรือฝั่งซ้าย/บนของแบ่งครึ่ง): ตอนแถบบนแสดง ซ่อนความเร็วไว้ใต้แถบ
    document.body.classList.toggle('apps-tl', r.apps === 'main' || (r.apps === 'split' && !st.splitSwap));

    updateButtons();
    updateTapLayers();
    CS.emit('layout', { apps: roles.apps, map: roles.map, rects });
  };

  L.roles = () => Object.assign({}, roles);
  L.isVisible = name => roles[name] !== 'hidden';
  L.role = name => roles[name];

  /* ---------- เปลี่ยนโหมด ---------- */
  L.setMode = function (m) {
    if (m === 'pip-apps') { st.mode = 'pip'; st.main = 'apps'; st.small.hidden = false; }
    else if (m === 'pip-map') { st.mode = 'pip'; st.main = 'map'; st.small.hidden = false; }
    else if (m === 'split') { st.mode = 'split'; }
    else if (m === 'single') { st.mode = 'single'; }
    CS.save(); L.apply();
  };
  L.swap = function () {
    if (st.mode === 'split') st.splitSwap = !st.splitSwap;
    else st.main = st.main === 'apps' ? 'map' : 'apps';
    CS.save(); L.apply();
  };
  L.smallSize = function () { st.small.size = (st.small.size + 1) % 3; CS.save(); L.apply(); };
  L.smallHide = function () { st.small.hidden = true; CS.save(); L.apply(); };
  L.smallShow = function () { st.mode = 'pip'; st.small.hidden = false; CS.save(); L.apply(); };

  function updateButtons() {
    const active = st.mode === 'pip' ? (st.main === 'apps' ? 'pip-apps' : 'pip-map') : st.mode;
    CS.$$('#topbar .btn.mode').forEach(b => b.classList.toggle('on', b.dataset.mode === active));
    CS.$('#btn-restore').hidden = !(st.mode === 'pip' && st.small.hidden);
    L.fitTopbar();
  }
  /* แถบบนกว้างเกินจอ (iPhone แนวนอนเสียขอบให้รอยบาก, มีปุ่ม แอป YouTube / แสดงจอเล็ก เพิ่ม)
     ชั้น 1 ปุ่มโหมดจอเหลือแต่รูป · ชั้น 2 ปุ่มกลุ่มขวาเหลือแต่ไอคอนด้วย → ปุ่ม ตั้งค่า ไม่หลุดขอบจอ */
  L.fitTopbar = function () {
    const tb = CS.$('#topbar');
    if (!tb) return;
    tb.classList.remove('tight1', 'tight2');
    if (tb.scrollWidth > tb.clientWidth + 1) tb.classList.add('tight1');
    if (tb.scrollWidth > tb.clientWidth + 1) tb.classList.add('tight2');
  };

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

  /* ชั้นรับการแตะ: เปิดเฉพาะจอเล็ก (ลาก / แตะสองครั้งสลับจอ) จอใหญ่ใช้ปุ่มและแผนที่ได้ตรง ๆ */
  function updateTapLayers() {
    ['apps', 'map'].forEach(n => {
      panes[n].querySelector('.tap-layer').classList.toggle('on', roles[n] === 'small');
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
    CS.toast(name === 'apps' ? 'สลับ YouTube เป็นจอหลัก' : 'สลับแผนที่เป็นจอหลัก', 'info', 1800);
  };

  /* ---------- ลากเส้นแบ่งจอ ---------- */
  function bindDivider() {
    let active = null;
    divider.addEventListener('pointerdown', e => {
      active = e.pointerId; dragging = true;
      try { divider.setPointerCapture(e.pointerId); } catch (err) { /* ไม่เป็นไร */ }
      panes.apps.classList.add('no-anim'); panes.map.classList.add('no-anim');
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
      panes.apps.classList.remove('no-anim'); panes.map.classList.remove('no-anim');
      CS.save(); L.apply();
    };
    divider.addEventListener('pointerup', end);
    divider.addEventListener('pointercancel', end);
  }

  /* ---------- เริ่มทำงาน ---------- */
  L.init = function () {
    bindTapLayer('apps');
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
    // ความสูงของแถบบน ใช้วางความเร็วและแจ้งเตือนไม่ให้ทับ
    const measure = () => {
      document.documentElement.style.setProperty('--topbar-h', CS.$('#topbar').offsetHeight + 'px');
    };
    if (window.ResizeObserver) { const ro = new ResizeObserver(measure); ro.observe(CS.$('#topbar')); }
    measure();
    // ครั้งแรกวางตำแหน่งทันที ไม่ต้องเลื่อนแบบแอนิเมชัน
    panes.apps.classList.add('no-anim'); panes.map.classList.add('no-anim');
    L.apply();
    requestAnimationFrame(() => requestAnimationFrame(() => { panes.apps.classList.remove('no-anim'); panes.map.classList.remove('no-anim'); }));
    armBars();
  };
})();
