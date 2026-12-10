/*
 * CarScreen — แผนที่ Google Maps + GPS + ความเร็ว + ค้นหาสถานที่ + เส้นทาง + โหมดกลางคืน
 * ใช้ API รุ่นปัจจุบัน (ไม่ใช่ Legacy):
 *   Maps JavaScript API (Map + mapId + colorScheme, AdvancedMarkerElement, TrafficLayer)
 *   Places API (New)   ผ่าน AutocompleteSuggestion / Place.fetchFields
 *   Routes API         ผ่าน google.maps.importLibrary('routes') → Route.computeRoutes
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const cfg = window.CARSCREEN_CONFIG || {};
  const M = CS.map = {};
  const pane = CS.$('#map-pane');
  const canvas = CS.$('#map-canvas');
  const msg = CS.$('#map-msg');

  let map = null, mapDiv = null, libs = {}, ready = false, failed = false, building = false;
  let carMarker = null, carEl = null, traffic = null, routeLines = [], destMarker = null;
  let dest = null, routeInfo = null;
  let pos = null, prevFix = null, lastHeading = null, lastFixAt = 0, watchId = null, gpsError = null;
  let role = 'small', isDark = null, lastIdleCenter = null, resizing = false;
  let sessionToken = null, searchSeq = 0, routeSeq = 0;

  const apiKey = () => String(cfg.GOOGLE_MAPS_API_KEY || '').trim();
  const hasKey = () => apiKey().length > 20 && !/YOUR|ใส่|xxxx/i.test(apiKey());
  const toLL = p => ({ lat: typeof p.lat === 'function' ? p.lat() : p.lat, lng: typeof p.lng === 'function' ? p.lng() : p.lng });

  /* ---------- ข้อความในกรอบแผนที่ ---------- */
  function showMsg(title, html) {
    msg.innerHTML = `<div class="pm-title">${CS.esc(title)}</div><div class="pm-sub">${html}</div>`;
    msg.hidden = false;
    pane.classList.add('no-map');
  }
  function hideMsg() { msg.hidden = true; pane.classList.remove('no-map'); }
  msg.addEventListener('click', () => CS.layout.showBars());

  function showNoKey() {
    showMsg('ยังไม่ได้ใส่ Google Maps API key',
      'เปิดไฟล์ <code>config.js</code> แล้วใส่ key ที่ <code>GOOGLE_MAPS_API_KEY</code><br>ดูวิธีสร้าง key ใน README.md ข้อ 1 · ส่วนวิดีโอใช้งานได้ตามปกติ');
  }
  function showKeyError() {
    failed = true;
    showMsg('Google Maps ไม่ยอมรับ API key นี้',
      `แก้ที่ไฟล์ <code>config.js</code> หรือหน้า Google Cloud Console (README ข้อ 1) สาเหตุที่พบบ่อย:
       <ul><li>key พิมพ์ผิด หรือถูกลบไปแล้ว</li>
       <li>ยังไม่ได้เปิด Maps JavaScript API ในโปรเจกต์</li>
       <li>โปรเจกต์ยังไม่ได้ผูก Billing (หรือ Demo Key หมดโควตาวันนี้)</li>
       <li>key จำกัดเว็บไซต์ไว้ แต่ยังไม่ได้เพิ่ม <code>${CS.esc(location.host || location.protocol)}</code></li></ul>
       ส่วนวิดีโอใช้งานได้ตามปกติ`);
  }

  /* ---------- โหลด Maps JavaScript API ---------- */
  function loadApi() {
    return new Promise((resolve, reject) => {
      window.__carscreenMapsReady = () => resolve();
      window.gm_authFailure = () => { showKeyError(); CS.emit('map-error', 'auth'); };
      const q = new URLSearchParams({
        key: apiKey(), v: 'weekly', language: 'th', region: 'TH', loading: 'async', callback: '__carscreenMapsReady'
      });
      const s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?' + q.toString();
      s.async = true;
      s.onerror = () => reject(new Error('net'));
      document.head.appendChild(s);
    });
  }

  M.init = async function () {
    bindUI();
    M.startGPS();
    setInterval(tick, 1000);
    if (!hasKey()) { showNoKey(); return; }
    showMsg('กำลังโหลดแผนที่…', '');
    try {
      await loadApi();
      libs.maps = await google.maps.importLibrary('maps');
      libs.marker = await google.maps.importLibrary('marker');
      libs.core = await google.maps.importLibrary('core');
    } catch (e) {
      showMsg('โหลดแผนที่ไม่ได้', 'ตรวจการเชื่อมต่ออินเทอร์เน็ต แล้วเปิดแอปใหม่ · ส่วนวิดีโอใช้งานได้ตามปกติ');
      return;
    }
    if (failed) return;
    await createMap();
    ready = true;
    if (!failed) hideMsg();
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(pane);
  };

  /* ---------- สร้างแผนที่ (สร้างใหม่เมื่อสลับกลางวัน/กลางคืน เพราะ colorScheme ตั้งได้ตอนสร้างเท่านั้น) ---------- */
  function wantDark() {
    if (st.night === 'night') return true;
    if (st.night === 'day') return false;
    const c = pos || (st.camera && { lat: st.camera.lat, lng: st.camera.lng }) || cfg.DEFAULT_CENTER || {};
    return CS.isNightAt(new Date(), c.lat, c.lng);
  }
  function camera() {
    if (map) { const c = map.getCenter(); if (c) return { center: toLL(c), zoom: map.getZoom() }; }
    if (st.camera) return { center: { lat: st.camera.lat, lng: st.camera.lng }, zoom: st.camera.zoom || 16 };
    return { center: pos || cfg.DEFAULT_CENTER || { lat: 13.7563, lng: 100.5018 }, zoom: cfg.DEFAULT_ZOOM || 16 };
  }

  async function createMap() {
    if (building) return;
    building = true;
    const dark = wantDark();
    const cam = camera();
    const CSch = (libs.core && libs.core.ColorScheme) || (google.maps.ColorScheme) || { DARK: 'DARK', LIGHT: 'LIGHT' };
    const div = document.createElement('div');
    div.className = 'gmap';
    canvas.appendChild(div);
    const m = new libs.maps.Map(div, {
      center: isFollowing() && pos ? pos : cam.center,
      zoom: cam.zoom,
      mapId: String(cfg.GOOGLE_MAP_ID || '').trim() || 'DEMO_MAP_ID',
      colorScheme: dark ? CSch.DARK : CSch.LIGHT,
      mapTypeId: st.mapType === 'hybrid' ? 'hybrid' : 'roadmap',
      disableDefaultUI: true,
      gestureHandling: 'greedy',
      clickableIcons: false,
      keyboardShortcuts: false
    });
    const old = map, oldDiv = mapDiv;
    map = m; mapDiv = div; isDark = dark;

    m.addListener('dragstart', () => { if (role !== 'small') setFollow(false); });
    m.addListener('click', () => CS.layout.showBars());
    m.addListener('idle', () => {
      if (resizing) return;
      const c = m.getCenter(); if (!c) return;
      lastIdleCenter = toLL(c);
      st.camera = { lat: lastIdleCenter.lat, lng: lastIdleCenter.lng, zoom: m.getZoom() };
      CS.save();
    });

    // ย้ายของเดิมมาอยู่บนแผนที่ใหม่
    // หมุดรถ: สร้างใหม่บนแผนที่ใหม่ (ทดสอบ 10 ธ.ค. 2026 Maps JS 3.67: ย้ายหมุดเดิมด้วย .map = แผนที่ใหม่ แล้วหมุดรถหาย)
    if (!carEl) makeCarElement();
    if (carMarker) { carMarker.map = null; carMarker = null; }
    if (pos) carMarker = new libs.marker.AdvancedMarkerElement({ map: m, position: pos, content: carEl, zIndex: 1000, title: 'ตำแหน่งรถ' });
    if (traffic) traffic.setMap(st.traffic ? m : null);
    else if (st.traffic) { traffic = new libs.maps.TrafficLayer(); traffic.setMap(m); }
    routeLines.forEach(l => l.setMap(m));
    if (destMarker) destMarker.map = m;

    if (old) {
      // รอให้แผนที่ใหม่วาดเสร็จก่อนค่อยเอาอันเก่าออก (ลดอาการกะพริบ)
      await new Promise(res => {
        const t = setTimeout(res, 2500);
        google.maps.event.addListenerOnce(m, 'tilesloaded', () => { clearTimeout(t); res(); });
      });
      google.maps.event.clearInstanceListeners(old);
      oldDiv.remove();
    }
    building = false;
    updateNightBtn();
  }

  function makeCarElement() {
    carEl = document.createElement('div');
    carEl.className = 'car-marker noheading';
    carEl.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="21" fill="rgba(77,163,255,.22)"/>
      <circle cx="24" cy="24" r="13" fill="#fff"/>
      <circle cx="24" cy="24" r="10.5" fill="#1a73e8"/>
      <path class="arrow" d="M24 13.5 30.5 30 24 26.4 17.5 30Z" fill="#fff"/></svg>`;
  }

  /* ---------- ติดตามรถ ---------- */
  function isFollowing() { return role === 'small' || !!st.follow; }   // จอเล็กติดตามรถเสมอ
  function setFollow(on) {
    st.follow = !!on;
    CS.save();
    updateFollowBtn();
    if (on && map && pos) map.panTo(pos);
    if (!on && role !== 'small') CS.toast('หยุดติดตามรถ กด "ติดตามรถ" เพื่อกลับมาตามรถ', 'info', 2500);
  }
  function updateFollowBtn() {
    const b = CS.$('#btn-follow');
    b.classList.toggle('on', !!st.follow);
    b.classList.toggle('attention', !st.follow);
  }

  /* เปลี่ยนขนาดกรอบแผนที่: จัดกึ่งกลางใหม่ทุกครั้ง (ตามรถ หรือจุดเดิมถ้าไม่ได้ติดตาม) */
  let resizeTimer = null, centerBefore = null;
  function onResize() {
    if (!map) return;
    if (!resizing) { resizing = true; centerBefore = lastIdleCenter; }
    clearTimeout(resizeTimer);
    const recenter = () => {
      if (!map) return;
      if (isFollowing() && pos) map.setCenter(pos);
      else if (centerBefore) map.setCenter(centerBefore);
    };
    recenter();
    resizeTimer = setTimeout(() => { recenter(); resizing = false; }, 350);
  }

  CS.on('layout', r => {
    const was = role;
    role = r.map;
    if (role === 'small' && was !== 'small' && map && pos) map.setCenter(pos);
    updateFollowBtn();
  });

  /* ---------- GPS ---------- */
  M.startGPS = function () {
    if (!('geolocation' in navigator)) { gpsError = 'เครื่องนี้ไม่มี GPS'; setSpeedText(null); return; }
    if (!window.isSecureContext) { gpsError = 'ต้องเปิดผ่าน HTTPS'; setSpeedText(null); return; }
    watchId = navigator.geolocation.watchPosition(onFix, onGpsError, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  };

  function onGpsError(err) {
    if (err.code === 1) {
      gpsError = 'ไม่ได้อนุญาตตำแหน่ง';
      CS.toast('แอปไม่ได้รับอนุญาตให้ใช้ตำแหน่ง เปิดสิทธิ์ "ตำแหน่ง" ให้เว็บนี้ในการตั้งค่าเบราว์เซอร์ แล้วเปิดแอปใหม่', 'err', 8000);
    } else if (err.code === 2) {
      gpsError = 'หา GPS ไม่เจอ';
    } else {
      gpsError = 'GPS ช้า';
    }
    setSpeedText(null);
  }

  function dist(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {
    const rad = Math.PI / 180;
    const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
    const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }

  function onFix(p) {
    const c = p.coords;
    const fix = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, ts: p.timestamp || Date.now() };
    gpsError = null;
    // ความเร็ว: ใช้ค่าจาก GPS ถ้ามี ไม่มีก็คำนวณจากระยะทาง/เวลา
    let kmh = null;
    if (typeof c.speed === 'number' && isFinite(c.speed) && c.speed >= 0) kmh = c.speed * 3.6;
    else if (prevFix && fix.ts - prevFix.ts > 800 && fix.ts - prevFix.ts < 15000 && fix.acc < 60) {
      kmh = dist(prevFix, fix) / ((fix.ts - prevFix.ts) / 1000) * 3.6;
    }
    if (kmh !== null && kmh < 2) kmh = 0;
    // ทิศทาง
    let heading = (typeof c.heading === 'number' && isFinite(c.heading) && (kmh || 0) > 3) ? c.heading : null;
    if (heading === null && prevFix && dist(prevFix, fix) > 10 && (kmh || 0) > 3) heading = bearing(prevFix, fix);
    if (heading !== null) lastHeading = heading;
    if (!prevFix || dist(prevFix, fix) > 3 || fix.ts - prevFix.ts > 5000) prevFix = fix;
    pos = { lat: fix.lat, lng: fix.lng };
    lastFixAt = Date.now();
    setSpeedText(kmh);
    updateCar();
    CS.emit('position', { pos, kmh, heading: lastHeading, acc: fix.acc });
  }
  M.onFix = onFix;          // ใช้ทดสอบโดยป้อนตำแหน่งจำลอง
  M.position = () => pos;

  function updateCar() {
    if (!map || !pos) return;
    if (!carEl) makeCarElement();
    if (!carMarker) carMarker = new libs.marker.AdvancedMarkerElement({ map, position: pos, content: carEl, zIndex: 1000, title: 'ตำแหน่งรถ' });
    else carMarker.position = pos;
    if (lastHeading !== null) {
      carEl.classList.remove('noheading');
      carEl.querySelector('svg').style.transform = `rotate(${lastHeading}deg)`;
    }
    if (isFollowing()) map.panTo(pos);
  }

  /* ---------- ความเร็วมุมจอ ---------- */
  function setSpeedText(kmh) {
    const box = CS.$('#speed'), num = CS.$('#speed-num'), unit = CS.$('#speed-unit');
    box.classList.remove('stale', 'off');
    if (gpsError && !pos) { box.classList.add('off'); num.textContent = 'GPS'; unit.textContent = gpsError; return; }
    unit.textContent = 'กม./ชม.';
    if (kmh === null || kmh === undefined) { if (num.textContent === 'GPS') num.textContent = '—'; return; }
    num.textContent = String(Math.round(kmh));
  }
  let lastNightCheck = 0;
  function tick() {
    // ไม่มีสัญญาณ GPS ใหม่เกิน 6 วินาที = ค่าความเร็วเก่าแล้ว
    if (lastFixAt && Date.now() - lastFixAt > 6000) { CS.$('#speed').classList.add('stale'); CS.$('#speed-num').textContent = '—'; }
    if (!pos && !lastFixAt && gpsError) setSpeedText(null);
    // โหมดกลางคืนอัตโนมัติ: ตรวจทุกนาที
    if (ready && !failed && st.night === 'auto' && Date.now() - lastNightCheck > 60000) {
      lastNightCheck = Date.now();
      if (wantDark() !== isDark) createMap();
    }
  }

  /* ---------- ชั้นแผนที่ / จราจร / กลางคืน ---------- */
  M.setMapType = function (t) {
    st.mapType = t === 'hybrid' ? 'hybrid' : 'roadmap';
    CS.save();
    if (map) map.setMapTypeId(st.mapType);
    updateLayerBtns();
  };
  M.toggleTraffic = function () {
    st.traffic = !st.traffic;
    CS.save();
    if (map) {
      if (!traffic) traffic = new libs.maps.TrafficLayer();
      traffic.setMap(st.traffic ? map : null);
    }
    updateLayerBtns();
  };
  function updateLayerBtns() {
    CS.$$('#pop-layers [data-maptype]').forEach(b => b.classList.toggle('on', b.dataset.maptype === st.mapType));
    CS.$('#btn-traffic').classList.toggle('on', !!st.traffic);
  }
  M.setNight = function (v) {
    st.night = v;
    CS.save();
    updateNightBtn();
    if (ready && !failed && wantDark() !== isDark) createMap();
  };
  M.cycleNight = () => M.setNight(st.night === 'auto' ? 'day' : st.night === 'day' ? 'night' : 'auto');
  function updateNightBtn() {
    const b = CS.$('#btn-night');
    const icon = st.night === 'auto' ? 'auto' : st.night === 'day' ? 'sun' : 'moon';
    b.querySelector('use').setAttribute('href', '#i-' + icon);
    b.querySelector('.lbl').textContent = st.night === 'auto' ? 'อัตโนมัติ' : st.night === 'day' ? 'กลางวัน' : 'กลางคืน';
    CS.$$('#seg-night [data-night-set]').forEach(x => x.classList.toggle('on', x.dataset.nightSet === st.night));
  }

  /* ---------- ค้นหาสถานที่ (Places API New) ---------- */
  const sheet = CS.$('#sheet-search');
  M.openSearch = function () {
    if (!ready) { CS.toast(hasKey() ? 'แผนที่ยังโหลดไม่เสร็จ' : 'ต้องใส่ Google Maps API key ใน config.js ก่อน', 'warn'); return; }
    CS.app.openSheet(sheet);
    CS.$('#search-list').innerHTML = '';
    M._preds = null; M._predsQ = null; searchSeq++;   // ล้างผลค้นหาเก่า กันเลือกปลายทางที่มองไม่เห็น
    CS.$('#search-status').textContent = 'พิมพ์ชื่อสถานที่อย่างน้อย 2 ตัวอักษร';
    const inp = CS.$('#in-search');
    inp.value = '';
    setTimeout(() => inp.focus(), 50);
  };

  const runSearch = CS.debounce(async q => {
    const seq = ++searchSeq;
    const status = CS.$('#search-status'), box = CS.$('#search-list');
    if (q.length < 2) { box.innerHTML = ''; status.textContent = 'พิมพ์ชื่อสถานที่อย่างน้อย 2 ตัวอักษร'; return; }
    status.textContent = 'กำลังค้นหา…';
    let suggestions = [];
    try {
      const places = await google.maps.importLibrary('places');
      if (!sessionToken) sessionToken = new places.AutocompleteSessionToken();
      const req = { input: q, sessionToken, language: 'th', region: 'th' };
      const here = pos || (map && toLL(map.getCenter()));
      if (here) { req.origin = here; req.locationBias = { center: here, radius: 50000 }; }
      try {
        ({ suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions(req));
      } catch (e1) {
        // ลองใหม่แบบไม่ระบุบริเวณ (กันกรณีรูปแบบ locationBias ไม่ผ่าน)
        delete req.locationBias;
        ({ suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions(req));
      }
    } catch (e) {
      if (seq !== searchSeq) return;
      console.error('[CarScreen] ค้นหา', e);
      status.textContent = 'ค้นหาไม่ได้: ถ้าใช้ Maps Demo Key อาจครบ 100 ครั้งของวันนี้แล้ว (พรุ่งนี้ใช้ได้ใหม่ ไม่เสียเงิน) · ถ้าใช้ key จริง ตรวจว่าเปิด "Places API (New)" แล้ว (README ข้อ 1)';
      box.innerHTML = '';
      return;
    }
    if (seq !== searchSeq) return;
    const preds = (suggestions || []).map(s => s.placePrediction).filter(Boolean);
    status.textContent = preds.length ? '' : 'ไม่พบสถานที่';
    M._preds = preds; M._predsQ = q;
    box.innerHTML = preds.map((p, i) => {
      const main = p.mainText ? p.mainText.text : (p.text && p.text.text) || '';
      const sec = p.secondaryText ? p.secondaryText.text : '';
      const d = typeof p.distanceMeters === 'number' ? CS.fmtDist(p.distanceMeters) + ' · ' : '';
      return `<div class="row" data-i="${i}"><div class="ic">${CS.icon('nav')}</div>
        <div class="main"><div class="t">${CS.esc(main)}</div><div class="s">${CS.esc(d + sec)}</div></div></div>`;
    }).join('');
  }, 300);

  async function pickPrediction(p) {
    CS.$('#search-status').textContent = 'กำลังเปิดสถานที่…';
    try {
      const place = p.toPlace();
      // ขอเฉพาะช่องที่จำเป็น (ระดับ Essentials) ชื่อใช้จากผลค้นหา
      await place.fetchFields({ fields: ['location', 'formattedAddress'] });
      sessionToken = null;
      const loc = toLL(place.location);
      dest = { name: p.mainText ? p.mainText.text : (place.formattedAddress || 'ปลายทาง'), address: place.formattedAddress || '', lat: loc.lat, lng: loc.lng, placeId: place.id || p.placeId || '' };
      CS.app.closeSheet();
      showDestination();
      computeRoute();
    } catch (e) {
      console.error('[CarScreen] รายละเอียดสถานที่', e);
      CS.$('#search-status').textContent = 'เปิดสถานที่นี้ไม่ได้ ลองใหม่อีกครั้ง';
    }
  }

  function showDestination() {
    if (!map || !dest) return;
    if (destMarker) destMarker.map = null;
    const pin = new libs.marker.PinElement({ background: '#ea4335', borderColor: '#ffffff', glyphColor: '#ffffff', scale: 1.3 });
    destMarker = new libs.marker.AdvancedMarkerElement({ map, position: { lat: dest.lat, lng: dest.lng }, content: pin.element, title: dest.name, zIndex: 900 });
    CS.$('#rc-name').textContent = dest.name;
    CS.$('#rc-info').textContent = dest.address;
    CS.$('#route-card').hidden = false;
  }

  /* ---------- เส้นทาง (Routes API) ---------- */
  async function computeRoute() {
    if (!dest) return;
    const seq = ++routeSeq;   // คำขอเส้นทางล่าสุดเท่านั้นที่ได้วาด
    clearLines();
    if (!pos) {
      CS.$('#rc-info').textContent = 'ยังไม่ได้ตำแหน่ง GPS จึงวาดเส้นทางไม่ได้ · กดนำทางด้วยแอป Google Maps ได้';
      setFollow(false);
      map.panTo({ lat: dest.lat, lng: dest.lng });
      return;
    }
    CS.$('#rc-info').textContent = 'กำลังหาเส้นทาง…';
    try {
      const { Route } = await google.maps.importLibrary('routes');
      const req = {
        origin: { lat: pos.lat, lng: pos.lng },
        destination: { lat: dest.lat, lng: dest.lng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis']
      };
      if (cfg.ROUTE_TRAFFIC_AWARE) req.routingPreference = 'TRAFFIC_AWARE';
      const { routes } = await Route.computeRoutes(req);
      if (seq !== routeSeq || !dest) return;   // ล้างเส้นทางหรือเลือกปลายทางใหม่ไปแล้ว
      const r = routes && routes[0];
      if (!r || !r.path || !r.path.length) { CS.$('#rc-info').textContent = 'หาเส้นทางขับรถไปที่นี่ไม่พบ'; return; }
      const path = r.path.map(toLL);
      routeLines = [
        new libs.maps.Polyline({ path, strokeColor: '#0b3d91', strokeOpacity: 0.9, strokeWeight: 11, zIndex: 1, map }),
        new libs.maps.Polyline({ path, strokeColor: '#4da3ff', strokeOpacity: 1, strokeWeight: 7, zIndex: 2, map })
      ];
      routeInfo = { distance: r.distanceMeters, duration: r.durationMillis };
      CS.$('#rc-info').textContent = `${CS.fmtDist(r.distanceMeters || 0)} · ประมาณ ${CS.fmtDur(r.durationMillis || 0)}` +
        (cfg.ROUTE_TRAFFIC_AWARE ? ' (รวมรถติด)' : '');
      // ดูภาพรวมเส้นทางก่อน แล้วกด "ติดตามรถ" เพื่อกลับมาตามรถ
      if (role !== 'small') {
        const b = new libs.core.LatLngBounds();
        path.forEach(p => b.extend(p));
        st.follow = false; CS.save(); updateFollowBtn();
        map.fitBounds(b, 80);
      }
    } catch (e) {
      if (seq !== routeSeq) return;
      console.error('[CarScreen] เส้นทาง', e);
      CS.$('#rc-info').textContent = 'หาเส้นทางไม่ได้: Demo Key อาจครบ 100 ครั้งของวันนี้ หรือ key จริงยังไม่ได้เปิด "Routes API" (README ข้อ 1) · ยังกดนำทางด้วยแอป Google Maps ได้';
    }
  }
  function clearLines() { routeLines.forEach(l => l.setMap(null)); routeLines = []; routeInfo = null; }
  M.clearRoute = function () {
    routeSeq++;
    clearLines();
    if (destMarker) destMarker.map = null;
    destMarker = null; dest = null;
    CS.$('#route-card').hidden = true;
    setFollow(true);
  };
  M.openNavApp = function () {
    if (!dest) return;
    const q = new URLSearchParams({ api: '1', destination: dest.lat + ',' + dest.lng, travelmode: 'driving', dir_action: 'navigate' });
    if (dest.placeId) q.set('destination_place_id', dest.placeId);
    window.open('https://www.google.com/maps/dir/?' + q.toString(), '_blank', 'noopener');
  };

  /* ---------- ปุ่ม ---------- */
  function bindUI() {
    updateFollowBtn(); updateNightBtn(); updateLayerBtns();
    CS.$('#in-search').addEventListener('input', e => {
      const q = e.target.value.trim();
      if (q !== M._predsQ) { M._preds = null; M._predsQ = null; }   // พิมพ์ต่อ = ผลเดิมใช้ไม่ได้แล้ว
      runSearch(q);
    });
    CS.$('#form-search').addEventListener('submit', e => {
      e.preventDefault();
      // กด Enter: เลือกผลแรกเฉพาะเมื่อผลนั้นมาจากคำที่พิมพ์อยู่ตอนนี้
      if (M._preds && M._preds[0] && M._predsQ === CS.$('#in-search').value.trim()) pickPrediction(M._preds[0]);
    });
    CS.$('#search-list').addEventListener('click', e => {
      const row = e.target.closest('.row'); if (!row || !M._preds) return;
      pickPrediction(M._preds[+row.dataset.i]);
    });
  }
  M.toggleFollow = () => setFollow(!st.follow);
  M.status = () => ({ ready, failed, hasKey: hasKey(), gpsError, pos, dark: isDark, role });
})();
