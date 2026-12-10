/*
 * CarScreen 2 — YouTube อย่างเดียว ใช้ใน Safari (ผู้ใช้ 10 ธ.ค. 2026: "ทำแอปนี้ให้เป็นแบบใช้ Safari" + "ไม่ต้องดูแมพก็ได้"
 *   + "ให้ใช้ได้แค่ Safari" + "ทำให้สามารถล็อคอินได้เหมือน Safari ปกติ") เดิมรุ่น 1.x มีแผนที่ Google + จอเล็ก
 *
 * เล่นคลิป: YouTube IFrame Player API (ตัวเล่นทางการ ฟรี ไม่ต้องใช้กุญแจ)
 *           https://developers.google.com/youtube/iframe_api_reference
 * ค้นหา:    YouTube Data API v3 search.list ค้นได้ฟรีประมาณ 100 ครั้งต่อวัน
 *           https://developers.google.com/youtube/v3/determine_quota_cost
 *           ต้องใช้กุญแจ (API key) ที่ผู้ใช้สร้างเองในบัญชี Google — เก็บในเครื่องนี้เท่านั้น ไม่อยู่ในไฟล์บนเว็บ
 *           ค้นเฉพาะคลิปที่เจ้าของให้เล่นนอก YouTube ได้ (videoEmbeddable + videoSyndicated)
 * Premium:  ตัวเล่นที่ฝังไม่มีโฆษณาเมื่ออ่านคุกกี้ล็อกอิน youtube.com ได้ → ใช้ใน Safari (คุกกี้ชุดเดียวกับทุกแท็บ)
 *           + ปิด "ป้องกันการติดตามข้ามไซต์" · เว็บแอปจากไอคอนหน้าจอโฮมทำไม่ได้ (app.js บังคับให้ไปเปิดใน Safari)
 * มือถือ:   iPhone อาจไม่ยอมให้สคริปต์เริ่มเล่นพร้อมเสียง ต้องแตะที่วิดีโอเองครั้งแรก (มีป้ายบอกนอกกรอบวิดีโอ)
 * ข้อกำหนด YouTube: ไม่มีอะไรทับตัวเล่น (ui.js วางปุ่มรอบวิดีโอ), ตัวเล่นไม่เล็กกว่า 200×200, ไม่เล่นตอนมองไม่เห็น,
 *           ข้อมูลจาก API เก็บไม่เกิน 30 วัน (ผลค้นหา 6 ชั่วโมง, รายการล่าสุด 30 วัน)
 * มองไม่เห็นวิดีโอ (เปิดหน้าค้นหา/ตั้งค่าทับ, สลับแอป, ล็อกจอ): หยุดคลิป กลับมาเห็นแล้วเล่นต่อ
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state, $ = CS.$;
  const Y = CS.yt = {};

  const API = 'https://www.googleapis.com/youtube/v3/';
  const IFRAME_API = 'https://www.youtube.com/iframe_api';
  const CACHE_KEY = 'carscreen.ytCache';     // ผลค้นหาที่เคยค้นแล้ว (ค้นคำเดิมซ้ำไม่เสียโควตา)
  const CACHE_MS = 6 * 3600 * 1000, CACHE_MAX = 30, HISTORY_MAX = 40, SEARCH_PER_DAY = 100;
  const KEEP_MS = 30 * 24 * 3600 * 1000;     // ข้อมูลคลิปจาก API เก็บไม่เกิน 30 วัน (นโยบายผู้พัฒนา YouTube)
  const READY_MS = 15000;

  let player = null, readyP = null, state = -1;
  let playerGen = 0;                         // เพิ่มทุกครั้งที่ปิดตัวเล่นเดิม (ตัวเล่นที่โหลดค้างจากรอบก่อนไม่ถูกสร้าง)
  let current = null;                        // คลิปที่เลือกอยู่ {id, t, c, d}
  let list = [], listKind = 'history';
  let queue = [];                            // ลำดับเล่นต่อ = รายการตอนที่ผู้ใช้แตะเลือก (หน้ารายการเปลี่ยนก็ไม่กระทบ)
  let autoPaused = false, hintTimer = null, sheetOpen = false;
  let searchGen = 0, inflight = '';          // ผลค้นหาที่มาช้ากว่าคำค้นใหม่ ไม่เอามาแสดง

  /* ---------- ตัวช่วย ---------- */
  const decode = s => { const t = document.createElement('textarea'); t.innerHTML = s == null ? '' : String(s); return t.value; };
  const thumb = id => 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/mqdefault.jpg';
  const watchUrl = id => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
  const siteRule = () => location.origin + '/*';      // เบราว์เซอร์ส่งแค่ชื่อเว็บ (ไม่มี path) ไปกับคำขอข้ามเว็บ
  function pacificDay() {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date()); }
    catch (e) { return new Date().toISOString().slice(0, 10); }
  }
  function isoDur(s) {
    const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s || '');
    if (!m) return '';
    const h = (+m[1] || 0) * 24 + (+m[2] || 0), mi = +m[3] || 0, se = +m[4] || 0;
    if (!h && !mi && !se) return '';
    const p = n => String(n).padStart(2, '0');
    return h ? h + ':' + p(mi) + ':' + p(se) : mi + ':' + p(se);
  }
  const clean = v => ({ id: String(v.id), t: String(v.t || ''), c: String(v.c || ''), d: String(v.d || '') });
  const fresh = x => x && +x.at > 0 && Date.now() - x.at < KEEP_MS;
  const validId = id => /^[A-Za-z0-9_-]{6,20}$/.test(String(id || ''));

  /* ---------- โควตาค้นหาวันนี้ (นับในเครื่อง โดยประมาณ) ---------- */
  function searchesToday() { const q = st.ytQuota; return q && q.day === pacificDay() ? q.n : 0; }
  function countSearch() {
    const d = pacificDay();
    if (!st.ytQuota || st.ytQuota.day !== d) st.ytQuota = { day: d, n: 0 };
    st.ytQuota.n++; CS.save();
  }
  Y.quotaText = () => 'ค้นวันนี้ ' + searchesToday() + ' จากประมาณ ' + SEARCH_PER_DAY + ' ครั้ง';
  Y.hasKey = () => !!st.ytKey;

  /* ---------- เรียก YouTube Data API ---------- */
  async function api(path, params, key) {
    const u = new URL(API + path);
    Object.keys(params).forEach(k => u.searchParams.set(k, params[k]));
    u.searchParams.set('key', key || st.ytKey);
    let r, j = null;
    try { r = await fetch(u.toString(), { cache: 'no-store' }); }
    catch (e) { const er = new Error('ติดต่อ YouTube ไม่ได้ ตรวจการเชื่อมต่ออินเทอร์เน็ต'); er.reason = 'network'; throw er; }
    try { j = await r.json(); } catch (e) { /* ไม่ใช่ JSON */ }
    if (!r.ok || !j || j.error) throw apiError(j && j.error, r.status);
    return j;
  }
  function apiError(err, status) {
    const reasons = [], msg = (err && err.message) || '';
    ((err && err.errors) || []).forEach(x => { if (x && x.reason) reasons.push(x.reason); });
    ((err && err.details) || []).forEach(x => { if (x && x.reason) reasons.push(x.reason); });
    const has = r => reasons.indexOf(r) >= 0;
    let text, reason = reasons[0] || 'http' + status;
    if (has('quotaExceeded') || has('dailyLimitExceeded') || has('RATE_LIMIT_EXCEEDED')) {
      reason = 'quota';
      text = 'ค้นครบโควตาฟรีของวันนี้แล้ว ค้นได้อีกหลังบ่าย 2–3 โมง (เวลาไทย) ระหว่างนี้เล่นจากรายการล่าสุดได้';
    } else if (has('keyInvalid') || has('API_KEY_INVALID') || /API key not valid/i.test(msg)) {
      reason = 'key'; text = 'กุญแจ YouTube ไม่ถูกต้อง ตรวจว่าคัดลอกมาครบทุกตัว';
    } else if (has('accessNotConfigured') || has('SERVICE_DISABLED') || /has not been used|is disabled/i.test(msg)) {
      reason = 'disabled'; text = 'โปรเจกต์ของกุญแจนี้ยังไม่ได้เปิดใช้ YouTube Data API v3 (ขั้นที่ 3 ในวิธีสร้างกุญแจ)';
    } else if (has('API_KEY_HTTP_REFERRER_BLOCKED') || /referer|referrer/i.test(msg)) {
      reason = 'referrer'; text = 'กุญแจนี้ไม่อนุญาตเว็บ CarScreen ต้องใส่ ' + siteRule() + ' ในข้อจำกัดเว็บไซต์ของกุญแจ';
    } else if (has('API_KEY_SERVICE_BLOCKED')) {
      reason = 'blocked'; text = 'กุญแจนี้ยังไม่อนุญาต YouTube Data API v3 (แก้ข้อจำกัด API ของกุญแจ)';
    } else {
      text = 'YouTube ตอบกลับผิดพลาด (' + (status || '?') + (msg ? ' ' + msg : '') + ')';
    }
    const e = new Error(text); e.reason = reason; return e;
  }

  /* ---------- ผลค้นหาที่เก็บไว้ ---------- */
  function readCache() {
    let c;
    try { c = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) { c = {}; }
    const out = {};
    Object.keys(c).forEach(k => { if (c[k] && Date.now() - c[k].at < CACHE_MS) out[k] = c[k]; });
    return out;
  }
  function writeCache(c) {
    const keys = Object.keys(c).sort((a, b) => c[b].at - c[a].at).slice(0, CACHE_MAX);
    const out = {}; keys.forEach(k => { out[k] = c[k]; });
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(out)); } catch (e) { /* เต็มก็ไม่เป็นไร */ }
  }

  /* ---------- ค้นหา ---------- */
  Y.search = async function (q) {
    q = String(q || '').trim().slice(0, 120);
    if (!q) { Y.showHistory(); return; }
    if (!st.ytKey) { setStatus('ค้นหาต้องใช้กุญแจ YouTube ก่อน', true); showNoKey(true); return; }
    const ck = q.toLowerCase(), cache = readCache(), hit = cache[ck];
    if (hit && Array.isArray(hit.items)) {
      searchGen++;
      setList('search', hit.items);
      setStatus('ผลค้นหา "' + q + '" ' + hit.items.length + ' คลิป (ค้นไว้แล้ว ไม่เสียโควตา)');
      return;
    }
    if (inflight === ck) return;            // คำเดิมกำลังค้นอยู่ (กดซ้ำ) ไม่เสียโควตาซ้ำ
    const gen = ++searchGen;
    inflight = ck;
    setStatus('กำลังค้นหา "' + q + '" …');
    try {
      const s = await api('search', {
        part: 'snippet', type: 'video', maxResults: 20, q,
        regionCode: 'TH', relevanceLanguage: 'th',
        videoEmbeddable: 'true', videoSyndicated: 'true'
      });
      countSearch();
      if (gen !== searchGen) return;
      const found = (s.items || []).filter(it => it.id && validId(it.id.videoId));
      const det = {};
      if (found.length) {
        try {   // ความยาวคลิป (1 หน่วย) ไม่ได้ก็ยังเล่นได้
          const v = await api('videos', { part: 'contentDetails', id: found.map(it => it.id.videoId).join(',') });
          (v.items || []).forEach(x => { det[x.id] = x.contentDetails || {}; });
        } catch (e) { /* ไม่เป็นไร */ }
      }
      const items = found.map(it => {
        const sn = it.snippet || {}, live = sn.liveBroadcastContent, id = it.id.videoId;
        return clean({ id, t: decode(sn.title), c: decode(sn.channelTitle),
          d: live === 'live' ? 'สด' : live === 'upcoming' ? 'ยังไม่เริ่ม' : isoDur(det[id] && det[id].duration) });
      });
      const c2 = readCache();
      c2[ck] = { at: Date.now(), items };
      writeCache(c2);
      if (gen !== searchGen) return;
      setList('search', items);
      setStatus(items.length ? 'ผลค้นหา "' + q + '" ' + items.length + ' คลิป · ' + Y.quotaText() : 'ไม่พบคลิปที่เล่นในแอปได้ ลองคำอื่น');
    } catch (e) {
      if (gen === searchGen) setStatus(e.message, true);
    } finally {
      if (inflight === ck) inflight = '';
    }
  };

  /* ---------- รายการ (ผลค้นหา / ดูล่าสุด) ---------- */
  function setList(kind, items) { listKind = kind; list = (items || []).filter(v => v && validId(v.id)).map(clean); renderList(); }
  function renderList() {
    $('#yt-list').innerHTML = list.map((v, i) =>
      `<button type="button" class="yt-item${current && current.id === v.id ? ' on' : ''}" data-i="${i}">` +
      `<span class="yt-th"><img src="${CS.esc(thumb(v.id))}" alt="" loading="lazy" decoding="async">` +
      (v.d ? `<span class="yt-dur">${CS.esc(v.d)}</span>` : '') + '</span>' +
      `<span class="yt-meta"><span class="yt-t">${CS.esc(v.t || 'YouTube')}</span><span class="yt-c">${CS.esc(v.c)}</span></span></button>`
    ).join('');
  }
  function setStatus(text, warn) { const el = $('#yt-status'); el.textContent = text || ''; el.classList.toggle('warn', !!warn); }
  function showNoKey(on) { $('#yt-nokey').hidden = !on; }

  function remember(v) {
    const h = (Array.isArray(st.ytHistory) ? st.ytHistory : []).filter(x => x && x.id !== v.id);
    h.unshift(Object.assign(clean(v), { at: Date.now() }));
    st.ytHistory = h.slice(0, HISTORY_MAX);
    CS.save();
    renderChips();
    // ไม่ต้องตั้งรายการใหม่: รายการที่เล่นต่ออยู่ต้องคงลำดับเดิม ไม่งั้นเล่นวนกลับคลิปก่อนหน้า
  }
  function pruneOld() {
    const h = Array.isArray(st.ytHistory) ? st.ytHistory : [];
    const keep = h.filter(fresh);
    let changed = keep.length !== h.length;
    st.ytHistory = keep;
    if (st.ytLast && !fresh(st.ytLast)) { st.ytLast = null; changed = true; }
    if (changed) { CS.save(); renderChips(); }
    writeCache(readCache());                 // ผลค้นหาที่หมดอายุลบออกจากเครื่องจริง
  }
  Y.showHistory = function () {
    searchGen++;
    pruneOld();
    const h = st.ytHistory;
    setList('history', h);
    if (h.length) setStatus('ดูล่าสุด ' + h.length + ' คลิป');
    else setStatus(st.ytKey ? 'พิมพ์ชื่อคลิป เพลง หรือช่อง แล้วกดค้นหา' : '');
    showNoKey(!st.ytKey);
  };

  /* ---------- ตัวเล่น ---------- */
  function ensurePlayer() {
    if (readyP) return readyP;
    const gen = playerGen;
    readyP = new Promise((resolve, reject) => {
      const fail = err => { if (gen === playerGen) readyP = null; reject(err); };
      const create = () => {
        if (gen !== playerGen) { reject(new Error('reset')); return; }   // ระหว่างรอสคริปต์ ผู้ใช้กดล็อกอิน (ตัวเล่นถูกปิดไปแล้ว)
        const vars = { playsinline: 1, rel: 0, iv_load_policy: 3, fs: 1 };
        if (/^https?:$/.test(location.protocol)) vars.origin = location.origin;
        try {
          player = new window.YT.Player('yt-player', {
            width: '100%', height: '100%', playerVars: vars,
            events: { onReady: () => resolve(player), onStateChange: onState, onError: onError, onAutoplayBlocked: onBlocked }
          });
        } catch (e) { fail(e); }
      };
      if (window.YT && window.YT.Player) { create(); return; }
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); create(); };
      const s = document.createElement('script');
      s.src = IFRAME_API; s.async = true;
      s.onerror = () => { s.remove(); fail(new Error('load')); };
      document.head.appendChild(s);
    });
    return readyP;
  }
  // รอตัวเล่นไม่เกิน READY_MS (ถ้าช้ากว่า ให้แตะใหม่ ตัวเล่นที่กำลังโหลดยังใช้ต่อได้ ไม่สร้างซ้ำ)
  function waitPlayer() {
    const p = ensurePlayer();
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), READY_MS))]);
  }

  Y.play = async function (v, opts) {
    if (!v || !validId(v.id)) return;
    opts = opts || {};
    current = clean(v);
    const start = Math.max(0, Math.floor(opts.start || 0));
    st.ytLast = Object.assign(clean(v), { pos: start, at: Date.now() });
    CS.save();
    remember(current);
    renderList();
    renderChips();
    showErr(null);
    showIdle(false);
    showHint(false);
    const gen = playerGen;
    try { await waitPlayer(); }
    catch (e) {
      if (gen !== playerGen) return;                        // ระหว่างรอ ตัวเล่นถูกปิดเพื่อล็อกอิน หน้าจอแสดง ดูต่อ อยู่แล้ว
      showIdle(true, 'โหลดตัวเล่น YouTube ไม่ได้ ตรวจการเชื่อมต่ออินเทอร์เน็ต แล้วแตะคลิปอีกครั้ง');
      return;
    }
    if (gen !== playerGen) return;                          // ระหว่างรอ ตัวเล่นถูกปิดเพื่อล็อกอิน
    if (!current || current.id !== v.id) return;           // ระหว่างรอ ผู้ใช้เลือกคลิปอื่นไปแล้ว
    autoPaused = false;
    try { player.loadVideoById({ videoId: current.id, startSeconds: start }); }
    catch (e) { showErr('เล่นคลิปนี้ไม่ได้', current.id); return; }
    clearTimeout(hintTimer);
    // มือถือบางเครื่องไม่ยอมเริ่มเล่นเอง: บอกให้แตะที่วิดีโอ (ข้อความนี้แตะทะลุได้)
    hintTimer = setTimeout(() => { if (state !== 1 && state !== 3) showHint(true); }, 2500);
  };

  Y.isPlaying = () => state === 1 || state === 3;

  /* ---------- หน้าค้นหาคลิป ---------- */
  Y.open = function () {
    if (listKind === 'history') Y.showHistory();
    CS.app.openSheet($('#sheet-yt'));
    // ยังไม่มีอะไรให้เลือก: ให้พิมพ์ได้ทันที
    if (!list.length && st.ytKey) { try { $('#yt-q').focus(); } catch (e) { /* ไม่เป็นไร */ } }
  };
  Y.openRecent = function () { Y.showHistory(); CS.app.openSheet($('#sheet-yt')); };
  function pick(v, from) {
    autoPaused = false;                      // เลือกคลิปใหม่ ไม่ต้องเล่นคลิปเก่าต่อ
    queue = (from || list).slice();
    CS.app.closeSheet();
    Y.play(v);
  }
  function onBlocked() {
    if (covered()) return;                   // มองไม่เห็นอยู่แล้ว รอกลับมาเห็นค่อยว่ากัน
    clearTimeout(hintTimer);
    showHint(true);
  }

  // เหตุการณ์ของคลิปก่อนหน้าที่มาช้า (ตอนสลับคลิป) ไม่นับ
  function isCurrent() {
    if (!current) return false;
    try { const d = player.getVideoData(); return !d || !d.video_id || d.video_id === current.id; }
    catch (e) { return true; }
  }

  function onState(e) {
    state = e.data;
    const S = window.YT.PlayerState;
    if (state === S.PLAYING || state === S.BUFFERING) {
      showHint(false);
      if (covered()) reconcile();
    }
    if (state === S.PAUSED && isCurrent()) savePos();
    if (state === S.ENDED && isCurrent()) { savePos(0); playNext(); }
  }

  function onError(e) {
    const code = e && e.data;
    let why;
    if (code === 101 || code === 150) why = 'เจ้าของคลิปไม่อนุญาตให้เล่นนอกแอป YouTube';
    else if (code === 100) why = 'ไม่พบคลิปนี้ อาจถูกลบหรือตั้งเป็นส่วนตัวแล้ว';
    else if (code === 2) why = 'รหัสคลิปไม่ถูกต้อง';
    else if (code === 5) why = 'เครื่องนี้เล่นคลิปนี้ไม่ได้';
    else if (code === 153) why = 'YouTube ไม่ยอมเล่นเพราะไม่รู้ว่าเปิดจากเว็บไหน ต้องเปิดแอปผ่าน https://';
    else why = 'YouTube เล่นคลิปนี้ไม่ได้ (รหัส ' + code + ')';
    showErr(why, current && current.id);
  }

  function playNext() {
    if (!current) return;
    const i = queue.findIndex(v => v.id === current.id);
    if (i >= 0 && i < queue.length - 1) Y.play(queue[i + 1]);
  }

  function savePos(pos, now) {
    if (!st.ytLast || !current || st.ytLast.id !== current.id || !player) return;
    let p = pos;
    if (p == null) {
      if (!isCurrent()) return;
      if (state === 0) p = 0;                  // จบคลิปแล้ว: ดูต่อ = เริ่มใหม่ตั้งแต่ต้น
      else { try { p = Math.floor(player.getCurrentTime() || 0); } catch (e) { p = 0; } }
    }
    st.ytLast.pos = p;
    if (now) CS.saveNow(); else CS.save();
  }
  setInterval(() => { if (state === 1) savePos(); }, 10000);

  /* มองไม่เห็นวิดีโอ = หยุด (นโยบาย YouTube ไม่ให้เล่นโดยไม่เห็นภาพ) กลับมาเห็นแล้วเล่นต่อ
     หน้าค้นหา/ตั้งค่าเปิดทับ · สลับแอป/แท็บ · ล็อกจอ */
  function covered() {
    return sheetOpen || document.visibilityState === 'hidden';
  }
  function reconcile() {
    if (!player || !player.pauseVideo) return;
    if (covered()) {
      if (Y.isPlaying()) {
        player.pauseVideo();
        autoPaused = true;
      }
    } else if (autoPaused) {
      autoPaused = false;
      try { player.playVideo(); } catch (e) { /* ไม่เป็นไร */ }
    }
  }
  CS.on('sheet', open => { sheetOpen = !!open; reconcile(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') savePos(null, true);
    reconcile();
  });
  window.addEventListener('pagehide', () => savePos(null, true));

  /* ---------- ข้อความบนตัวเล่น ---------- */
  function showIdle(on, text) {
    $('#yt-idle').hidden = !on;
    if (!on) return;
    const last = st.ytLast && validId(st.ytLast.id) ? st.ytLast : null;
    $('#yt-idle-text').textContent = text || (last ? 'ดูต่อ: ' + (last.t || 'คลิปล่าสุด') : 'ค้นหาคลิปแล้วแตะเพื่อเล่น');
    $('#yt-resume').hidden = !!text || !last;
  }
  function showHint(on) { $('#yt-hint').hidden = !on; if (!on) clearTimeout(hintTimer); }
  function showErr(text, id) {
    $('#yt-err').hidden = !text;
    if (!text) return;
    showHint(false);
    $('#yt-err-text').textContent = text;
  }

  /* ---------- คลิปล่าสุดบนจอหลัก (แนวตั้ง: ชื่อ + แคปซูล · แนวนอน: รูปเรียงในขอบขวา) ---------- */
  const CHIPS_MAX = 8;
  let chipItems = [];
  function renderChips() {
    const h = (Array.isArray(st.ytHistory) ? st.ytHistory : []).filter(v => v && validId(v.id));
    chipItems = h.slice(0, CHIPS_MAX).map(clean);
    const cur = current ? current.id : (st.ytLast && st.ytLast.id);
    $('#chips').innerHTML = chipItems.map((v, i) =>
      `<button type="button" class="chip${v.id === cur ? ' on' : ''}" data-i="${i}" aria-label="${CS.esc(v.t || 'YouTube')}">` +
      `<img src="${CS.esc(thumb(v.id))}" alt="" loading="lazy" decoding="async"><span>${CS.esc(v.t || 'YouTube')}</span></button>`
    ).join('');
    const now = current || (st.ytLast && validId(st.ytLast.id) ? st.ytLast : null);
    $('#now-title').textContent = now ? (now.t || '') : '';
    if (CS.ui) CS.ui.clipChips();
  }

  /* ---------- กุญแจ YouTube (หน้าตั้งค่า) ---------- */
  function keyStatus(text, kind) {
    const el = $('#yt-key-status');
    const k = st.ytKey;
    el.textContent = text || (k ? 'มีกุญแจแล้ว (ลงท้าย …' + k.slice(-4) + ') · ' + Y.quotaText() : 'ยังไม่มีกุญแจ — ค้นหาคลิปไม่ได้ (เล่นจากรายการล่าสุดได้)');
    el.classList.toggle('warn', kind === 'warn');
    el.classList.toggle('ok', kind === 'ok');
    $('#yt-key-del').hidden = !k;
  }
  Y.saveKey = async function () {
    const inp = $('#yt-key');
    const k = String(inp.value || '').replace(/\s+/g, '');
    if (!k) { keyStatus('วางกุญแจ YouTube ในช่องก่อน', 'warn'); return; }
    if (!/^[A-Za-z0-9_-]{30,60}$/.test(k)) { keyStatus('รูปแบบกุญแจไม่ถูก กุญแจ YouTube ยาวประมาณ 39 ตัว ขึ้นต้นด้วย AIza', 'warn'); return; }
    keyStatus('กำลังทดสอบกุญแจ …');
    try {
      await api('videos', { part: 'id', id: 'jNQXAC9IVRw' }, k);      // 1 หน่วย
    } catch (e) {
      if (e.reason !== 'quota') { keyStatus(e.message, 'warn'); return; }   // โควตาหมด = กุญแจใช้ได้ แค่ค้นวันนี้ไม่ได้แล้ว
    }
    st.ytKey = k;
    CS.saveNow();
    inp.value = '';
    keyStatus('กุญแจใช้ได้ บันทึกในเครื่องนี้แล้ว · ' + Y.quotaText(), 'ok');
    CS.toast('ใส่กุญแจ YouTube แล้ว ค้นหาคลิปได้เลย', 'ok', 3500);
    if (listKind === 'history') Y.showHistory();
  };
  Y.clearKey = function () {
    st.ytKey = '';
    CS.saveNow();
    keyStatus();
    if (listKind === 'history') Y.showHistory();
    CS.toast('ลบกุญแจ YouTube ออกจากเครื่องนี้แล้ว', 'info', 3000);
  };
  Y.refreshSettings = () => keyStatus();
  Y.statusText = () => (st.ytKey ? 'มีกุญแจแล้ว · ' + Y.quotaText() : 'ยังไม่มีกุญแจ (ค้นหาไม่ได้ เล่นจากรายการล่าสุดได้)');

  /* ---------- ล็อกอินบัญชี YouTube แบบ Safari ปกติ (ผู้ใช้ 10 ธ.ค.: "ทำให้สามารถล็อคอินได้เหมือน Safari ปกติ") ----------
     ปุ่ม บัญชี (จอหลัก) และ ล็อกอิน YouTube (ตั้งค่า) เปิดหน้าล็อกอินของ Google ในแท็บ Safari ใหม่ (target=_blank)
     Safari ใช้คุกกี้ชุดเดียวกันทุกแท็บ: ล็อกอิน youtube.com ที่ไหนใน Safari ก็ใช้ได้กับ CarScreen
     ตัวเล่นที่ฝัง (youtube.com ในเว็บเรา) อ่านคุกกี้ได้เมื่อผู้ใช้ปิด "ป้องกันการติดตามข้ามไซต์" เท่านั้น
     ตัวเล่นที่โหลดไว้ก่อนล็อกอินยังไม่รู้ จึงปิดตัวเล่นเดิม คลิปถัดไปสร้างตัวเล่นใหม่ (จำจุดที่ดูไว้ให้กด ดูต่อ)
     ไม่ส่งอีเมลผู้ใช้ในลิงก์ ผู้ใช้เลือกบัญชีและพิมพ์รหัสผ่านเองในหน้าของ Google */
  function resetPlayer() {
    if (!player && !readyP) return;
    if (player && typeof player.getCurrentTime === 'function') savePos(null, true);   // ตัวเล่นยังไม่พร้อม: เก็บจุดเดิมไว้ ไม่บันทึก 0 ทับ
    try { if (player && player.destroy) player.destroy(); } catch (e) { /* ไม่เป็นไร */ }
    playerGen++;
    player = null; readyP = null; state = -1; autoPaused = false;
    const old = document.getElementById('yt-player');
    if (!old || old.tagName !== 'DIV') {
      if (old) old.remove();
      const d = document.createElement('div');
      d.id = 'yt-player';
      const box = $('#vid');
      box.insertBefore(d, box.firstChild);
    }
    showErr(null);
    showHint(false);
    showIdle(true);
  }
  function loginClick() { resetPlayer(); }   // ลิงก์เปิดหน้าล็อกอินเอง (target=_blank)
  /* ---------- เริ่มทำงาน ---------- */
  Y.init = function () {
    if (typeof st.ytKey !== 'string') st.ytKey = '';
    $('#yt-site-rule').textContent = siteRule();
    $('#yt-form').addEventListener('submit', e => {
      e.preventDefault();
      const inp = $('#yt-q');
      inp.blur();
      Y.search(inp.value);
    });
    $('#yt-key-form').addEventListener('submit', e => { e.preventDefault(); $('#yt-key').blur(); Y.saveKey(); });
    CS.$$('.yt-login-link').forEach(a => a.addEventListener('click', loginClick));
    $('#chips').addEventListener('click', e => {
      const b = e.target.closest('.chip');
      if (b) pick(chipItems[+b.dataset.i], chipItems);
    });
    $('#yt-list').addEventListener('click', e => {
      const b = e.target.closest('.yt-item');
      if (b) pick(list[+b.dataset.i]);
    });
    $('#yt-resume').addEventListener('click', () => { const l = st.ytLast; if (l) Y.play(l, { start: l.pos > 5 ? l.pos - 3 : 0 }); });
    keyStatus();
    Y.showHistory();                         // ลบข้อมูลคลิปที่เก่ากว่า 30 วัน + ผลค้นหาที่หมดอายุ ด้วย
    showIdle(true);
    renderChips();
  };
})();
