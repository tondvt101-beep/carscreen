/*
 * CarScreen — เครื่องเล่นวิดีโอ
 * ตัวเล่น 2 แบบใช้ร่วมกันใน #video-pane:
 *   'video' = <video> สำหรับไฟล์ในเครื่องและลิงก์สตรีม (m3u8 ผ่าน hls.js หรือ HLS ในตัวของ Safari)
 *   'yt'    = YouTube IFrame Player API
 * ปุ่มก่อนหน้า/ถัดไปเลื่อนในรายการของแหล่งที่กำลังเล่น (ไฟล์ / ลิงก์สตรีม / ช่อง IPTV / YouTube)
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const video = CS.$('#video');
  const ytHost = CS.$('#yt-host');
  const bigPlay = CS.$('#big-play');
  const HLS_SRC = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.min.js';
  const YT_SRC = 'https://www.youtube.com/iframe_api';

  const P = CS.player = {};
  let engine = null;                 // 'video' | 'yt' | null
  let list = { kind: null, items: [], index: -1, playlistId: null, label: '' };
  let hls = null, isLive = false, curKey = null, loadToken = 0, expectSrc = null;
  let errorStreak = 0, pendingResume = null, lastSave = 0;
  let yt = null, ytReadyP = null, ytState = -1, ytVideoId = null, ytWant = null, ytHiddenPaused = false, ytTimer = null, ytAutoTimer = null;
  let ytJumpTo = null, ytIsLive = false, ytLastDur = 0;

  P.engine = () => engine;
  P.list = () => list;
  P.current = () => list.items[list.index] || null;

  /* ---------- สลับตัวเล่น (ซ่อน/แสดงด้วย hidden เท่านั้น ไม่ย้าย element) ---------- */
  function useEngine(e) {
    if (engine === e) return;
    if (engine === 'video') stopVideoEngine();
    if (engine === 'yt' && yt && yt.stopVideo) { try { yt.stopVideo(); } catch (err) { /* ไม่เป็นไร */ } }
    engine = e;
    video.hidden = e !== 'video';
    ytHost.hidden = e !== 'yt';
    clearInterval(ytTimer);
    if (e === 'yt') ytTimer = setInterval(tickYT, 1000);
    CS.layout.updateTapLayers();
  }

  function stopVideoEngine() {
    saveProgress(true);
    detachVideo();
  }

  /* หยุดและถอดแหล่งเดิมออกจาก <video> ก่อนโหลดรายการใหม่ (กันคลิปเก่าเล่นค้างใต้ชื่อใหม่) */
  function detachVideo() {
    if (hls) { try { hls.destroy(); } catch (err) { /* ไม่เป็นไร */ } hls = null; }
    expectSrc = null;
    try { video.pause(); } catch (err) { /* ไม่เป็นไร */ }
    if (video.hasAttribute('src')) {
      video.removeAttribute('src');
      try { video.load(); } catch (err) { /* ไม่เป็นไร */ }
    }
    if (video.dataset.blob) { URL.revokeObjectURL(video.dataset.blob); delete video.dataset.blob; }
  }

  /* ---------- เริ่มเล่นรายการ ---------- */
  P.playList = function (kind, items, index, opts) {
    opts = opts || {};
    if (engine === 'video') saveProgress(true);
    list = { kind, items: items.slice(), index: -1, playlistId: opts.playlistId || null, label: opts.label || '' };
    errorStreak = 0;
    loadItem(index || 0, opts.autoplay !== false);
  };
  P.appendItems = function (items) { list.items = list.items.concat(items); updateUI(); };

  function loadItem(i, autoplay) {
    if (i < 0 || i >= list.items.length) return;
    if (engine === 'video' && list.index >= 0) saveProgress(true);
    list.index = i;
    const item = list.items[i];
    hideBigPlay();
    CS.$('#video-empty').hidden = true;
    isLive = false; pendingResume = null;
    const token = ++loadToken;
    rememberCurrent(item);
    if (list.kind === 'yt') playYT(item, autoplay);
    else if (list.kind === 'file') playFile(item, autoplay, token);
    else playStream(item, autoplay, token);
    updateUI();
    CS.emit('item', { kind: list.kind, item, index: i });
  }

  function rememberCurrent(item) {
    if (list.kind === 'file') st.current = { kind: 'file', name: item.name, size: item.size };
    else if (list.kind === 'yt') st.current = { kind: 'yt', url: item.url };
    else if (list.kind === 'channel') st.current = { kind: 'channel', playlistId: list.playlistId, url: item.url, group: list.label || '' };
    else st.current = { kind: 'stream', url: item.url };
    CS.save();
  }

  /* ---------- ไฟล์ในเครื่อง ---------- */
  function playFile(item, autoplay, token) {
    useEngine('video');
    detachVideo();
    const url = URL.createObjectURL(item.file);
    video.dataset.blob = url;
    curKey = 'f:' + item.name + ':' + item.size;
    pendingResume = CS.getPos(curKey);
    expectSrc = url;
    video.loop = st.loop === 'one';
    video.src = url;
    startPlayback(autoplay, token);
  }

  /* ---------- ลิงก์สตรีม (m3u8 หรือไฟล์วิดีโอบนเว็บ) ---------- */
  function isHlsUrl(u) { return /\.m3u8(\?|#|$)/i.test(u) || /[?&]type=m3u8/i.test(u) || /\/hls\//i.test(u); }

  async function playStream(item, autoplay, token) {
    useEngine('video');
    detachVideo();
    const url = item.url;
    curKey = 's:' + url;
    pendingResume = CS.getPos(curKey);
    video.loop = st.loop === 'one';
    if (location.protocol === 'https:' && /^http:/i.test(url)) {
      failItem(reasonText('mixed'), false);
      return;
    }
    const nativeHls = !!video.canPlayType('application/vnd.apple.mpegurl');
    if (isHlsUrl(url) && !(nativeHls && CS.isAppleWebKit)) {
      try { await CS.loadScript(HLS_SRC); } catch (e) {
        if (!nativeHls) { failItem('โหลดตัวเล่น HLS (hls.js) ไม่ได้ ตรวจการเชื่อมต่ออินเทอร์เน็ต', false); return; }
      }
      if (token !== loadToken) return;
      if (window.Hls && window.Hls.isSupported()) { playWithHlsJs(url, autoplay, token); return; }
      if (!nativeHls) { failItem('เบราว์เซอร์นี้เล่นสตรีม HLS (m3u8) ไม่ได้', false); return; }
    }
    // Safari / HLS ในตัว / ไฟล์ mp4 บนเว็บ
    expectSrc = url;
    video.src = url;
    startPlayback(autoplay, token);
  }

  function playWithHlsJs(url, autoplay, token) {
    const Hls = window.Hls;
    const h = hls = new Hls({ enableWorker: true, backBufferLength: 30 });   // h = ตัวเล่นของรายการนี้เท่านั้น
    let mediaRecovered = false, handled = false;
    h.on(Hls.Events.LEVEL_LOADED, (ev, data) => { if (token === loadToken && data && data.details) isLive = !!data.details.live; });
    h.on(Hls.Events.ERROR, async (ev, data) => {
      if (!data || !data.fatal || handled || token !== loadToken) return;
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) { mediaRecovered = true; h.recoverMediaError(); return; }
      handled = true;
      if (data.details === 'manifestParsingError' && CS.library) {
        // อาจเป็นไฟล์รายชื่อช่อง (.m3u) ไม่ใช่สตรีม
        const ok = await CS.library.tryImportListUrl(url);
        if (token !== loadToken) return;          // ผู้ใช้เปลี่ยนช่องไปแล้ว: ไม่แตะตัวเล่นใหม่
        if (ok) return;
      }
      const target = (data.frag && data.frag.url) || (data.context && data.context.url) || url;
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        const code = data.response && data.response.code;
        let why = await diagnose(target);
        if (token !== loadToken) return;
        if (why === 'ok' && code) why = 'http' + code;
        failItem(reasonText(why), false);
      } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
        failItem('สตรีมนี้ใช้รูปแบบวิดีโอหรือ codec ที่เบราว์เซอร์เล่นไม่ได้', false);
      } else {
        failItem('เล่นสตรีมนี้ไม่ได้ (' + (data.details || 'ไม่ทราบสาเหตุ') + ')', false);
      }
      try { h.destroy(); } catch (e) { /* ไม่เป็นไร */ }
      if (hls === h) hls = null;
    });
    h.loadSource(url);
    h.attachMedia(video);
    expectSrc = null;   // hls.js ใช้ MediaSource (blob:) แทน
    startPlayback(autoplay, token);
  }

  /* ตรวจสาเหตุที่ลิงก์เล่นไม่ได้: CORS / http / เน็ต */
  async function diagnose(url) {
    if (location.protocol === 'https:' && /^http:/i.test(url)) return 'mixed';
    try {
      const r = await fetch(url, { mode: 'cors', cache: 'no-store' });
      return r.ok ? 'ok' : 'http' + r.status;
    } catch (e) {
      try { await fetch(url, { mode: 'no-cors', cache: 'no-store' }); return 'cors'; } catch (e2) { return navigator.onLine === false ? 'offline' : 'network'; }
    }
  }
  function reasonText(why) {
    if (why === 'mixed') return 'ลิงก์นี้เป็น http:// แต่แอปเปิดผ่าน https:// เบราว์เซอร์จึงบล็อกไว้ ต้องใช้ลิงก์ที่ขึ้นต้นด้วย https://';
    if (why === 'cors') return 'เซิร์ฟเวอร์ของลิงก์นี้ไม่อนุญาตให้เว็บแอปอื่นดึงวิดีโอ (ถูกบล็อก CORS) เว็บแอปจึงเล่นลิงก์นี้ไม่ได้ ลองหาลิงก์อื่นของช่องเดียวกัน';
    if (why === 'offline') return 'ไม่มีอินเทอร์เน็ต เล่นลิงก์สตรีมไม่ได้';
    if (why === 'network') return 'เชื่อมต่อเซิร์ฟเวอร์สตรีมไม่ได้ ลิงก์อาจผิดหรือเซิร์ฟเวอร์ปิดอยู่';
    if (why === 'http403' || why === 'http401') return 'เซิร์ฟเวอร์ไม่อนุญาตให้เปิด (รหัส ' + why.slice(4) + ') ลิงก์อาจหมดอายุหรือต้องเข้าสู่ระบบ';
    if (why === 'http404') return 'ไม่พบสตรีมที่ลิงก์นี้ (รหัส 404)';
    if (/^http\d+/.test(why)) return 'เซิร์ฟเวอร์ตอบกลับผิดพลาด (รหัส ' + why.slice(4) + ')';
    return 'เล่นลิงก์นี้ไม่ได้ อาจเป็นรูปแบบที่ไม่รองรับหรือมีการป้องกัน (DRM)';
  }

  function startPlayback(autoplay, token) {
    applyVolume();
    if (!autoplay) { showBigPlay('แตะเพื่อเล่นต่อ'); updateUI(); return; }
    const p = video.play();
    if (p && p.catch) p.catch(err => {
      if (token !== loadToken) return;
      if (err && err.name === 'NotAllowedError') showBigPlay('แตะเพื่อเล่น');
    });
  }

  /* ---------- เหตุการณ์ของ <video> ---------- */
  video.addEventListener('loadedmetadata', () => {
    if (engine !== 'video') return;
    if (!isFinite(video.duration) && list.kind !== 'file') isLive = true;
    const pr = pendingResume; pendingResume = null;
    if (pr && !isLive && isFinite(video.duration) && video.duration > 30 && pr.t > 5 && pr.t < video.duration - 10) {
      video.currentTime = pr.t;
      CS.toast('เล่นต่อจาก ' + CS.fmtTime(pr.t), 'info', 2500);
    }
    // ไฟล์ที่มีแต่เสียง = ภาพใช้ codec ที่เครื่องนี้ถอดรหัสไม่ได้
    if (list.kind === 'file') {
      setTimeout(() => {
        if (engine === 'video' && list.kind === 'file' && video.readyState >= 1 && video.videoWidth === 0 && !video.error) {
          failItem('ไฟล์ "' + (P.current() || {}).name + '" เล่นได้แต่เสียง ภาพใช้ codec ที่เครื่องนี้ถอดรหัสไม่ได้', true);
        }
      }, 1200);
    }
    updateUI();
  });
  video.addEventListener('playing', () => { errorStreak = 0; hideBigPlay(); updateUI(); });
  video.addEventListener('play', updateUI);
  video.addEventListener('pause', () => { saveProgress(true); updateUI(); });
  video.addEventListener('timeupdate', () => { if (engine === 'video') { updateTime(); saveProgress(false); } });
  video.addEventListener('ended', () => { if (engine === 'video') { saveProgress(true); P.next(true); } });
  video.addEventListener('error', () => {
    if (engine !== 'video' || hls || !list.kind) return;
    if (expectSrc && video.currentSrc && video.currentSrc !== expectSrc) return;   // error ของไฟล์เก่า
    const err = video.error;
    if (list.kind === 'file') { failItem(fileReason(P.current(), err), true); return; }
    const url = (P.current() || {}).url || '';
    const tk = loadToken;
    diagnose(url).then(why => {
      if (tk !== loadToken) return;
      if (why === 'ok') failItem(err && err.code === 4 ? 'เบราว์เซอร์นี้เล่นรูปแบบวิดีโอของลิงก์นี้ไม่ได้' : reasonText('x'), false);
      else failItem(reasonText(why), false);
    });
  });

  function fileReason(item, err) {
    const name = (item && item.name) || '';
    const ext = (name.split('.').pop() || '').toLowerCase();
    const head = 'ไฟล์ "' + name + '": ';
    switch (err && err.code) {
      case 1: return head + 'การโหลดถูกยกเลิก';
      case 2: return head + 'อ่านไฟล์ไม่ได้ ไฟล์อาจถูกย้าย ลบ หรือถอด USB/SD card ออกแล้ว';
      case 3: return head + 'ไฟล์เสียหาย หรือถอดรหัสภาพ/เสียงไม่ได้';
      default:
        if (ext === 'mkv') return head + 'เบราว์เซอร์นี้เล่น MKV ไฟล์นี้ไม่ได้ (codec ข้างในไม่รองรับ)';
        if (ext === 'mov') return head + 'เบราว์เซอร์นี้เล่น MOV ไฟล์นี้ไม่ได้ (codec ไม่รองรับ)';
        if (['avi', 'wmv', 'flv', 'rmvb', 'rm', 'vob', 'mpg', 'mpeg'].includes(ext)) return head + 'เบราว์เซอร์เล่นไฟล์ .' + ext + ' ไม่ได้';
        return head + 'เบราว์เซอร์นี้ไม่รองรับรูปแบบไฟล์หรือ codec นี้';
    }
  }

  /* เล่นไม่ได้: แจ้งเหตุผล แล้วข้ามไปรายการถัดไป (ไฟล์และ YouTube) */
  function failItem(reason, skip) {
    CS.toast(reason, 'err', 7000);
    updateUI();
    if (!skip) { showBigPlay('เล่นไม่ได้'); return; }
    errorStreak++;
    if (errorStreak >= list.items.length) {
      CS.toast('ทุกรายการในเพลย์ลิสต์นี้เล่นไม่ได้', 'err', 6000);
      errorStreak = 0;
      return;
    }
    const tk = loadToken;
    setTimeout(() => { if (tk === loadToken) P.next(true, true); }, 900);   // ผู้ใช้เลือกรายการใหม่ระหว่างรอ: ไม่ข้าม
  }

  /* ---------- จำจุดที่ดูค้างไว้ ---------- */
  function saveProgress(force) {
    const now = Date.now();
    if (!force && now - lastSave < 5000) return;
    lastSave = now;
    if (engine === 'video') {
      if (!curKey || isLive || !isFinite(video.duration) || video.duration < 30) return;
      CS.setPos(curKey, video.currentTime, video.duration);
    } else if (engine === 'yt' && yt && ytVideoId) {
      try {
        const d = yt.getDuration(), t = yt.getCurrentTime();
        if (d > 30 && !ytLiveNow()) CS.setPos('y:' + ytVideoId, t, d);   // ไลฟ์สดไม่จำจุดดูค้าง
      } catch (e) { /* ไม่เป็นไร */ }
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { saveProgress(true); CS.saveNow(); } });
  window.addEventListener('pagehide', () => { saveProgress(true); CS.saveNow(); });

  /* ---------- YouTube ---------- */
  function ensureYT() {
    if (ytReadyP) return ytReadyP;
    ytReadyP = new Promise((resolve, reject) => {
      const create = () => {
        const vars = { playsinline: 1, rel: 0, fs: 1, autoplay: 0, iv_load_policy: 3 };
        if (/^https?:$/.test(location.protocol)) vars.origin = location.origin;
        yt = new window.YT.Player('yt-player', {
          width: '100%', height: '100%', playerVars: vars,
          events: { onReady: () => resolve(yt), onStateChange: onYTState, onError: onYTError }
        });
      };
      if (window.YT && window.YT.Player) { create(); return; }
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); create(); };
      CS.loadScript(YT_SRC).catch(err => { ytReadyP = null; reject(err); });
    });
    return ytReadyP;
  }

  async function playYT(item, autoplay) {
    useEngine('yt');
    CS.$('#np-title').textContent = item.title || 'YouTube';
    try { await ensureYT(); } catch (e) { failItem('โหลด YouTube ไม่ได้ ตรวจการเชื่อมต่ออินเทอร์เน็ต', false); return; }
    if (P.current() !== item) return;
    applyVolume();
    ytWant = item;
    ytVideoId = null;
    ytIsLive = false; ytLastDur = 0;
    ytJumpTo = item.listId && item.videoId ? item.videoId : null;   // ลิงก์เพลย์ลิสต์ที่ระบุคลิปเริ่ม
    const start = item.start || 0;
    if (start) { item.start = 0; CS.save(); }   // t= ในลิงก์ใช้ครั้งแรกครั้งเดียว
    if (item.listId) {
      const args = { listType: 'playlist', list: item.listId, index: 0, startSeconds: item.videoId ? 0 : start };
      autoplay ? yt.loadPlaylist(args) : yt.cuePlaylist(args);
    } else {
      const saved = CS.getPos('y:' + item.videoId);
      const args = { videoId: item.videoId, startSeconds: start || (saved ? saved.t : 0) };
      autoplay ? yt.loadVideoById(args) : yt.cueVideoById(args);
      if (saved && !start) CS.toast('เล่นต่อจาก ' + CS.fmtTime(saved.t), 'info', 2500);
    }
    clearTimeout(ytAutoTimer);
    if (autoplay) {
      // เบราว์เซอร์บางตัวไม่ให้เล่นอัตโนมัติพร้อมเสียง: แสดงปุ่มใหญ่ให้แตะ
      ytAutoTimer = setTimeout(() => { if (engine === 'yt' && ytState !== 1 && ytState !== 3) showBigPlay('แตะเพื่อเล่น'); }, 3500);
    } else showBigPlay('แตะเพื่อเล่นต่อ');
  }

  function onYTState(e) {
    ytState = e.data;
    const S = window.YT.PlayerState;
    if (e.data === S.PLAYING || e.data === S.BUFFERING) {
      hideBigPlay();
      // จอวิดีโอถูกซ่อน (โหมดแผนที่อย่างเดียว): YouTube ต้องหยุด แม้คลิปเพิ่งเริ่มเล่น
      if (!CS.layout.isVisible('video')) { pauseYTHidden(); updateUI(); return; }
    }
    if (e.data === S.PLAYING) {
      errorStreak = 0;
      const data = yt.getVideoData ? yt.getVideoData() : {};
      // ลิงก์เพลย์ลิสต์ที่ระบุคลิปเริ่มต้น: กระโดดไปคลิปนั้นครั้งแรก (ครั้งเดียวต่อการเปิดลิงก์)
      if (ytJumpTo) {
        const want = ytJumpTo; ytJumpTo = null;
        const pl = yt.getPlaylist() || [];
        const idx = pl.indexOf(want);
        if (idx > 0 && yt.getPlaylistIndex() !== idx) { yt.playVideoAt(idx); return; }
      }
      if (data && data.video_id && data.video_id !== ytVideoId) {
        ytVideoId = data.video_id;
        onYTNewVideo(data);
      }
    }
    if (e.data === S.ENDED) { saveProgress(true); onYTEnded(); }
    if (e.data === S.PAUSED) saveProgress(true);
    updateUI();
  }

  function onYTNewVideo(data) {
    ytIsLive = !!(data && data.isLive); ytLastDur = 0;
    const item = P.current();
    if (item && !item.listId && data.title && item.title !== data.title) {
      item.title = data.title;
      if (CS.library) CS.library.updateYtTitle(item.url, data.title);
    }
    CS.$('#np-title').textContent = data.title || 'YouTube';
    // คลิปในเพลย์ลิสต์: เล่นต่อจากจุดเดิมถ้าเคยดูค้างไว้
    if (item && item.listId) {
      const saved = CS.getPos('y:' + data.video_id);
      try {
        if (saved && !ytLiveNow() && yt.getCurrentTime() < 3 && yt.getDuration() > 30) {
          yt.seekTo(saved.t, true);
          CS.toast('เล่นต่อจาก ' + CS.fmtTime(saved.t), 'info', 2500);
        }
      } catch (e) { /* ไม่เป็นไร */ }
    }
  }

  function ytPlaylistPos() {
    try {
      const pl = yt.getPlaylist();
      if (pl && pl.length) return { len: pl.length, idx: yt.getPlaylistIndex() };
    } catch (e) { /* ไม่เป็นไร */ }
    return null;
  }

  function onYTEnded() {
    const pp = ytPlaylistPos();
    if (st.loop === 'one') {
      if (pp) yt.playVideoAt(pp.idx); else { yt.seekTo(0, true); yt.playVideo(); }
      return;
    }
    if (pp && pp.idx < pp.len - 1) return;   // YouTube เล่นคลิปถัดไปในเพลย์ลิสต์เอง
    P.next(true);
  }

  function onYTError(e) {
    const code = e && e.data;
    let why;
    if (code === 101 || code === 150) why = 'คลิปนี้เล่นนอกแอป YouTube ไม่ได้ (เจ้าของปิดการฝัง หรือคลิปถูกจำกัด/ลบแล้ว รหัส ' + code + ') ข้ามไปคลิปถัดไป';
    else if (code === 100) why = 'ไม่พบคลิปนี้ อาจถูกลบหรือตั้งเป็นส่วนตัว ข้ามไปคลิปถัดไป';
    else if (code === 2) why = 'ลิงก์ YouTube ไม่ถูกต้อง';
    else if (code === 5) why = 'เครื่องนี้เล่นคลิปนี้ไม่ได้ (ข้อผิดพลาดของตัวเล่น)';
    else if (code === 153) why = 'YouTube ไม่ยอมเล่นเพราะไม่รู้ว่าเปิดจากเว็บไหน ต้องเปิดแอปผ่าน https://';
    else why = 'YouTube เล่นคลิปนี้ไม่ได้ (รหัส ' + code + ')';
    const pp = ytPlaylistPos();
    if (pp && pp.idx < pp.len - 1 && (code === 101 || code === 150 || code === 100 || code === 5)) {
      CS.toast(why, 'err', 6000);
      errorStreak++;
      const tk = loadToken;
      if (errorStreak < pp.len) { setTimeout(() => { if (tk === loadToken && engine === 'yt') yt.nextVideo(); }, 900); return; }
    }
    failItem(why, code !== 2 && code !== 153);
  }

  /* ไลฟ์สดของ YouTube: getDuration() คือเวลาที่ไลฟ์ผ่านไป (ยาวขึ้นเรื่อยๆ) ไม่ใช่ความยาวคลิป */
  function ytLiveNow() {
    if (ytIsLive) return true;
    try { const d = yt.getVideoData && yt.getVideoData(); if (d && d.isLive) ytIsLive = true; } catch (e) { /* ไม่เป็นไร */ }
    return ytIsLive;
  }
  function tickYT() {
    if (engine !== 'yt' || !yt || !yt.getCurrentTime) return;
    if (ytState === 1) {
      try {
        const d = yt.getDuration();
        if (ytLastDur && d > ytLastDur + 0.5) ytIsLive = true;
        ytLastDur = d;
      } catch (e) { /* ไม่เป็นไร */ }
    }
    updateTime();
    if (ytState === 1) saveProgress(false);
  }

  function pauseYTHidden() {
    if (engine === 'yt' && yt && yt.pauseVideo && (ytState === 1 || ytState === 3)) {
      yt.pauseVideo();
      if (!ytHiddenPaused) CS.toast('YouTube หยุดชั่วคราวระหว่างซ่อนจอวิดีโอ', 'info', 2500);
      ytHiddenPaused = true;
    }
  }

  /* ซ่อนจอวิดีโอ: ไฟล์และสตรีมเล่นเสียงต่อ ส่วน YouTube หยุดชั่วคราวตามนโยบาย YouTube */
  CS.on('layout', r => {
    if (r.video === 'hidden') pauseYTHidden();
    else if (ytHiddenPaused) {
      ytHiddenPaused = false;
      if (engine === 'yt' && yt && yt.playVideo) yt.playVideo();
    }
  });

  /* ---------- ปุ่มควบคุม ---------- */
  P.isPlaying = function () {
    if (engine === 'video') return !video.paused && !video.ended;
    if (engine === 'yt') return ytState === 1 || ytState === 3;
    return false;
  };
  P.play = function () {
    hideBigPlay();
    if (engine === 'video') {
      if (!video.currentSrc && !hls && list.index >= 0) { loadItem(list.index, true); return; }
      const p = video.play();
      if (p && p.catch) p.catch(err => { if (err && err.name === 'NotAllowedError') showBigPlay('แตะเพื่อเล่น'); });
    } else if (engine === 'yt' && yt) {
      ytHiddenPaused = false;
      if (!CS.layout.isVisible('video')) { CS.toast('YouTube เล่นได้เมื่อจอวิดีโอแสดงอยู่เท่านั้น', 'warn', 3000); return; }
      yt.playVideo();
    } else if (CS.library) {
      CS.library.open();
    }
  };
  P.pause = function () {
    if (engine === 'video') video.pause();
    else if (engine === 'yt' && yt) yt.pauseVideo();
  };
  P.toggle = () => (P.isPlaying() ? P.pause() : P.play());

  P.seekBy = function (s) {
    if (engine === 'video') {
      if (!isFinite(video.duration) && !(video.seekable && video.seekable.length)) return;
      let t = video.currentTime + s;
      if (video.seekable && video.seekable.length) {
        t = Math.max(video.seekable.start(0), Math.min(video.seekable.end(video.seekable.length - 1) - 0.5, t));
      }
      video.currentTime = Math.max(0, t);
    } else if (engine === 'yt' && yt) {
      yt.seekTo(Math.max(0, yt.getCurrentTime() + s), true);
    }
    updateTime();
  };

  P.next = function (auto, fromError) {
    if (!list.kind) return;
    if (!fromError) errorStreak = 0;
    if (engine === 'yt' && yt && !auto) {
      const pp = ytPlaylistPos();
      if (pp && pp.idx < pp.len - 1) { yt.nextVideo(); return; }
    }
    let i = list.index + 1;
    if (i >= list.items.length) {
      // กดปุ่มถัดไปเอง = วนกลับรายการแรก / จบเองอัตโนมัติ = วนเฉพาะเมื่อตั้ง "วนทั้งรายการ"
      if (st.loop === 'all' || !auto) i = 0;
      else { CS.toast('เล่นครบทุกรายการแล้ว', 'info', 3000); updateUI(); return; }
    }
    if (list.items.length === 1 && auto && st.loop !== 'all' && !fromError) { updateUI(); return; }
    loadItem(i, true);
  };
  P.prev = function () {
    if (!list.kind) return;
    errorStreak = 0;
    if (engine === 'yt' && yt) {
      const pp = ytPlaylistPos();
      if (pp && pp.idx > 0) { yt.previousVideo(); return; }
    }
    let i = list.index - 1;
    if (i < 0) i = list.items.length - 1;
    loadItem(i, true);
  };
  P.playIndex = i => loadItem(i, true);

  P.cycleLoop = function () {
    st.loop = st.loop === 'off' ? 'all' : st.loop === 'all' ? 'one' : 'off';
    video.loop = st.loop === 'one';
    CS.save(); updateUI();
    CS.toast({ off: 'วนซ้ำ: ปิด', all: 'วนซ้ำ: ทั้งรายการ', one: 'วนซ้ำ: คลิปเดียว' }[st.loop], 'info', 1800);
  };

  /* ---------- เสียง ---------- */
  function applyVolume() {
    try { video.volume = st.volume; } catch (e) { /* iOS อ่านอย่างเดียว */ }
    video.muted = !!st.muted;
    if (yt && yt.setVolume) {
      try { yt.setVolume(Math.round(st.volume * 100)); st.muted ? yt.mute() : yt.unMute(); } catch (e) { /* ไม่เป็นไร */ }
    }
    updateVolUI();
  }
  P.setVolume = function (v) {
    st.volume = Math.max(0, Math.min(1, v));
    if (st.volume > 0 && st.muted) st.muted = false;
    applyVolume(); CS.save();
  };
  P.toggleMute = function () { st.muted = !st.muted; applyVolume(); CS.save(); };
  P.volumeLocked = function () {
    // iOS ไม่ยอมให้เว็บตั้งระดับเสียง
    const old = video.volume;
    try { video.volume = old === 0.5 ? 0.4 : 0.5; } catch (e) { return true; }
    const locked = video.volume === old;
    try { video.volume = old; } catch (e) { /* ไม่เป็นไร */ }
    return locked;
  };
  function updateVolUI() {
    const off = st.muted || st.volume === 0;
    CS.$('#btn-vol use').setAttribute('href', off ? '#i-mute' : '#i-vol');
    const r = CS.$('#vol-range'); if (r) r.value = Math.round(st.volume * 100);
    const v = CS.$('#vol-val'); if (v) v.textContent = off ? 'ปิด' : Math.round(st.volume * 100);
    const m = CS.$('#btn-mute'); if (m) { m.classList.toggle('on', st.muted); m.querySelector('.lbl').textContent = st.muted ? 'เปิดเสียง' : 'ปิดเสียง'; }
  }

  /* ---------- ลอยนอกแอป (Picture-in-Picture ของเบราว์เซอร์) ---------- */
  P.pipSupported = function () {
    const std = !!(document.pictureInPictureEnabled && video.requestPictureInPicture && !video.disablePictureInPicture);
    const webkit = typeof video.webkitSetPresentationMode === 'function' &&
      (!video.webkitSupportsPresentationMode || video.webkitSupportsPresentationMode('picture-in-picture'));
    return std || webkit;
  };
  P.togglePip = async function () {
    if (engine !== 'video') return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (document.pictureInPictureEnabled && video.requestPictureInPicture) await video.requestPictureInPicture();
      else if (video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      }
    } catch (e) {
      CS.toast('เปิดแบบลอยนอกแอปไม่ได้: ให้เริ่มเล่นวิดีโอก่อนแล้วลองอีกครั้ง', 'warn', 4000);
    }
  };

  /* ---------- ปุ่มใหญ่ "แตะเพื่อเล่น" ---------- */
  function showBigPlay(text) {
    bigPlay.querySelector('span').textContent = text || 'แตะเพื่อเล่น';
    bigPlay.hidden = false;
  }
  function hideBigPlay() { bigPlay.hidden = true; clearTimeout(ytAutoTimer); }
  bigPlay.addEventListener('click', e => {
    e.stopPropagation();
    hideBigPlay();
    if (engine === 'video' && video.error && list.index >= 0) { loadItem(list.index, true); return; }
    P.play();
    if (engine === 'yt') {
      // ถ้ายังไม่เล่น ให้ผู้ใช้กดปุ่มเล่นของ YouTube เองได้ (ปุ่มใหญ่ถูกซ่อนแล้ว)
      setTimeout(() => { if (ytState !== 1 && ytState !== 3) CS.layout.showBars(); }, 1500);
    }
  });

  /* ---------- อัปเดตหน้าจอ ---------- */
  function updateTime() {
    let t = 0, d = 0;
    if (engine === 'video') { t = video.currentTime; d = video.duration; }
    else if (engine === 'yt' && yt && yt.getCurrentTime) { try { t = yt.getCurrentTime(); d = yt.getDuration(); } catch (e) { /* ไม่เป็นไร */ } }
    const live = engine === 'video' ? (isLive || (!isFinite(d) && d && list.kind !== 'file')) : (engine === 'yt' && ytState === 1 && (d === 0 || ytLiveNow()));
    CS.$('#np-time').textContent = live ? '● สด' : (d > 0 && isFinite(d) ? CS.fmtTime(t) + ' / ' + CS.fmtTime(d) : (t > 0 ? CS.fmtTime(t) : ''));
  }

  function updateUI() {
    const playing = P.isPlaying();
    const pb = CS.$('#btn-play');
    pb.querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
    pb.querySelector('.lbl').textContent = playing ? 'หยุด' : 'เล่น';
    const item = P.current();
    if (item && engine !== 'yt') CS.$('#np-title').textContent = item.name || item.title || item.url || '';
    if (!item) CS.$('#np-title').textContent = 'ยังไม่มีวิดีโอ';
    const lb = CS.$('#btn-loop');
    lb.classList.toggle('on', st.loop !== 'off');
    lb.querySelector('use').setAttribute('href', st.loop === 'one' ? '#i-loop1' : '#i-loop');
    lb.querySelector('.lbl').textContent = { off: 'วนซ้ำ: ปิด', all: 'วนทั้งหมด', one: 'วนคลิปเดียว' }[st.loop];
    // ปุ่มลอยนอกแอป: เฉพาะไฟล์และลิงก์สตรีม และเฉพาะเบราว์เซอร์ที่รองรับ
    CS.$('#btn-pip').hidden = !(engine === 'video' && list.kind && P.pipSupported());
    updateTime();
    CS.emit('player-ui', { playing, item, kind: list.kind });
  }
  P.updateUI = updateUI;

  /* กลับมาเล่นต่อหลังเปิดแอปใหม่ (ยังไม่เล่นจนกว่าจะแตะ) */
  P.restoreList = function (kind, items, index, opts) {
    P.playList(kind, items, index, Object.assign({}, opts, { autoplay: false }));
  };

  P.showEmpty = function (title, sub, actionsHtml) {
    const box = CS.$('#video-empty');
    box.querySelector('.pm-title').textContent = title;
    CS.$('#video-empty-sub').textContent = sub || '';
    if (actionsHtml) CS.$('#video-empty-actions').innerHTML = actionsHtml;
    box.hidden = false;
  };

  P.init = function () {
    video.hidden = true;
    applyVolume();
    updateUI();
    if (P.volumeLocked()) CS.$('#vol-note').hidden = false;
  };
})();
