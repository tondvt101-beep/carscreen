/*
 * CarScreen — หน้า "เพิ่มวิดีโอ": ไฟล์ในเครื่อง, ลิงก์สตรีม m3u8 / ไฟล์ .m3u, YouTube, รับลิงก์ที่แชร์มา
 */
(function () {
  'use strict';
  const CS = window.CS, st = CS.state;
  const Lib = CS.library = {};
  const sheet = CS.$('#sheet-add');
  let files = [];                 // ไฟล์ที่เลือกในรอบนี้ (File จำข้ามการเปิดแอปไม่ได้)
  let openPlaylist = null;        // รายชื่อช่องที่เปิดดูอยู่ {id, name, channels}
  let channelView = [];           // ช่องที่แสดงหลังกรอง
  let channelShown = 200;

  /* ---------- เปิด/ปิดหน้า ---------- */
  Lib.open = function (tab) {
    CS.app.openSheet(sheet);
    setTab(tab || sheet.dataset.tab || defaultTab());
    renderAll();
  };
  function defaultTab() {
    const c = st.current;
    if (c && (c.kind === 'stream' || c.kind === 'channel')) return 'streams';
    if (c && c.kind === 'yt') return 'yt';
    return 'files';
  }
  function setTab(name) {
    sheet.dataset.tab = name;
    CS.$$('.tab', sheet).forEach(t => t.classList.toggle('on', t.dataset.tab === name));
    CS.$$('.tabpane', sheet).forEach(p => p.classList.toggle('on', p.dataset.pane === name));
  }

  function renderAll() { renderFiles(); renderRecent(); renderStreams(); renderPlaylists(); renderYT(); }

  /* ปุ่มลบแบบแตะสองครั้ง (กันกดพลาดระหว่างขับรถ) */
  function armedDelete(btn, fn) {
    if (btn.classList.contains('armed')) { fn(); return; }
    btn.classList.add('armed');
    btn.querySelector('.lbl') && (btn.querySelector('.lbl').textContent = 'แตะอีกครั้ง');
    setTimeout(() => { btn.classList.remove('armed'); const l = btn.querySelector('.lbl'); if (l) l.textContent = 'ลบ'; }, 3000);
  }
  function rowHtml(o) {
    return `<div class="row${o.playing ? ' playing' : ''}" data-i="${o.i}">
      <div class="ic">${o.img ? `<img src="${CS.esc(o.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : CS.icon(o.icon)}</div>
      <div class="main"><div class="t">${CS.esc(o.t)}</div>${o.s ? `<div class="s">${CS.esc(o.s)}</div>` : ''}</div>
      ${o.del ? `<button class="btn" data-del="${o.i}" aria-label="ลบ">${CS.icon('trash')}<span class="lbl">ลบ</span></button>` : ''}
    </div>`;
  }
  const fmtSize = b => (b > 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : (b / 1048576).toFixed(0) + ' MB');

  /* ---------- ไฟล์ในเครื่อง ---------- */
  function sortFiles(arr) {
    return arr.sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true, sensitivity: 'base' }));
  }
  function toItems(list) { return list.map(f => ({ name: f.name, size: f.size, type: f.type, file: f })); }

  Lib.addFiles = function (fileList, append) {
    const picked = sortFiles(Array.from(fileList || []).filter(f => f && f.size > 0));
    if (!picked.length) return;
    const pl = CS.player.list();
    if (append && pl.kind === 'file') {
      files = files.concat(picked);
      CS.player.appendItems(toItems(picked));
      CS.toast('เพิ่มต่อท้ายรายการ ' + picked.length + ' ไฟล์', 'ok', 2500);
    } else {
      files = picked;
      // เลือกไฟล์ชุดเดิมอีกครั้งหลังเปิดแอปใหม่: เริ่มที่ไฟล์ที่ดูค้างไว้
      let start = 0;
      const c = st.current;
      if (c && c.kind === 'file') {
        const k = files.findIndex(f => f.name === c.name && f.size === c.size);
        if (k >= 0) start = k;
      }
      CS.player.playList('file', toItems(files), start);
    }
    // จำรายชื่อไฟล์ล่าสุด (จำได้แค่ชื่อ ตัวไฟล์ต้องเลือกใหม่)
    const meta = files.map(f => ({ name: f.name, size: f.size, type: f.type, lastModified: f.lastModified }));
    st.recentFiles = meta.concat(st.recentFiles.filter(r => !meta.some(m => m.name === r.name && m.size === r.size))).slice(0, 50);
    CS.save();
    CS.app.closeSheet();
  };

  function renderFiles() {
    const box = CS.$('#files-list');
    const pl = CS.player.list();
    CS.$('#lbl-append').hidden = !(pl.kind === 'file' && files.length);
    if (pl.kind !== 'file' || !pl.items.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<h3>รายการที่กำลังเล่น</h3>' + pl.items.map((f, i) => rowHtml({
      i, t: f.name, s: fmtSize(f.size) + posText('f:' + f.name + ':' + f.size), icon: 'file', playing: i === pl.index
    })).join('');
  }
  function posText(key) {
    const p = CS.getPos(key);
    return p ? ' · ดูค้างไว้ ' + CS.fmtTime(p.t) + (p.d ? ' / ' + CS.fmtTime(p.d) : '') : '';
  }
  function renderRecent() {
    const box = CS.$('#recent-box');
    const pl = CS.player.list();
    const show = !(pl.kind === 'file' && pl.items.length) && st.recentFiles.length > 0;
    box.hidden = !show;
    if (!show) return;
    CS.$('#recent-list').innerHTML = st.recentFiles.slice(0, 20).map((f, i) => rowHtml({
      i, t: f.name, s: fmtSize(f.size) + posText('f:' + f.name + ':' + f.size), icon: 'file'
    })).join('');
  }

  /* ---------- ลิงก์สตรีม ---------- */
  function niceName(url) {
    try {
      const u = new URL(url);
      const tail = u.pathname.split('/').filter(Boolean).slice(-2).join('/');
      return u.hostname + (tail ? ' › ' + decodeURIComponent(tail) : '');
    } catch (e) { return url; }
  }
  Lib.addStream = function (url, name, autoplay) {
    url = String(url || '').trim();
    if (!/^https?:\/\//i.test(url)) { CS.toast('ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://', 'err'); return false; }
    if (/\.m3u(\?|#|$)/i.test(url)) { Lib.tryImportListUrl(url, true); return true; }
    let i = st.streams.findIndex(s => s.url === url);
    if (i < 0) { st.streams.unshift({ name: name || niceName(url), url }); i = 0; CS.save(); }
    CS.player.playList('stream', st.streams, i, { autoplay: autoplay !== false });
    renderStreams();
    return true;
  };
  function renderStreams() {
    const box = CS.$('#streams-list');
    const pl = CS.player.list();
    CS.$('#streams-title').hidden = !st.streams.length;
    box.innerHTML = st.streams.length ? st.streams.map((s, i) => rowHtml({
      i, t: s.name, s: s.url, icon: 'stream', del: true, playing: pl.kind === 'stream' && pl.items[pl.index] && pl.items[pl.index].url === s.url
    })).join('') : '';
  }

  /* ---------- ไฟล์ .m3u (รายชื่อช่อง IPTV) ---------- */
  function attr(line, name) {
    const m = line.match(new RegExp(name + '="([^"]*)"', 'i'));
    return m ? m[1].trim() : '';
  }
  function extinfTitle(line) {
    // ชื่อช่องอยู่หลังเครื่องหมายจุลภาคตัวแรกที่ไม่อยู่ในเครื่องหมายคำพูด
    let q = false;
    for (let k = 0; k < line.length; k++) {
      const ch = line[k];
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) return line.slice(k + 1).trim();
    }
    return '';
  }
  Lib.parseM3U = function (text) {
    const out = [];
    let cur = null, skipped = 0, hlsMedia = false;
    String(text || '').replace(/^﻿/, '').split(/\r?\n/).forEach(raw => {
      const line = raw.trim();
      if (!line) return;
      if (/^#EXTINF/i.test(line)) { cur = { name: extinfTitle(line), logo: attr(line, 'tvg-logo'), group: attr(line, 'group-title') }; return; }
      if (/^#EXTGRP:/i.test(line)) { if (cur && !cur.group) cur.group = line.slice(8).trim(); return; }
      if (/^#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/i.test(line)) { hlsMedia = true; return; }
      if (line[0] === '#') return;
      if (/^https?:\/\//i.test(line)) {
        out.push({ name: (cur && cur.name) || niceName(line), url: line, logo: (cur && cur.logo) || '', group: (cur && cur.group) || '' });
      } else if (/^[a-z]+:\/\//i.test(line)) skipped++;      // rtmp / udp / rtsp เว็บเล่นไม่ได้
      cur = null;
    });
    return { channels: out, skipped, hlsMedia };
  };

  async function savePlaylist(name, parsed) {
    const id = 'pl' + Date.now().toString(36);
    await CS.idb.put({ id, name, added: Date.now(), channels: parsed.channels });
    st.playlists.unshift({ id, name, count: parsed.channels.length, added: Date.now() });
    CS.save();
    let msg = 'นำเข้า "' + name + '" แล้ว ' + parsed.channels.length + ' ช่อง';
    if (parsed.skipped) msg += ' (ข้าม ' + parsed.skipped + ' ช่องที่เป็น rtmp/udp ซึ่งเว็บเล่นไม่ได้)';
    CS.toast(msg, 'ok', 5000);
    return id;
  }

  async function importM3UFile(file) {
    if (!file) return;
    let text = '';
    try { text = await file.text(); } catch (e) { CS.toast('อ่านไฟล์ไม่ได้', 'err'); return; }
    const parsed = Lib.parseM3U(text);
    if (!parsed.channels.length || parsed.hlsMedia) {   // ไฟล์ m3u8 ของสตรีม (มีลิงก์ท่อนวิดีโอ) ไม่ใช่รายชื่อช่อง
      CS.toast(parsed.hlsMedia
        ? 'ไฟล์นี้เป็นไฟล์สตรีม (m3u8) ไม่ใช่รายชื่อช่อง ให้วางเป็นลิงก์แทน'
        : 'ไม่พบรายชื่อช่องในไฟล์นี้ (ต้องเป็นไฟล์ .m3u ที่มีลิงก์ https://)', 'err', 6000);
      return;
    }
    try {
      const id = await savePlaylist(file.name.replace(/\.(m3u8?|txt)$/i, ''), parsed);
      renderPlaylists();
      showChannels(id);
    } catch (e) { CS.toast('บันทึกรายชื่อช่องไม่ได้: ' + e.message, 'err'); }
  }

  /* ลิงก์ที่เป็นรายชื่อช่อง: ดึงมาแล้วนำเข้า (ต้องไม่ติด CORS) */
  Lib.tryImportListUrl = async function (url, loud) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const parsed = Lib.parseM3U(await r.text());
      if (!parsed.channels.length || parsed.hlsMedia) { if (loud) CS.toast('ลิงก์นี้ไม่ใช่รายชื่อช่อง', 'err'); return false; }
      const id = await savePlaylist(niceName(url), parsed);
      if (sheet.hidden) Lib.open('streams');
      setTab('streams');
      renderPlaylists();
      showChannels(id);
      return true;
    } catch (e) {
      if (loud) CS.toast('ดึงรายชื่อช่องจากลิงก์นี้ไม่ได้ (เซิร์ฟเวอร์อาจบล็อก CORS) ให้ดาวน์โหลดไฟล์ .m3u แล้วกด "นำเข้าไฟล์ .m3u" แทน', 'err', 8000);
      return false;
    }
  };

  function renderPlaylists() {
    const box = CS.$('#playlists-box');
    if (!st.playlists.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<h3>รายชื่อช่องที่นำเข้า</h3><div class="list">' + st.playlists.map((p, i) => rowHtml({
      i, t: p.name, s: p.count + ' ช่อง', icon: 'list', del: true
    })).join('') + '</div>';
  }

  async function showChannels(id) {
    let pl;
    try { pl = await CS.idb.get(id); } catch (e) { pl = null; }
    if (!pl) { CS.toast('ไม่พบรายชื่อช่องนี้แล้ว', 'err'); return; }
    openPlaylist = pl;
    CS.$('#channels-box').hidden = false;
    CS.$('#playlists-box').hidden = true;
    CS.$('#streams-list').hidden = true;
    CS.$('#streams-title').hidden = true;
    const groups = Array.from(new Set(pl.channels.map(c => c.group).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'th'));
    const sel = CS.$('#sel-group');
    sel.innerHTML = '<option value="">ทุกหมวด (' + pl.channels.length + ' ช่อง)</option>' +
      groups.map(g => `<option value="${CS.esc(g)}">${CS.esc(g)}</option>`).join('');
    sel.hidden = !groups.length;
    const c = st.current;
    sel.value = (c && c.kind === 'channel' && c.playlistId === id && c.group) || '';
    CS.$('#in-channel').value = '';
    filterChannels();
  }
  function hideChannels() {
    openPlaylist = null;
    CS.$('#channels-box').hidden = true;
    CS.$('#playlists-box').hidden = false;
    CS.$('#streams-list').hidden = false;
    renderStreams();
  }
  function filterChannels() {
    if (!openPlaylist) return;
    const q = CS.$('#in-channel').value.trim().toLowerCase();
    const g = CS.$('#sel-group').value;
    channelView = openPlaylist.channels.filter(ch => (!g || ch.group === g) && (!q || ch.name.toLowerCase().includes(q)));
    channelShown = 200;
    renderChannels();
  }
  function renderChannels() {
    const pl = CS.player.list();
    const playingUrl = pl.kind === 'channel' && pl.items[pl.index] ? pl.items[pl.index].url : '';
    CS.$('#channels-title').textContent = (openPlaylist ? openPlaylist.name + ' · ' : '') + channelView.length + ' ช่อง';
    const rows = channelView.slice(0, channelShown).map((ch, i) => rowHtml({
      i, t: ch.name, s: ch.group || '', img: ch.logo, icon: 'stream', playing: ch.url === playingUrl
    })).join('');
    const more = channelView.length > channelShown
      ? `<button class="btn wide" data-act="more-channels">${CS.icon('list')}<span class="lbl">แสดงเพิ่มอีก ${Math.min(200, channelView.length - channelShown)} ช่อง</span></button>` : '';
    CS.$('#channels-list').innerHTML = rows + more || '<div class="empty">ไม่พบช่องที่ค้นหา</div>';
  }

  /* ---------- YouTube ---------- */
  function parseT(v) {
    if (!v) return 0;
    if (/^\d+$/.test(v)) return +v;
    const m = String(v).match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i);
    return m ? (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : 0;
  }
  Lib.parseYouTube = function (text) {
    const urls = String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || [String(text || '').trim()];
    for (const raw of urls) {
      let u;
      try { u = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw); } catch (e) { continue; }
      const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
      let videoId = null;
      const listId = u.searchParams.get('list');
      const start = parseT(u.searchParams.get('t') || u.searchParams.get('start'));
      if (host === 'youtu.be') videoId = u.pathname.split('/').filter(Boolean)[0] || null;
      else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        const p = u.pathname.split('/').filter(Boolean);
        if (p[0] === 'watch') videoId = u.searchParams.get('v');
        else if (['shorts', 'live', 'embed', 'v', 'e'].includes(p[0])) videoId = p[1] || null;
      } else continue;
      if (videoId && !/^[\w-]{11}$/.test(videoId)) videoId = null;
      if (videoId || listId) {
        const clean = listId && !videoId ? 'https://www.youtube.com/playlist?list=' + listId
          : 'https://youtu.be/' + videoId + (listId ? '?list=' + listId : '');
        return { url: clean, videoId, listId, start };
      }
    }
    return null;
  };
  Lib.addYouTube = function (text, autoplay) {
    const y = Lib.parseYouTube(text);
    if (!y) { CS.toast('ลิงก์นี้ไม่ใช่ลิงก์ YouTube ที่รองรับ (คลิป, Shorts, Live หรือเพลย์ลิสต์)', 'err'); return false; }
    // ลิงก์ที่เคยเพิ่มแล้ว: ย้ายขึ้นบนสุด (ล่าสุดอยู่บน) ไม่เพิ่มซ้ำ
    const old = st.yt.findIndex(v => v.videoId === y.videoId && v.listId === y.listId);
    const entry = old >= 0 ? st.yt.splice(old, 1)[0]
      : { url: y.url, videoId: y.videoId, listId: y.listId, title: y.listId && !y.videoId ? 'เพลย์ลิสต์ YouTube' : '' };
    entry.start = y.start || 0;          // เวลาเริ่มจากลิงก์ (t=) ใช้ครั้งเดียว ครั้งต่อไปเล่นต่อจากจุดที่ดูค้าง
    delete entry._jumped;                // ค่าค้างจากรุ่นก่อน
    st.yt.unshift(entry);
    CS.save();
    CS.player.playList('yt', st.yt, 0, { autoplay: autoplay !== false });
    renderYT();
    return true;
  };
  Lib.updateYtTitle = function (url, title) {
    const v = st.yt.find(x => x.url === url);
    if (v) { v.title = title; CS.save(); renderYT(); }
  };
  function renderYT() {
    const box = CS.$('#yt-list');
    const pl = CS.player.list();
    box.innerHTML = st.yt.length ? st.yt.map((v, i) => rowHtml({
      i, t: v.title || (v.listId ? 'เพลย์ลิสต์ YouTube' : 'คลิป YouTube'), s: v.url, icon: 'yt', del: true,
      playing: pl.kind === 'yt' && pl.items[pl.index] && pl.items[pl.index].url === v.url
    })).join('') : '<div class="empty">ยังไม่มีลิงก์ YouTube</div>';
  }

  /* ---------- ลิงก์ที่แชร์มาจากแอปอื่น (Web Share Target บน Android) ---------- */
  Lib.handleShare = function () {
    const q = new URLSearchParams(location.search);
    const text = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
    if (!text) return false;
    history.replaceState(null, '', location.pathname);
    if (Lib.parseYouTube(text)) { Lib.addYouTube(text, true); CS.toast('รับลิงก์ YouTube ที่แชร์มาแล้ว', 'ok', 2500); return true; }
    const m = text.match(/https?:\/\/[^\s<>"']+/i);
    if (m) { Lib.addStream(m[0], q.get('title') || '', true); return true; }
    CS.toast('สิ่งที่แชร์มาไม่มีลิงก์วิดีโอที่รองรับ', 'warn');
    return false;
  };

  /* ---------- เปิดแอปใหม่: คืนรายการล่าสุด (ยังไม่เล่นจนกว่าจะแตะ) ---------- */
  Lib.restore = async function () {
    const c = st.current;
    if (!c) return;
    if (c.kind === 'yt') {
      const i = st.yt.findIndex(v => v.url === c.url);
      if (i >= 0) CS.player.restoreList('yt', st.yt, i);
    } else if (c.kind === 'stream') {
      const i = st.streams.findIndex(s => s.url === c.url);
      if (i >= 0) CS.player.restoreList('stream', st.streams, i);
    } else if (c.kind === 'channel') {
      try {
        const pl = await CS.idb.get(c.playlistId);
        if (!pl) return;
        const view = c.group ? pl.channels.filter(ch => ch.group === c.group) : pl.channels;
        const i = view.findIndex(ch => ch.url === c.url);
        if (i >= 0) CS.player.restoreList('channel', view, i, { playlistId: pl.id, label: c.group || '' });
      } catch (e) { /* ไม่เป็นไร */ }
    } else if (c.kind === 'file') {
      CS.player.showEmpty('ไฟล์ล่าสุด: ' + c.name,
        'เว็บแอปจำตำแหน่งไฟล์ในเครื่องไม่ได้ ต้องเลือกไฟล์อีกครั้ง (จุดที่ดูค้างไว้ยังจำไว้)',
        `<label class="btn primary wide" for="file-input">${CS.icon('file')}<span class="lbl">เลือกไฟล์อีกครั้ง</span></label>
         <button class="btn wide" data-act="open-add">${CS.icon('add')}<span class="lbl">แหล่งอื่น</span></button>`);
    }
  };

  /* ---------- ผูกปุ่ม ---------- */
  Lib.init = function () {
    CS.$$('.tab', sheet).forEach(t => t.addEventListener('click', () => setTab(t.dataset.tab)));
    CS.$('#file-input').addEventListener('change', e => { Lib.addFiles(e.target.files, false); e.target.value = ''; });
    CS.$('#file-append').addEventListener('change', e => { Lib.addFiles(e.target.files, true); e.target.value = ''; });
    CS.$('#m3u-input').addEventListener('change', e => { importM3UFile(e.target.files[0]); e.target.value = ''; });

    CS.$('#form-stream').addEventListener('submit', e => {
      e.preventDefault();
      const v = CS.$('#in-stream').value.trim();
      if (!v) return;
      if (Lib.parseYouTube(v)) { Lib.addYouTube(v, true); CS.$('#in-stream').value = ''; CS.app.closeSheet(); return; }
      if (Lib.addStream(v, '', true)) { CS.$('#in-stream').value = ''; if (!/\.m3u(\?|#|$)/i.test(v)) CS.app.closeSheet(); }
    });
    CS.$('#form-yt').addEventListener('submit', e => {
      e.preventDefault();
      const v = CS.$('#in-yt').value.trim();
      if (v && Lib.addYouTube(v, true)) { CS.$('#in-yt').value = ''; CS.app.closeSheet(); }
    });

    // คลิกในรายการ
    CS.$('#files-list').addEventListener('click', e => {
      const row = e.target.closest('.row'); if (!row) return;
      CS.player.playIndex(+row.dataset.i); CS.app.closeSheet();
    });
    CS.$('#recent-list').addEventListener('click', () => CS.$('#file-input').click());
    CS.$('#streams-list').addEventListener('click', e => {
      const del = e.target.closest('[data-del]');
      if (del) {
        armedDelete(del, () => { st.streams.splice(+del.dataset.del, 1); CS.save(); renderStreams(); });
        return;
      }
      const row = e.target.closest('.row'); if (!row) return;
      CS.player.playList('stream', st.streams, +row.dataset.i); CS.app.closeSheet();
    });
    CS.$('#playlists-box').addEventListener('click', e => {
      const del = e.target.closest('[data-del]');
      if (del) {
        armedDelete(del, () => {
          const p = st.playlists.splice(+del.dataset.del, 1)[0];
          CS.save(); if (p) CS.idb.del(p.id).catch(() => {});
          renderPlaylists();
        });
        return;
      }
      const row = e.target.closest('.row'); if (!row) return;
      const p = st.playlists[+row.dataset.i]; if (p) showChannels(p.id);
    });
    CS.$('#channels-list').addEventListener('click', e => {
      if (e.target.closest('[data-act="more-channels"]')) { channelShown += 200; renderChannels(); return; }
      const row = e.target.closest('.row'); if (!row || !openPlaylist) return;
      CS.player.playList('channel', channelView, +row.dataset.i, { playlistId: openPlaylist.id, label: CS.$('#sel-group').value });
      CS.app.closeSheet();
    });
    CS.$('#in-channel').addEventListener('input', CS.debounce(filterChannels, 200));
    CS.$('#sel-group').addEventListener('change', filterChannels);
    CS.$('#yt-list').addEventListener('click', e => {
      const del = e.target.closest('[data-del]');
      if (del) {
        armedDelete(del, () => { st.yt.splice(+del.dataset.del, 1); CS.save(); renderYT(); });
        return;
      }
      const row = e.target.closest('.row'); if (!row) return;
      CS.player.playList('yt', st.yt, +row.dataset.i); CS.app.closeSheet();
    });
    sheet.addEventListener('click', e => { if (e.target.closest('[data-act="channels-back"]')) hideChannels(); });
    CS.on('item', () => { if (!sheet.hidden) renderAll(); });
  };
})();
