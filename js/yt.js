/*
 * CarScreen — YouTube เล่นในแอป (ตั้งแต่รุ่น 1.2.0 แทนปุ่มเปิดแอปในมือถือ)
 * ผู้ใช้เลือก 10 ธ.ค. 2026: "เมื่อกดเลือกแอปแล้วก็เล่นในโปรแกรมเราเลย" + "เอาแค่ YouTube พอ" (ใช้ iPhone)
 *
 * เล่นคลิป: YouTube IFrame Player API (ตัวเล่นทางการ ฟรี ไม่ต้องใช้กุญแจ)
 *           https://developers.google.com/youtube/iframe_api_reference
 * ค้นหา:    YouTube Data API v3 search.list ค้นได้ฟรีประมาณ 100 ครั้งต่อวัน
 *           https://developers.google.com/youtube/v3/determine_quota_cost
 *           ต้องใช้กุญแจ (API key) ที่ผู้ใช้สร้างเองในบัญชี Google — เก็บในเครื่องนี้เท่านั้น ไม่อยู่ในไฟล์บนเว็บ
 *           ค้นเฉพาะคลิปที่เจ้าของให้เล่นนอก YouTube ได้ (videoEmbeddable + videoSyndicated)
 *           โควตารีเซ็ตเที่ยงคืนเวลาแปซิฟิก (บ่าย 2–3 โมงเวลาไทย)
 * มือถือ:   เบราว์เซอร์มือถือ (โดยเฉพาะ iPhone) อาจไม่ยอมให้สคริปต์เริ่มเล่นพร้อมเสียง ต้องแตะที่วิดีโอเองครั้งแรก
 *           จึงเลือกคลิปแรกแล้วขยายจอ YouTube ขึ้นเป็นจอหลักให้แตะได้ เล่นติดแล้วคืนจอเดิมให้เอง (แผนที่หลัก + YouTube จอเล็ก)
 *           ถ้าเบราว์เซอร์ไม่ยอมเล่นต่อเองภายหลัง (onAutoplayBlocked) ทำแบบเดียวกันอีกครั้ง
 * ข้อกำหนด YouTube: ไม่มีอะไรทับตัวเล่น (จอเล็กใช้แถบจับแยก), ตัวเล่นไม่เล็กกว่า 200×200, ไม่เล่นตอนมองไม่เห็น,
 *           ข้อมูลจาก API เก็บไม่เกิน 30 วัน (ผลค้นหา 6 ชั่วโมง, รายการล่าสุด 30 วัน)
 * หน้าตา:   จอ YouTube มีแค่ตัวเล่น ช่องค้นหาและรายการอยู่ในหน้าค้นหาคลิป (แบบเดียวกับค้นหาสถานที่)
 *           เพราะหน้าจอมือถือแนวนอนเตี้ย จอเล็กของแผนที่จะทับรายการถ้าวางไว้ข้างตัวเล่น
 * มองไม่เห็นวิดีโอ (ซ่อนจอ YouTube, เปิดหน้าค้นหา/ตั้งค่าทับ, ออกจากแอป): หยุดคลิป กลับมาเห็นแล้วเล่นต่อ
 *
 * ชื่อภายในของจอนี้ยังเป็น "apps" (layout, state.main) เพื่อไม่ให้ค่าที่ผู้ใช้บันทึกไว้เพี้ยน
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
  let handedOff = false;                     // ส่งคลิปไปเล่นในแอป YouTube แล้ว: ตัวเล่นในแอปนี้ห้ามเล่นต่อเอง/ห้ามบันทึกเวลาทับ
  let playSeq = 0;                           // คำสั่งเล่นล่าสุด (คำสั่งที่ค้างรอโหลดจากก่อนส่งไปแอป YouTube ถูกยกเลิก)
  let playerGen = 0;                         // เพิ่มทุกครั้งที่ปิดตัวเล่นเดิม (ตัวเล่นที่โหลดค้างจากรอบก่อนไม่ถูกสร้าง)
  let current = null;                        // คลิปที่เลือกอยู่ {id, t, c, d}
  let list = [], listKind = 'history';
  let queue = [];                            // ลำดับเล่นต่อ = รายการตอนที่ผู้ใช้แตะเลือก (หน้ารายการเปลี่ยนก็ไม่กระทบ)
  let autoPaused = false, hintTimer = null, sheetOpen = false;
  let searchGen = 0, inflight = '';          // ผลค้นหาที่มาช้ากว่าคำค้นใหม่ ไม่เอามาแสดง
  let unlocked = false;                      // เคยเล่นติดแล้วในรอบนี้ (คลิปต่อไปเริ่มเองได้)
  let restoreTo = null;                      // จอที่จะคืนให้หลังเล่นติด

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
    // ไม่ต้องตั้งรายการใหม่: รายการที่เล่นต่ออยู่ต้องคงลำดับเดิม ไม่งั้นเล่นวนกลับคลิปก่อนหน้า
  }
  function pruneOld() {
    const h = Array.isArray(st.ytHistory) ? st.ytHistory : [];
    const keep = h.filter(fresh);
    let changed = keep.length !== h.length;
    st.ytHistory = keep;
    if (st.ytLast && !fresh(st.ytLast)) { st.ytLast = null; changed = true; }
    if (changed) CS.save();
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
    handedOff = false;
    const seq = ++playSeq;
    current = clean(v);
    const start = Math.max(0, Math.floor(opts.start || 0));
    st.ytLast = Object.assign(clean(v), { pos: start, at: Date.now() });
    CS.save();
    remember(current);
    renderList();
    syncAppBtn();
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
    if (seq !== playSeq) return;                            // ระหว่างรอ ผู้ใช้ส่งคลิปไปแอป YouTube แล้ว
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
  // จอ YouTube ซ่อน/เล็ก: ขยายเป็นจอหลักให้แตะเล่นได้ เล่นติดแล้วคืนเป็นแผนที่หลัก
  function bringUp(always) {
    const role = CS.layout.role('apps');
    if (role === 'hidden' || (role === 'small' && (always || !unlocked))) {
      restoreTo = st.mode === 'pip' && st.main === 'map' ? { mode: 'pip', main: 'map' } : null;
      CS.layout.setMode('pip-apps');
    }
  }
  function pick(v) {
    autoPaused = false;                      // เลือกคลิปใหม่ ไม่ต้องเล่นคลิปเก่าต่อ
    restoreTo = null;
    queue = list.slice();
    CS.app.closeSheet();
    if (st.ytPlayIn === 'app') { Y.openInApp(v, 0); return; }   // ตั้งให้เล่นในแอป YouTube (Premium ไม่มีโฆษณา)
    bringUp(false);
    Y.play(v);
  }
  function onBlocked() {
    unlocked = false;
    if (covered()) return;                   // มองไม่เห็นอยู่แล้ว รอกลับมาเห็นค่อยว่ากัน
    bringUp(true);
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
    if (state === S.PLAYING && handedOff && document.visibilityState === 'visible') handedOff = false;   // ผู้ใช้กดเล่นที่วิดีโอเอง
    if (state === S.PLAYING || state === S.BUFFERING) {
      showHint(false);
      if (covered() || handedOff) reconcile();
    }
    if (state === S.PLAYING) {
      unlocked = true;
      if (restoreTo) {
        const r = restoreTo; restoreTo = null;
        setTimeout(() => {
          if (st.mode !== 'pip' || st.main !== 'apps') return;     // ผู้ใช้เปลี่ยนจอเองแล้ว ไม่ยุ่ง
          st.mode = r.mode; st.main = r.main; st.small.hidden = false;
          CS.save(); CS.layout.apply();
          CS.toast('คลิปเล่นต่อในจอ YouTube เล็ก · แตะสองครั้งที่แถบจอเล็กเพื่อขยาย', 'info', 3500);
        }, 1500);
      }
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
    if (handedOff && pos == null) return;    // เวลาที่ส่งให้แอป YouTube คือค่าล่าสุด ไม่เอาเวลาตัวเล่นเก่ามาทับ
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
     ซ่อนจอ YouTube (จอเดียวแผนที่ / ✕ จอเล็ก) · หน้าค้นหา/ตั้งค่าเปิดทับ · ออกจากแอป/ล็อกจอ */
  function covered() {
    return !CS.layout.isVisible('apps') || sheetOpen || document.visibilityState === 'hidden';
  }
  function reconcile() {
    if (!player || !player.pauseVideo) return;
    if (handedOff) {                         // คลิปเล่นอยู่ในแอป YouTube: ตัวเล่นนี้หยุดเฉย ๆ ไม่จำไว้เล่นต่อ
      autoPaused = false;
      if (Y.isPlaying() && document.visibilityState === 'hidden') { try { player.pauseVideo(); } catch (e) { /* ไม่เป็นไร */ } }
      return;
    }
    if (covered()) {
      if (Y.isPlaying()) {
        player.pauseVideo();
        if (!autoPaused && !CS.layout.isVisible('apps')) CS.toast('YouTube หยุดชั่วคราวระหว่างซ่อนจอ YouTube', 'info', 2500);
        autoPaused = true;
      }
    } else if (autoPaused) {
      autoPaused = false;
      try { player.playVideo(); } catch (e) { /* ไม่เป็นไร */ }
    }
  }
  CS.on('layout', reconcile);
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
    const a = $('#yt-err-open');
    a.hidden = !id;
    if (id) a.href = watchUrl(id);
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

  /* ---------- เปิดในแอป YouTube (1.2.2, ผู้ใช้ 10 ธ.ค.: "ทำปุ่มเลย" + "ล็อคอินแล้วแก้ไขไม่ให้มีโฆษณาด้วย") ----------
     แอปบนหน้าจอโฮม iPhone ไม่ให้ตัวเล่นที่ฝังใช้การล็อกอิน (ทำเหมือนเปิด "ป้องกันการติดตามข้ามไซต์" ตลอด
     Apple Developer Forums 125109, 700143) จึงตัดโฆษณาในตัวเล่นนี้ไม่ได้ และห้ามบล็อกโฆษณาเอง (ข้อกำหนด YouTube)
     ทางที่ไม่มีโฆษณาจริง = เล่นในแอป YouTube ที่ล็อกอิน Premium · iPhone เปิดด้วย youtube:// (แอปเว็บบนหน้าจอโฮม
     เปิดลิงก์ https ในหน้าต่างของตัวเอง ไม่ส่งต่อให้แอป YouTube) · เครื่องอื่นเปิดลิงก์ https ในแท็บใหม่
     หยุดตัวเล่นในแอปนี้ก่อน และไม่ให้เล่นต่อเองตอนกลับมา (เสียงจะซ้อนกับแอป YouTube/จอลอย) */
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const appLink = (id, t) => 'youtube://www.youtube.com/watch?v=' + encodeURIComponent(id) + (t ? '&t=' + t + 's' : '');
  const webLink = (id, t) => watchUrl(id) + (t ? '&t=' + t + 's' : '');
  let appTimer = null;
  function lastClip() { return st.ytLast && validId(st.ytLast.id) ? st.ytLast : current; }   // คลิปล่าสุดที่เลือก/ส่งไป
  function syncAppBtn() {
    const has = !!lastClip();
    CS.$$('.yt-app-btn').forEach(b => { b.hidden = !has; });
    if (CS.layout && CS.layout.fitTopbar) CS.layout.fitTopbar();
  }
  function syncPlayIn() { CS.$$('#seg-ytplay [data-ytplay]').forEach(b => b.classList.toggle('on', b.dataset.ytplay === st.ytPlayIn)); }
  // เวลาที่ดูถึงของคลิป v (ถ้าเป็นคลิปที่ตัวเล่นเปิดอยู่ อ่านจากตัวเล่น ไม่งั้นใช้ที่จำไว้)
  function posOf(v) {
    if (player && current && current.id === v.id && typeof player.getCurrentTime === 'function' && isCurrent()) {
      if (state === 0) return 0;
      try { return Math.floor(player.getCurrentTime() || 0); } catch (e) { return 0; }
    }
    return st.ytLast && st.ytLast.id === v.id ? (+st.ytLast.pos || 0) : 0;
  }
  Y.openInApp = function (v, pos) {
    v = v || lastClip();
    if (!v || !validId(v.id)) { CS.toast('ยังไม่มีคลิป ค้นหาคลิปก่อน', 'info', 3000); return; }
    const t = Math.max(0, Math.floor(pos == null ? posOf(v) : pos));
    if (player && Y.isPlaying()) { try { player.pauseVideo(); } catch (e) { /* ไม่เป็นไร */ } }
    autoPaused = false;
    handedOff = true;
    playSeq++;
    restoreTo = null;
    if (st.ytLast && st.ytLast.id === v.id) { st.ytLast.pos = t; st.ytLast.at = Date.now(); }
    else st.ytLast = Object.assign(clean(v), { pos: t, at: Date.now() });
    remember(v);
    CS.saveNow();
    if (!current || current.id !== v.id) showIdle(true);     // ตัวเล่นในแอปนี้ยังเป็นคลิปเก่า: ขึ้น ดูต่อ คลิปนี้แทน
    syncAppBtn();
    clearTimeout(appTimer);
    if (IOS) {
      location.href = appLink(v.id, t);
      appTimer = setTimeout(() => {           // ยังอยู่หน้านี้ = เปิดแอปไม่ได้ (ไม่ได้ติดตั้ง / ถูกถามแล้วยกเลิก)
        if (document.visibilityState === 'visible') CS.toast('ถ้าแอป YouTube ยังไม่เปิด: แตะ เปิด ถ้า iPhone ถาม หรือตรวจว่าติดตั้งแอป YouTube แล้ว แล้วแตะอีกครั้ง', 'info', 6000);
      }, 2500);
    } else {
      window.open(webLink(v.id, t), '_blank', 'noopener');
    }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearTimeout(appTimer); });

  /* ---------- ล็อกอินบัญชี YouTube (1.2.1, ผู้ใช้ 10 ธ.ค.: "ล็อคอินยูทูปในแอปเราสิ" ให้ Premium ไม่มีโฆษณา) ----------
     แอปบนหน้าจอโฮม iPhone (iOS 12.2+) เปิดลิงก์นอกแอปในหน้าต่างในแอป ที่ใช้คุกกี้ชุดเดียวกับแอป
     (แยกจาก Safari) จึงล็อกอินที่นี่ ไม่ใช่ใน Safari · ลิงก์ใช้ target=_blank: หน้าแอปเดิมคืนกลับเมื่อปิดหน้าต่างนั้น
     (ไม่ใส่ _blank แอปจะโหลดใหม่) ที่มา https://firt.dev/ios-12.2/ · เปิดแอปในแท็บ Safari = แท็บใหม่ คุกกี้ชุดเดียวกัน
     ตัวเล่นที่ฝัง (youtube.com ในเว็บเรา) อ่านคุกกี้ได้เมื่อผู้ใช้ปิด "ป้องกันการติดตามข้ามไซต์" เท่านั้น
     ตัวเล่นที่โหลดไว้ก่อนล็อกอินยังไม่รู้ จึงปิดตัวเล่นเดิม คลิปถัดไปสร้างตัวเล่นใหม่ (จำจุดที่ดูไว้ให้กด ดูต่อ)
     ไม่ส่งอีเมลผู้ใช้ในลิงก์ ผู้ใช้เลือกบัญชีและพิมพ์รหัสผ่านเองในหน้าของ Google */
  function resetPlayer() {
    if (!player && !readyP) return;
    if (player && typeof player.getCurrentTime === 'function') savePos(null, true);   // ตัวเล่นยังไม่พร้อม: เก็บจุดเดิมไว้ ไม่บันทึก 0 ทับ
    try { if (player && player.destroy) player.destroy(); } catch (e) { /* ไม่เป็นไร */ }
    playerGen++;
    player = null; readyP = null; state = -1; autoPaused = false; unlocked = false;
    const old = document.getElementById('yt-player');
    if (!old || old.tagName !== 'DIV') {
      if (old) old.remove();
      const d = document.createElement('div');
      d.id = 'yt-player';
      const box = $('.yt-player-box');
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
    $('#yt-login').addEventListener('click', loginClick);
    $('#yt-list').addEventListener('click', e => {
      const b = e.target.closest('.yt-item');
      if (b) pick(list[+b.dataset.i]);
    });
    $('#yt-resume').addEventListener('click', () => {
      const l = st.ytLast; if (!l) return;
      const start = l.pos > 5 ? l.pos - 3 : 0;
      if (st.ytPlayIn === 'app') Y.openInApp(l, start); else Y.play(l, { start });
    });
    // คลิปที่เจ้าของไม่ให้เล่นนอก YouTube: เปิดในแอป YouTube (iPhone ใช้ youtube:// ไม่งั้นลิงก์เปิดหน้าต่างเว็บในแอป)
    $('#yt-err-open').addEventListener('click', e => { e.preventDefault(); if (current) Y.openInApp(current, 0); });
    $('#seg-ytplay').addEventListener('click', e => {
      const b = e.target.closest('[data-ytplay]'); if (!b) return;
      st.ytPlayIn = b.dataset.ytplay; CS.saveNow(); syncPlayIn();
      CS.toast(st.ytPlayIn === 'app' ? 'แตะคลิปแล้วจะเปิดในแอป YouTube (Premium ไม่มีโฆษณา)' : 'แตะคลิปแล้วจะเล่นในแอปนี้', 'ok', 3000);
    });
    syncPlayIn();
    syncAppBtn();
    // แตะพื้นที่ว่างของจอ YouTube (แถบเหนือตัวเล่น) = เรียก/ซ่อนแถบควบคุม
    $('#apps-pane').addEventListener('click', e => {
      if (e.target.closest('.btn, a, .tap-layer, .small-ctl, .yt-player-box')) return;
      CS.layout.toggleBars();
    });
    keyStatus();
    Y.showHistory();                         // ลบข้อมูลคลิปที่เก่ากว่า 30 วัน + ผลค้นหาที่หมดอายุ ด้วย
    showIdle(true);
  };
})();
