/*
 * CarScreen 2 — วางจอหลักแบบ B (ผู้ใช้เลือก 10 ธ.ค. 2026: "แบบ B มินิมอล วิดีโอเต็มจอ")
 * วิดีโอ 16:9 ใหญ่ที่สุดตรงกลาง ปุ่มแคปซูลอยู่ในพื้นที่ดำรอบวิดีโอ ไม่ทับตัวเล่น
 * (นโยบาย YouTube API: ห้ามวางสิ่งใดทับตัวเล่นที่ฝัง และตัวเล่นต้องไม่เล็กกว่า 200×200)
 *   แนวนอน: ขอบซ้าย = ค้นหา/ล่าสุด · ขอบขวา = บัญชี/ตั้งค่า + รูปคลิปล่าสุด
 *   แนวตั้ง: ปุ่มบนสุด · วิดีโอเต็มความกว้าง · ชื่อคลิป + คลิปล่าสุดใต้วิดีโอ
 * ใน Safari ขนาดจอที่ใช้ได้เปลี่ยนเมื่อแถบ Safari ย่อ/ขยาย จึงคำนวณใหม่ทุกครั้งที่ขนาดเปลี่ยน
 */
(function () {
  'use strict';
  const CS = window.CS, $ = CS.$;
  const U = CS.ui = {};
  const PAD = 10, G_MIN = 92, G_MAX = 150, MIN_V = 200;

  function insets() {
    const cs = getComputedStyle($('#inset-probe'));
    const n = v => parseFloat(v) || 0;
    return { t: n(cs.paddingTop), r: n(cs.paddingRight), b: n(cs.paddingBottom), l: n(cs.paddingLeft) };
  }
  function viewSize() {
    const vv = window.visualViewport;
    // ซูมด้วยนิ้วไม่ได้ (user-scalable=no) ใช้ visualViewport เพื่อได้ขนาดจริงระหว่างแถบ Safari ย่อ/ขยาย
    return vv ? { W: Math.round(vv.width), H: Math.round(vv.height) } : { W: window.innerWidth, H: window.innerHeight };
  }

  U.fit = function () {
    const { W, H } = viewSize(), s = insets();
    // แถบแจ้งด้านบน (มีรุ่นใหม่ / ไม่ใช่ HTTPS) สูงรวมขอบจอแล้ว: ทุกอย่างเริ่มใต้แถบ ไม่ให้แถบทับวิดีโอหรือปุ่ม
    const banner = $('#banner');
    const top0 = banner && !banner.hidden ? Math.max(s.t, banner.offsetHeight) : s.t;
    document.documentElement.style.setProperty('--top', top0 + 'px');
    const land = W > H * 1.15;
    const body = document.body, root = document.documentElement.style;
    body.classList.toggle('land', land);
    body.classList.toggle('port', !land);
    let vx, vy, vw, vh;
    if (land) {
      const availH = Math.max(MIN_V, H - top0 - s.b - 2 * PAD);
      const natural = (W - s.l - s.r - availH * 16 / 9) / 2;
      const g = Math.round(Math.max(G_MIN, Math.min(G_MAX, natural)));
      root.setProperty('--g', g + 'px');
      const availW = Math.max(MIN_V, W - s.l - s.r - 2 * g);
      vw = availW; vh = vw * 9 / 16;
      if (vh > availH) { vh = availH; vw = vh * 16 / 9; }
      vx = s.l + g + (availW - vw) / 2;
      vy = top0 + PAD + (availH - vh) / 2;
      const side = $('#pill-side');
      root.setProperty('--chips-top', (side.offsetTop + side.offsetHeight + 10) + 'px');
    } else {
      const main = $('#pill-main');
      const top = top0 + 12 + (main.offsetHeight || 60) + 14;
      const availW = Math.max(MIN_V, W - s.l - s.r - 24);
      const availH = Math.max(MIN_V, H - top - s.b - 130);     // ใต้วิดีโอเหลือที่ให้ชื่อคลิป + คลิปล่าสุด
      vw = availW; vh = vw * 9 / 16;
      if (vh > availH) { vh = availH; vw = vh * 16 / 9; }
      if (vh < MIN_V) { vh = MIN_V; vw = Math.max(vw, MIN_V); }
      vx = s.l + 12 + (availW - vw) / 2;
      vy = top;
    }
    root.setProperty('--vx', Math.round(vx) + 'px');
    root.setProperty('--vy', Math.round(vy) + 'px');
    root.setProperty('--vw', Math.round(vw) + 'px');
    root.setProperty('--vh', Math.round(vh) + 'px');
    clipChips();
  };

  /* แนวนอน: แสดงเฉพาะรูปคลิปล่าสุดที่วางได้ครบทั้งรูป (ไม่โชว์รูปที่ถูกตัดครึ่ง) */
  function clipChips() {
    const box = $('#below'), chips = CS.$$('#chips .chip');
    chips.forEach(c => { c.hidden = false; });
    if (!document.body.classList.contains('land')) return;
    const limit = box.getBoundingClientRect().bottom;
    chips.forEach(c => { if (c.getBoundingClientRect().bottom > limit + 1) c.hidden = true; });
  }
  U.clipChips = clipChips;

  U.init = function () {
    const re = CS.debounce(U.fit, 60);
    window.addEventListener('resize', re);
    window.addEventListener('orientationchange', () => setTimeout(U.fit, 250));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', re);
    U.fit();
  };
})();
