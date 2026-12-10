/*
 * CarScreen — ปุ่มเปิดแอปในมือถือ (แทนเครื่องเล่นวิดีโอเดิม ตั้งแต่รุ่น 1.1.0)
 *
 * เว็บแอปฝังหน้าจอของแอปอื่นไว้ในหน้าตัวเองไม่ได้ (ข้อจำกัดของ Android/iPhone)
 * จึงเปิดแอปจริงแบบเต็มจอ แล้วให้แอปวิดีโอลอยเป็นภาพซ้อน (PiP) ทับแผนที่เมื่อกลับมาที่ CarScreen
 *
 * Android: ลิงก์ intent:// ระบุแพ็กเกจ + ถ้าเครื่องไม่มีแอปไปหน้า Play Store
 *          (รูปแบบตามเอกสาร Chrome: https://developer.chrome.com/docs/android/intents ต้องมาจากการแตะจริง)
 * iPhone:  URL scheme ของแอป (ถ้าเครื่องไม่มีแอป iOS แจ้งว่าที่อยู่ไม่ถูกต้อง → กด "ติดตั้ง" ในหน้าแก้ปุ่ม)
 * อื่น ๆ:  เปิดเว็บของแอปในแท็บใหม่ (ไว้ทดสอบบนคอมพิวเตอร์)
 *
 * ที่มาของรหัส (ตรวจ 10 ธ.ค. 2026): ลิงก์ App Store จาก iTunes lookup country=th,
 * แพ็กเกจ Android จากหน้า Google Play gl=TH  ·  scheme iPhone เป็นค่าที่ใช้กันทั่วไป ยังไม่ได้ทดสอบบนเครื่องจริง
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const P = CS.apps = {};

  const DEFAULT_APPS = ['youtube', 'netflix', 'spotify', 'tiktok'];   // ผู้ใช้เลือก 10 ธ.ค. 2026
  const KIND = { video: 'วิดีโอ', audio: 'เพลง', short: 'คลิปสั้น', chat: 'แชต', social: 'โซเชียล' };

  /* and = ลิงก์ที่แอปนั้นรับเปิดบน Android (ใช้คู่กับแพ็กเกจ), ios = URL scheme, store = App Store ไทย */
  const CATALOG = {
    youtube:  { name: 'YouTube',       kind: 'video',  bg: '#ff0000', fg: '#fff', glyph: '▶︎', pkg: 'com.google.android.youtube',          and: 'https://www.youtube.com/',     ios: 'youtube://',     web: 'https://www.youtube.com/',     store: 'https://apps.apple.com/th/app/youtube/id544007664' },
    netflix:  { name: 'Netflix',       kind: 'video',  bg: '#000000', fg: '#e50914', glyph: 'N',          pkg: 'com.netflix.mediaclient',            and: 'https://www.netflix.com/browse', ios: 'nflx://',       web: 'https://www.netflix.com/',     store: 'https://apps.apple.com/th/app/netflix/id363590051' },
    spotify:  { name: 'Spotify',       kind: 'audio',  bg: '#1db954', fg: '#000', glyph: '♫',       pkg: 'com.spotify.music',                  and: 'https://open.spotify.com/',    ios: 'spotify://',     web: 'https://open.spotify.com/',    store: 'https://apps.apple.com/th/app/spotify-music-and-podcasts/id324684580' },
    tiktok:   { name: 'TikTok',        kind: 'short',  bg: '#000000', fg: '#25f4ee', glyph: '♪',    pkg: 'com.ss.android.ugc.trill',           and: 'https://www.tiktok.com/',      ios: 'snssdk1233://',  web: 'https://www.tiktok.com/',      store: 'https://apps.apple.com/th/app/tiktok-global-video-community/id1235601864' },
    ytmusic:  { name: 'YouTube Music', kind: 'audio',  bg: '#cc0000', fg: '#fff', glyph: '♫',       pkg: 'com.google.android.apps.youtube.music', and: 'https://music.youtube.com/', ios: 'youtubemusic://', web: 'https://music.youtube.com/', store: 'https://apps.apple.com/th/app/youtube-music-songs-podcasts/id1017492454' },
    line:     { name: 'LINE',          kind: 'chat',   bg: '#06c755', fg: '#fff', glyph: 'L',            pkg: 'jp.naver.line.android',              and: 'https://line.me/R/',           ios: 'line://',        web: 'https://line.me/',             store: 'https://apps.apple.com/th/app/line/id443904275' },
    facebook: { name: 'Facebook',      kind: 'social', bg: '#1877f2', fg: '#fff', glyph: 'f',            pkg: 'com.facebook.katana',                and: 'https://www.facebook.com/',    ios: 'fb://',          web: 'https://www.facebook.com/',    store: 'https://apps.apple.com/th/app/facebook/id284882215' },
    joox:     { name: 'JOOX',          kind: 'audio',  bg: '#00d17b', fg: '#fff', glyph: 'J',            pkg: 'com.tencent.ibg.joox',               and: 'https://www.joox.com/',        ios: 'joox://',        web: 'https://www.joox.com/',        store: 'https://apps.apple.com/th/app/joox-music-ai-music-player/id914406371' },
    trueid:   { name: 'TrueID',        kind: 'video',  bg: '#e3001b', fg: '#fff', glyph: 'T',            pkg: 'com.tdcm.trueidapp',                 and: 'https://www.trueid.net/',      ios: 'trueid://',      web: 'https://www.trueid.net/',      store: 'https://apps.apple.com/th/app/trueid-1-smart-entertainment/id1013814221' },
    wetv:     { name: 'WeTV',          kind: 'video',  bg: '#ff6a00', fg: '#fff', glyph: 'W',            pkg: 'com.tencent.qqlivei18n',             and: 'https://wetv.vip/',            ios: 'wetv://',        web: 'https://wetv.vip/',            store: 'https://apps.apple.com/th/app/wetv-asian-local-dramas/id1441531611' },
    iqiyi:    { name: 'iQIYI',         kind: 'video',  bg: '#00a651', fg: '#fff', glyph: 'iQ',           pkg: 'com.iqiyi.i18n',                     and: 'https://www.iq.com/',          ios: 'iqiyi://',       web: 'https://www.iq.com/',          store: 'https://apps.apple.com/th/app/iqiyi-dramas-anime-shows/id1461999674' },
    disney:   { name: 'Disney+',       kind: 'video',  bg: '#0e1446', fg: '#fff', glyph: 'D+',           pkg: 'com.disney.disneyplus',              and: 'https://www.disneyplus.com/',  ios: 'disneyplus://',  web: 'https://www.disneyplus.com/',  store: 'https://apps.apple.com/th/app/disney/id1446075923' },
    prime:    { name: 'Prime Video',   kind: 'video',  bg: '#1a98ff', fg: '#fff', glyph: 'P',            pkg: 'com.amazon.avod.thirdpartyclient',   and: 'https://www.primevideo.com/',  ios: 'aiv://',         web: 'https://www.primevideo.com/',  store: 'https://apps.apple.com/th/app/amazon-prime-video/id545519333' },
    viu:      { name: 'Viu',           kind: 'video',  bg: '#f5b800', fg: '#000', glyph: 'V',            pkg: 'com.vuclip.viu',                     and: 'https://www.viu.com/',         ios: 'viu://',         web: 'https://www.viu.com/',         store: 'https://apps.apple.com/th/app/viu/id1036095179' }
  };
  P.CATALOG = CATALOG;

  const PLAT = CS.isAndroid ? 'android' : CS.isIOS ? 'ios' : 'web';
  P.platform = PLAT;

  const playUrl = a => 'https://play.google.com/store/apps/details?id=' + a.pkg;
  P.storeUrl = a => (PLAT === 'ios' ? a.store : playUrl(a));

  /* ลิงก์เปิดแอปของเครื่องนี้ */
  P.href = function (a) {
    if (PLAT === 'android') {
      const u = new URL(a.and);
      return 'intent://' + u.host + u.pathname + u.search + '#Intent;scheme=' + u.protocol.replace(':', '') +
        ';package=' + a.pkg + ';S.browser_fallback_url=' + encodeURIComponent(playUrl(a)) + ';end';
    }
    if (PLAT === 'ios') return a.ios;
    return a.web;
  };

  /* รายการปุ่มของผู้ใช้ (ตัดรหัสที่ไม่มีในรายการออก) */
  P.list = function () {
    const ids = Array.isArray(st.apps) ? st.apps : DEFAULT_APPS;
    return ids.filter((id, i) => CATALOG[id] && ids.indexOf(id) === i);
  };
  function setList(ids) { st.apps = ids.slice(); CS.save(); render(); renderEditor(); }

  const icon = (a, cls) => `<span class="${cls || 'app-ic'}" style="background:${a.bg};color:${a.fg}">${CS.esc(a.glyph)}</span>`;

  /* ---------- ปุ่มบนจอ ---------- */
  function render() {
    const grid = CS.$('#apps-grid');
    const ids = P.list();
    const tgt = PLAT === 'web' ? ' target="_blank" rel="noopener"' : '';
    grid.innerHTML = ids.map(id => {
      const a = CATALOG[id];
      return `<a class="app-btn" href="${CS.esc(P.href(a))}" data-app="${id}"${tgt} draggable="false">${icon(a)}<span class="app-name">${CS.esc(a.name)}</span></a>`;
    }).join('');
    CS.$('#apps-empty').hidden = ids.length > 0;
  }

  function hintText() {
    if (PLAT === 'android') return 'แตะปุ่มเพื่อเปิดแอป · ดูคลิปใน YouTube แล้วกดปุ่มโฮม (หรือปัดขึ้น) แล้วเปิด CarScreen คลิปจะลอยเป็นหน้าต่างเล็กบนแผนที่ · ต้องอนุญาต "การแสดงภาพซ้อนภาพ" ให้แอปนั้นในตั้งค่าเครื่อง';
    if (PLAT === 'ios') return 'แตะปุ่มเพื่อเปิดแอป · ดูคลิปใน YouTube แล้วปัดขึ้นกลับหน้าโฮม แล้วเปิด CarScreen คลิปจะลอยบนแผนที่ · เปิดที่ ตั้งค่า › ทั่วไป › ภาพซ้อนภาพ › เริ่มอัตโนมัติ';
    return 'ปุ่มเปิดแอปใช้บนมือถือ Android และ iPhone · บนคอมพิวเตอร์จะเปิดเว็บของแอปนั้นในแท็บใหม่แทน';
  }

  /* ---------- หน้าแก้ปุ่ม / เพิ่มแอป ---------- */
  function row(id, sub, buttons) {
    const a = CATALOG[id];
    return `<div class="row app-row" data-id="${id}">${icon(a, 'ic app-ic')}<div class="main"><div class="t">${CS.esc(a.name)}</div><div class="s">${sub}</div></div>${buttons}</div>`;
  }
  function storeLink(a) {
    const label = PLAT === 'ios' ? 'App Store' : 'Play Store';
    return `<a class="store-link" href="${CS.esc(P.storeUrl(a))}" target="_blank" rel="noopener">ติดตั้ง/อัปเดตจาก ${label}</a>`;
  }
  function renderEditor() {
    const box = CS.$('#apps-mine');
    if (!box) return;
    const mine = P.list();
    box.innerHTML = mine.length ? mine.map((id, i) => row(id,
      CS.esc(KIND[CATALOG[id].kind] || '') + ' · ' + storeLink(CATALOG[id]),
      `<button class="btn" data-apps="up" data-id="${id}" aria-label="เลื่อนขึ้น"${i === 0 ? ' disabled' : ''}><svg><use href="#i-up"/></svg></button>` +
      `<button class="btn" data-apps="down" data-id="${id}" aria-label="เลื่อนลง"${i === mine.length - 1 ? ' disabled' : ''}><svg><use href="#i-down"/></svg></button>` +
      `<button class="btn danger" data-apps="remove" data-id="${id}" aria-label="เอาปุ่มนี้ออก"><svg><use href="#i-close"/></svg></button>`
    )).join('') : '<div class="empty">ยังไม่มีปุ่ม เลือกเพิ่มจากรายการด้านล่าง</div>';
    const more = Object.keys(CATALOG).filter(id => !mine.includes(id));
    CS.$('#apps-more').innerHTML = more.length ? more.map(id => row(id,
      CS.esc(KIND[CATALOG[id].kind] || '') + ' · ' + storeLink(CATALOG[id]),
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
    CS.$('#apps-hint').textContent = hintText();
    const pane = CS.$('#apps-pane');
    // แตะปุ่มแอป: แจ้งสั้น ๆ ว่ากำลังเปิด (ถ้าเปิดไม่ขึ้น ผู้ใช้จะรู้ว่าแตะโดนแล้ว)
    pane.addEventListener('click', e => {
      const btn = e.target.closest('.app-btn');
      if (btn) { const a = CATALOG[btn.dataset.app]; if (a) CS.toast('กำลังเปิด ' + a.name + ' …', 'info', 2500); return; }
      if (e.target.closest('.btn, .tap-layer, .small-ctl')) return;
      CS.layout.toggleBars();      // แตะพื้นที่ว่าง = เรียก/ซ่อนแถบควบคุม
    });
    // กดค้างที่ปุ่มแอปไม่ให้ขึ้นเมนูลิงก์ของเบราว์เซอร์
    pane.addEventListener('contextmenu', e => { if (e.target.closest('.app-btn')) e.preventDefault(); });
    CS.$('#sheet-apps').addEventListener('click', onEditorClick);
  };
})();
