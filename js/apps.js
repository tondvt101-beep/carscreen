/*
 * CarScreen 3 — หน้าปุ่มแอป (ผู้ใช้ 10 ธ.ค. 2026: "ให้ทำเป็นเบราเซอร์เพื่อเลือกหาแอปในโทรสับถ้ายูทูปให้เป็นแบบของเราเซอ"
 *               แล้วเลือก "ปุ่มแอป + YouTube หน้าเว็บจริง")
 *
 * YouTube: เปิดหน้า youtube.com จริงผ่าน go.html (แอปเต็มจอจากไอคอน = หน้าต่าง Safari ภายในแอป · ใน Safari = แท็บเดิม)
 *   iPhone เด้งไปแอป YouTube เฉพาะตอนผู้ใช้แตะลิงก์ youtube.com เอง (Universal Link)
 *   ปุ่มจึงพาไป go.html ในเว็บเราเอง แล้ว go.html เปลี่ยนหน้าไป youtube.com ด้วยสคริปต์ (ไม่ได้มาจากการแตะ) Safari จึงเปิดเป็นหน้าเว็บ
 * แอปอื่น: URL scheme ของแอป (Safari ถาม "เปิดในแอป …?" ถ้าเครื่องไม่มีแอป Safari แจ้งว่าที่อยู่ไม่ถูกต้อง → ติดตั้งในหน้าแก้ปุ่ม)
 * คอม/แอนดรอยด์ (ไว้ทดสอบ): แอปอื่นเปิดเว็บของแอปนั้นในแท็บใหม่
 *
 * ที่มา: ลิงก์ App Store จาก iTunes lookup country=th (10 ธ.ค. 2026) · scheme เป็นค่าที่แอปประกาศไว้และใช้กันทั่วไป
 *        ยังไม่ได้ทดสอบบน iPhone จริงทุกแอป (ตัดแอปที่ไม่แน่ใจ scheme ออกแล้ว: JOOX, TrueID, WeTV, iQIYI, Viu)
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const P = CS.apps = {};

  const DEFAULT_APPS = ['youtube', 'netflix', 'spotify', 'tiktok'];   // ผู้ใช้เลือกไว้ 10 ธ.ค. 2026 (รุ่น 1.1)
  const KIND = { video: 'วิดีโอ', audio: 'เพลง', short: 'คลิปสั้น', chat: 'แชต', social: 'โซเชียล' };

  /* web = เปิดหน้าเว็บผ่าน go.html (ไม่เด้งไปแอป YouTube) · ios = URL scheme ของแอป · site = เว็บของแอป (คอมใช้ทดสอบ) */
  const CATALOG = {
    youtube:  { name: 'YouTube',       kind: 'video',  bg: '#ff0033', fg: '#fff',    glyph: '▶︎', web: 'go.html?to=youtube', site: 'https://www.youtube.com/', store: 'https://apps.apple.com/th/app/youtube/id544007664' },
    netflix:  { name: 'Netflix',       kind: 'video',  bg: '#000000', fg: '#e50914', glyph: 'N',  ios: 'nflx://',         site: 'https://www.netflix.com/',    store: 'https://apps.apple.com/th/app/netflix/id363590051' },
    spotify:  { name: 'Spotify',       kind: 'audio',  bg: '#1db954', fg: '#000',    glyph: '♫',  ios: 'spotify://',      site: 'https://open.spotify.com/',   store: 'https://apps.apple.com/th/app/spotify-music-and-podcasts/id324684580' },
    tiktok:   { name: 'TikTok',        kind: 'short',  bg: '#000000', fg: '#25f4ee', glyph: '♪',  ios: 'snssdk1233://',   site: 'https://www.tiktok.com/',     store: 'https://apps.apple.com/th/app/tiktok-global-video-community/id1235601864' },
    ytmusic:  { name: 'YouTube Music', kind: 'audio',  bg: '#cc0000', fg: '#fff',    glyph: '♫',  ios: 'youtubemusic://', site: 'https://music.youtube.com/',  store: 'https://apps.apple.com/th/app/youtube-music-songs-podcasts/id1017492454' },
    line:     { name: 'LINE',          kind: 'chat',   bg: '#06c755', fg: '#fff',    glyph: 'L',  ios: 'line://',         site: 'https://line.me/',            store: 'https://apps.apple.com/th/app/line/id443904275' },
    facebook: { name: 'Facebook',      kind: 'social', bg: '#1877f2', fg: '#fff',    glyph: 'f',  ios: 'fb://',           site: 'https://www.facebook.com/',   store: 'https://apps.apple.com/th/app/facebook/id284882215' },
    disney:   { name: 'Disney+',       kind: 'video',  bg: '#0e1446', fg: '#fff',    glyph: 'D+', ios: 'disneyplus://',   site: 'https://www.disneyplus.com/', store: 'https://apps.apple.com/th/app/disney/id1446075923' },
    prime:    { name: 'Prime Video',   kind: 'video',  bg: '#1a98ff', fg: '#fff',    glyph: 'P',  ios: 'aiv://',          site: 'https://www.primevideo.com/', store: 'https://apps.apple.com/th/app/amazon-prime-video/id545519333' }
  };
  P.CATALOG = CATALOG;
  P.DEFAULT_APPS = DEFAULT_APPS;

  /* ลิงก์ของปุ่ม: YouTube → go.html (ทุกเครื่อง) · iPhone → scheme ของแอป · อื่น ๆ → เว็บของแอปในแท็บใหม่ */
  P.href = a => a.web || (CS.isIOS ? a.ios : a.site);
  const newTab = a => !a.web && !CS.isIOS;

  /* รายการปุ่มของผู้ใช้ (ตัดรหัสที่ไม่มีในรายการและตัวซ้ำออก) */
  P.list = function () {
    const ids = Array.isArray(st.apps) ? st.apps : DEFAULT_APPS;
    return ids.filter((id, i) => CATALOG[id] && ids.indexOf(id) === i);
  };
  function setList(ids) { st.apps = ids.slice(); CS.save(); render(); renderEditor(); }

  const icon = (a, cls) => `<span class="${cls || 'app-ic'}" style="background:${a.bg};color:${a.fg}" aria-hidden="true">${CS.esc(a.glyph)}</span>`;

  /* ---------- ปุ่มบนจอหลัก ---------- */
  function render() {
    const grid = CS.$('#apps-grid');
    const ids = P.list();
    grid.innerHTML = ids.map(id => {
      const a = CATALOG[id];
      const tgt = newTab(a) ? ' target="_blank" rel="noopener"' : '';
      const sub = a.web ? '<span class="app-sub">Safari ในแอป</span>' : '';
      return `<a class="app-btn" href="${CS.esc(P.href(a))}" data-app="${id}"${tgt} draggable="false">${icon(a)}<span class="app-name">${CS.esc(a.name)}</span>${sub}</a>`;
    }).join('');
    CS.$('#apps-empty').hidden = ids.length > 0;
    P.fit();
  }

  /* ---------- จัดขนาดปุ่มให้ใหญ่ที่สุดในจอ (แนวนอน 4 ปุ่มเรียงแถวเดียว แนวตั้ง 2x2) ---------- */
  const GAP = 12, MIN_TILE = 96;          // ปุ่มเตี้ยกว่านี้ = แอปเยอะเกินจอ ให้เลื่อนดูแทน
  P.fit = function () {
    const root = document.documentElement.style;
    const banner = CS.$('#banner');
    if (banner && !banner.hidden) root.setProperty('--top', banner.offsetHeight + 'px');
    else root.removeProperty('--top');
    const grid = CS.$('#apps-grid');
    const n = grid.children.length;
    if (!n) return;
    const W = grid.clientWidth, H = grid.clientHeight;
    if (!W || !H) return;
    let best = { c: 1, r: n, s: 0 };
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c);
      const w = (W - (c - 1) * GAP) / c, h = (H - (r - 1) * GAP) / r;
      const s = Math.min(w, h * 1.3);                 // ปุ่มกว้างกว่าสูงได้นิดหน่อย
      if (s > best.s + 0.5) best = { c, r, s, w, h };
    }
    const tileH = (H - (best.r - 1) * GAP) / best.r;
    const scroll = tileH < MIN_TILE;                   // แอปเยอะเกินจอ: ปุ่มสูงคงที่ แล้วเลื่อนดู
    grid.classList.toggle('scroll', scroll);
    grid.style.setProperty('--cols', best.c);
    grid.style.setProperty('--rows', scroll ? 'auto' : best.r);
    const tileW = best.w || W, h = scroll ? 150 : tileH;
    // ปุ่มกว้างมาก (แนวตั้ง แถวละปุ่ม): ไอคอนอยู่ซ้าย ชื่ออยู่ขวา แทนไอคอนบนชื่อล่าง
    const wide = tileW / h >= 1.7;
    grid.classList.toggle('wide', wide);
    const tile = Math.min(tileW, h);
    const tight = !wide && h < 150;                  // ปุ่มเตี้ย: ซ่อนคำว่า Safari ในแอป ให้ชื่อแอปมีที่
    grid.classList.toggle('tight', tight);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const fs = clamp(tile * (wide ? 0.15 : 0.13), 15, 26);
    // ไอคอนบนชื่อล่าง: เผื่อที่ให้ชื่อ 2 บรรทัด (YouTube Music) + ขอบ + ระยะห่าง ไม่ให้ชื่อถูกตัด
    const ic = wide ? clamp(tile * 0.6, 52, 124) : clamp(Math.min(tile * 0.46, h - 30 - fs * 1.35 * 2 - (tight ? 0 : 18)), 40, 124);
    grid.style.setProperty('--ic', Math.round(ic) + 'px');
    grid.style.setProperty('--fs', Math.round(fs) + 'px');
  };

  /* ---------- หน้าแก้ปุ่ม / เพิ่มแอป ---------- */
  function row(id, sub, buttons) {
    const a = CATALOG[id];
    return `<div class="row app-row" data-id="${id}">${icon(a, 'ic app-ic')}<div class="main"><div class="t">${CS.esc(a.name)}</div><div class="s">${sub}</div></div>${buttons}</div>`;
  }
  function subText(a) {
    const how = a.web ? 'เปิดในหน้าต่าง Safari ภายในแอป' : CS.esc(KIND[a.kind] || '') + ' · เปิดแอป';
    return how + ' · <a class="store-link" href="' + CS.esc(a.store) + '" target="_blank" rel="noopener">ติดตั้ง/อัปเดตแอป</a>';
  }
  function renderEditor() {
    const box = CS.$('#apps-mine');
    if (!box) return;
    const mine = P.list();
    box.innerHTML = mine.length ? mine.map((id, i) => row(id, subText(CATALOG[id]),
      `<button class="btn" data-apps="up" data-id="${id}" aria-label="เลื่อนขึ้น"${i === 0 ? ' disabled' : ''}><svg><use href="#i-up"/></svg></button>` +
      `<button class="btn" data-apps="down" data-id="${id}" aria-label="เลื่อนลง"${i === mine.length - 1 ? ' disabled' : ''}><svg><use href="#i-down"/></svg></button>` +
      `<button class="btn danger" data-apps="remove" data-id="${id}" aria-label="เอาปุ่ม ${CS.esc(CATALOG[id].name)} ออก"><svg><use href="#i-close"/></svg></button>`
    )).join('') : '<div class="empty">ยังไม่มีปุ่ม เลือกเพิ่มจากรายการด้านล่าง</div>';
    const more = Object.keys(CATALOG).filter(id => !mine.includes(id));
    CS.$('#apps-more').innerHTML = more.length ? more.map(id => row(id, subText(CATALOG[id]),
      `<button class="btn primary" data-apps="add" data-id="${id}"><svg><use href="#i-add"/></svg><span class="lbl">เพิ่ม</span></button>`
    )).join('') : '<div class="empty">เพิ่มครบทุกแอปในรายการแล้ว</div>';
  }
  P.openEditor = function () { renderEditor(); CS.app.openSheet(CS.$('#sheet-apps')); };
  P.resetDefault = function () { setList(DEFAULT_APPS); CS.toast('คืนค่าปุ่มเริ่มต้นแล้ว', 'ok', 2500); };

  function onEditorClick(e) {
    const b = e.target.closest('[data-apps]');
    if (!b) return;
    const id = b.dataset.id, ids = P.list(), i = ids.indexOf(id);
    if (b.dataset.apps === 'add' && i < 0) ids.push(id);
    else if (b.dataset.apps === 'remove' && i >= 0) ids.splice(i, 1);
    else if (b.dataset.apps === 'up' && i > 0) { ids.splice(i, 1); ids.splice(i - 1, 0, id); }
    else if (b.dataset.apps === 'down' && i >= 0 && i < ids.length - 1) { ids.splice(i, 1); ids.splice(i + 1, 0, id); }
    else return;
    setList(ids);
  }

  /* ---------- เริ่มทำงาน ---------- */
  P.init = function () {
    render();
    const grid = CS.$('#apps-grid');
    // แตะปุ่มแอป: แจ้งสั้น ๆ ว่ากำลังเปิด (ถ้าแอปไม่ขึ้น ผู้ใช้จะรู้ว่าแตะโดนแล้ว)
    grid.addEventListener('click', e => {
      const btn = e.target.closest('.app-btn');
      const a = btn && CATALOG[btn.dataset.app];
      if (a) CS.toast(a.web ? 'กำลังเปิด ' + a.name + ' …' : 'กำลังเปิดแอป ' + a.name + ' …', 'info', 2500);
    });
    // กดค้างที่ปุ่มไม่ให้ขึ้นเมนูลิงก์ของเบราว์เซอร์ (กันเปิดแท็บใหม่โดยไม่ตั้งใจ)
    grid.addEventListener('contextmenu', e => { if (e.target.closest('.app-btn')) e.preventDefault(); });
    CS.$('#sheet-apps').addEventListener('click', onEditorClick);
    const refit = CS.debounce(P.fit, 60);
    window.addEventListener('resize', refit);
    window.addEventListener('orientationchange', () => setTimeout(P.fit, 250));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', refit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(P.fit);
  };
})();
