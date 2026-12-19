(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const els = {
    library: $('library'), list: $('series-list'), player: $('player'), stage: $('stage'),
    video: $('video'), spinner: $('spinner'), tapHint: $('tap-hint'), pausedIcon: $('paused-icon'),
    toast: $('toast'), seriesTitle: $('series-title'), epLabel: $('ep-label'), seek: $('seek'),
    tCur: $('t-cur'), tDur: $('t-dur'), sheet: $('sheet'), epGrid: $('ep-grid'), autoplay: $('autoplay'),
    speed: $('btn-speed'), rotate: $('btn-rotate'), cc: $('btn-cc'), subs: $('subs'),
    vol: $('vol'), volPct: $('vol-pct'), volRow: $('vol-row'), volBtn: $('btn-vol'), mute: $('btn-mute'),
  };
  const video = els.video;
  const SPEEDS = [1, 1.25, 1.5, 2];
  const settings = Object.assign({ autoNext: true, fill: false, speed: 1, rotate: true, subsOff: {}, volume: 1, muted: false }, read('swp:settings'));

  let library = [];
  let series = null; // current series
  let idx = 0;       // current episode index
  let seeking = false;

  // ---------- storage ----------
  function read(key) { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } }
  function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }
  const progressKey = (s) => 'swp:p:' + s.id;
  function saveProgress(force) {
    if (!series || !isFinite(video.duration)) return;
    const now = Date.now();
    if (!force && now - (saveProgress.last || 0) < 2000) return;
    saveProgress.last = now;
    const p = read(progressKey(series));
    p.ep = idx;
    p.t = video.currentTime;
    p.frac = p.frac || {};
    p.frac[idx] = Math.max(p.frac[idx] || 0, video.ended ? 1 : video.currentTime / video.duration);
    p.at = now;
    p.dur = video.duration;
    write(progressKey(series), p);
  }
  const saveSettings = () => write('swp:settings', settings);

  // ---------- helpers ----------
  const fmt = (s) => {
    if (!isFinite(s)) return '0:00';
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };
  let toastTimer;
  function toast(msg, ms = 1600) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (els.toast.hidden = true), ms);
  }
  const epLabel = (i) => (series.episodes[i].name.match(/\d+/) ? series.episodes[i].name : `Episode ${i + 1}`);

  // ---------- library ----------
  async function loadLibrary() {
    const res = await fetch('/api/series');
    library = await res.json();
    renderLibrary();
  }

  // ---------- home + series page (layout decisions in home-logic.js) ----------
  const H = window.HomeLogic;
  const progressOf = (s) => read(progressKey(s));
  const setBtn = (btn, label) => { btn.querySelector('span').textContent = label; };
  const playFromState = (s, st) => openSeries(s, st.epIndex, st.action === 'resume' ? st.resumeAt : 0, true);

  function renderLibrary() {
    const list = els.list;
    list.innerHTML = '';
    const hero = $('home-hero');
    $('home-empty').hidden = library.length > 0;
    hero.hidden = !library.length;
    $('greet').textContent = H.greeting();
    if (!library.length) return;

    const prog = {};
    for (const s of library) prog[s.id] = progressOf(s);
    const { hero: top, rest } = H.orderSeries(library, prog);
    const st = H.seriesState(top, prog[top.id]);
    const ep = top.episodes[st.epIndex];
    $('home-hero-img').src = ep.hero || ep.poster;
    $('status-line').textContent = st.statusLine;
    $('home-hero-title').textContent = top.title;
    $('home-hero-meta').textContent = st.metaLine;
    setBtn($('home-hero-btn'), st.buttonLabel);
    $('home-hero-btn').onclick = (e) => { e.stopPropagation(); playFromState(top, st); };
    $('home-hero-title').onclick = $('home-hero-img').onclick = () => navigate(seriesHash(top));

    for (const s of rest) {
      const sst = H.seriesState(s, prog[s.id]);
      const li = document.createElement('li');
      li.innerHTML = `
        <button class="row" type="button">
          <img class="thumb" loading="lazy" alt="" src="${s.episodes[sst.epIndex].poster}" />
          <span class="row-text">
            <span class="row-title"></span>
            <span class="row-meta"></span>
            ${sst.started ? `<span class="bar"><i style="width:${(sst.progress * 100).toFixed(1)}%"></i></span>` : ''}
          </span>
        </button>`;
      li.querySelector('.row-title').textContent = s.title;
      li.querySelector('.row-meta').textContent = sst.started ? sst.metaLine : `Not started, ${sst.metaLine}`;
      li.querySelector('button').onclick = () => navigate(seriesHash(s));
      list.appendChild(li);
    }
  }

  function renderSeriesPage(s) {
    const p = progressOf(s);
    const st = H.seriesState(s, p);
    const cur = s.episodes[st.epIndex];
    $('sp-img').src = cur.hero || cur.poster;
    $('sp-title').textContent = s.title;
    $('sp-bar-title').textContent = s.title;
    $('sp-desc').textContent = s.description || '';
    $('sp-desc').hidden = !s.description;
    setBtn($('sp-btn'), st.buttonLabel);
    $('sp-btn').onclick = () => playFromState(s, st);
    $('sp-facts').textContent = H.factsLine(s, p);
    document.title = `${s.title} – Afterglow`;

    // Start the list at the episode you're on; earlier ones fold behind a button.
    const first = st.action === 'again' ? 0 : st.epIndex;
    const earlier = $('sp-earlier');
    earlier.hidden = first === 0;
    earlier.textContent = first === 1 ? 'Show episode 1' : `Show episodes 1–${first}`;
    const ol = $('sp-eps');
    ol.innerHTML = '';
    const frac = p.frac || {};
    s.episodes.forEach((ep, i) => {
      const f = frac[i] || 0;
      const li = document.createElement('li');
      li.className = 'ep' + (f >= H.WATCHED ? ' watched' : '') + (i === st.epIndex && st.started && !st.finished ? ' current' : '');
      li.hidden = i < first;
      li.innerHTML = `
        <button type="button">
          <span class="ep-img"><img loading="lazy" alt="" src="${ep.poster}" />${f > 0.02 && f < H.WATCHED ? `<i style="width:${(f * 100).toFixed(1)}%"></i>` : ''}</span>
          <span class="ep-text"><span class="ep-title"></span><span class="ep-sum"></span></span>
        </button>`;
      li.querySelector('.ep-title').textContent = `${i + 1}. ${ep.title || 'Episode ' + (i + 1)}`;
      li.querySelector('.ep-sum').textContent = ep.summary || '';
      li.querySelector('button').onclick = () => openSeries(s, i, 0, true);
      ol.appendChild(li);
    });
    earlier.onclick = () => { ol.querySelectorAll('li[hidden]').forEach((x) => (x.hidden = false)); earlier.hidden = true; };
  }

  // ---------- routing (so reload / back button work) ----------
  //   #/              home
  //   #/series/<id>   series page
  //   #/s/<id>/<n>    player
  const seriesHash = (s) => `#/series/${encodeURIComponent(s.id)}`;
  function navigate(hash, replace) {
    if (location.hash !== hash) history[replace ? 'replaceState' : 'pushState'](null, '', hash);
    handleRoute();
  }
  function routeTo(s, i) {
    const hash = `#/s/${encodeURIComponent(s.id)}/${i + 1}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }
  function showScreen(name) {
    els.library.hidden = name !== 'home';
    $('series-page').hidden = name !== 'series';
    els.player.hidden = name !== 'player';
  }
  function handleRoute() {
    const play = location.hash.match(/^#\/s\/([^/]*)\/(\d+)$/);
    const page = location.hash.match(/^#\/series\/([^/]*)$/);
    const find = (id) => library.find((x) => x.id === decodeURIComponent(id));
    if (play && find(play[1])) {
      const s = find(play[1]);
      const i = Math.min(Math.max(parseInt(play[2], 10) - 1, 0), s.episodes.length - 1);
      if (series === s && idx === i && !els.player.hidden) return;
      const saved = progressOf(s);
      return openSeries(s, i, saved.ep === i ? saved.t || 0 : 0, false);
    }
    stopPlayer();
    if (page && find(page[1])) {
      showScreen('series');
      $('series-page').scrollTop = 0;
      return renderSeriesPage(find(page[1]));
    }
    showLibrary();
  }

  // ---------- player ----------
  function openSeries(s, i, startAt, fromGesture) {
    series = s;
    showScreen('player');
    els.player.classList.toggle('fill', settings.fill);
    els.seriesTitle.textContent = s.title;
    if (!location.hash.startsWith('#/s/')) history.pushState(null, '', `#/s/${encodeURIComponent(s.id)}/${i + 1}`);
    loadEpisode(i, startAt);
    if (fromGesture) enterFullscreen(true);
  }

  function loadEpisode(i, startAt = 0, dir = 0) {
    if (!series) return;
    idx = i;
    routeTo(series, i);
    const ep = series.episodes[i];
    els.epLabel.textContent = `${epLabel(i)} · ${i + 1} of ${series.episodes.length}`;
    document.title = `${epLabel(i)} – ${series.title}`;
    els.seek.value = 0;
    els.seek.style.setProperty('--p', '0%');
    els.tCur.textContent = '0:00';
    els.tDur.textContent = '0:00';

    const start = () => {
      setSubtitles(ep);
      video.src = ep.src;
      video.playbackRate = settings.speed;
      if (startAt > 1) {
        video.addEventListener('loadedmetadata', () => {
          if (startAt < video.duration - 3) video.currentTime = startAt;
        }, { once: true });
      }
      play();
    };

    // In iPhone's native full-screen player, swap the source at once so it stays full screen.
    if (dir && !video.webkitDisplayingFullscreen) {
      els.stage.classList.add(dir > 0 ? 'slide-up' : 'slide-down');
      setTimeout(() => {
        start();
        els.stage.style.transition = 'none';
        els.stage.classList.remove('slide-up', 'slide-down');
        els.stage.classList.add(dir > 0 ? 'slide-down' : 'slide-up');
        void els.stage.offsetWidth;
        els.stage.style.transition = '';
        els.stage.classList.remove('slide-up', 'slide-down');
      }, 200);
    } else {
      start();
    }
    updateMediaSession();
    showChrome();
  }

  function play() {
    ensureGain(); // inside the tap, so iPhone lets the volume's audio engine start
    const p = video.play();
    if (p && p.catch) {
      p.then(() => (els.tapHint.hidden = true)).catch(() => {
        els.pausedIcon.hidden = false;
        els.tapHint.hidden = false;
      });
    }
  }

  function go(delta) {
    if (!series) return;
    const n = idx + delta;
    if (n < 0) return toast('This is the first episode');
    if (n >= series.episodes.length) return toast('That was the last episode');
    saveProgress(true);
    loadEpisode(n, 0, delta);
  }

  function togglePlay() {
    if (video.paused || video.ended) play();
    else video.pause();
  }

  function stopPlayer() {
    if (!series) return;
    saveProgress(true);
    video.pause();
    video.removeAttribute('src');
    video.load();
    series = null;
    els.sheet.hidden = true;
    els.subs.textContent = '';
    releaseWakeLock();
    updateOrientation();
  }

  function showLibrary() {
    stopPlayer();
    showScreen('home');
    document.title = 'Afterglow';
    if (location.hash !== '#/' && location.hash !== '') history.replaceState(null, '', '#/');
    renderLibrary();
  }

  // ---------- video events ----------
  video.addEventListener('play', () => { els.pausedIcon.hidden = true; els.tapHint.hidden = true; requestWakeLock(); scheduleIdle(); });
  video.addEventListener('pause', () => { if (!video.ended) els.pausedIcon.hidden = false; showChrome(true); saveProgress(true); });
  video.addEventListener('waiting', () => (els.spinner.hidden = false));
  video.addEventListener('playing', () => (els.spinner.hidden = true));
  video.addEventListener('canplay', () => (els.spinner.hidden = true));
  video.addEventListener('loadedmetadata', () => {
    els.tDur.textContent = fmt(video.duration);
    updateOrientation();
  });
  video.addEventListener('timeupdate', () => {
    if (!seeking && isFinite(video.duration)) {
      const p = (video.currentTime / video.duration) * 100;
      els.seek.value = p * 10;
      els.seek.style.setProperty('--p', p + '%');
      els.tCur.textContent = fmt(video.currentTime);
    }
    saveProgress(false);
    if ('setPositionState' in (navigator.mediaSession || {}) && isFinite(video.duration)) {
      try { navigator.mediaSession.setPositionState({ duration: video.duration, position: video.currentTime, playbackRate: video.playbackRate }); } catch {}
    }
  });
  video.addEventListener('ended', () => {
    saveProgress(true);
    if (settings.autoNext && idx < series.episodes.length - 1) go(1);
    else { showChrome(true); toast(idx === series.episodes.length - 1 ? 'End of series 🎬' : 'Episode finished', 2500); }
  });
  video.addEventListener('error', () => {
    els.spinner.hidden = true;
    // Show the browser's own reason too (1 aborted, 2 network, 3 decode, 4 not supported).
    const e = video.error;
    toast(`Could not play this file${e ? ` (error ${e.code}${e.message ? ': ' + e.message : ''})` : ''}`, 8000);
    console.error('video error', e && e.code, e && e.message, video.currentSrc);
  });

  // ---------- seek bar ----------
  els.seek.addEventListener('input', () => {
    seeking = true;
    const p = els.seek.value / 10;
    els.seek.style.setProperty('--p', p + '%');
    els.tCur.textContent = fmt((p / 100) * video.duration);
    showChrome();
  });
  els.seek.addEventListener('change', () => {
    if (isFinite(video.duration)) video.currentTime = (els.seek.value / 1000) * video.duration;
    seeking = false;
  });

  // ---------- controls auto-hide ----------
  let idleTimer;
  function showChrome(stay) {
    els.player.classList.remove('idle');
    clearTimeout(idleTimer);
    if (!stay) scheduleIdle();
  }
  function scheduleIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!video.paused && els.sheet.hidden && !seeking) { els.player.classList.add('idle'); setVolumeRow(false); }
    }, 3000);
  }

  // ---------- gestures: tap = play/pause, swipe up/down = next/prev ----------
  let touch = null;
  // When the player is rotated 90° clockwise (sideways video), convert screen coordinates
  // into the player's own coordinates so "swipe up" and "tap the right side" still mean
  // what they look like to someone holding the phone sideways.
  const pt = (p) => (rotated ? { x: p.clientY, y: window.innerWidth - p.clientX } : { x: p.clientX, y: p.clientY });
  const playerWidth = () => (rotated ? window.innerHeight : window.innerWidth);
  els.player.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target.closest('button, input, .sheet, .fs-help, .vol-row')) { touch = null; return; }
    touch = { ...pt(e.touches[0]), t: Date.now() };
  }, { passive: true });
  els.player.addEventListener('touchmove', (e) => {
    if (!touch) return;
    const dy = pt(e.touches[0]).y - touch.y;
    els.stage.style.transition = 'none';
    els.stage.style.transform = `translateY(${dy * 0.35}px)`;
  }, { passive: true });
  els.player.addEventListener('touchend', (e) => {
    if (!touch) return;
    const t = pt(e.changedTouches[0]);
    const dx = t.x - touch.x, dy = t.y - touch.y, dt = Date.now() - touch.t;
    els.stage.style.transition = '';
    els.stage.style.transform = '';
    touch = null;
    if (Math.abs(dy) > 70 && Math.abs(dy) > Math.abs(dx) * 1.3) {
      go(dy < 0 ? 1 : -1);
    } else if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 400) {
      onTap(t.x);
    }
    e.preventDefault(); // suppress synthetic click
  });
  // Mouse (desktop testing)
  els.stage.addEventListener('click', (e) => onTap(pt(e).x));

  // Double-tap on the left/right third = seek ±10s; single tap = play/pause
  let lastTap = 0, tapTimer;
  function onTap(x) {
    const now = Date.now();
    const w = playerWidth();
    const zone = x < w / 3 ? -1 : x > (2 * w) / 3 ? 1 : 0;
    if (now - lastTap < 280 && zone) {
      clearTimeout(tapTimer);
      lastTap = 0;
      video.currentTime = Math.min(Math.max(video.currentTime + zone * 10, 0), video.duration || 0);
      toast(zone > 0 ? '+10s' : '−10s', 600);
      return;
    }
    lastTap = now;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => {
      if (els.player.classList.contains('idle') && !video.paused) showChrome();
      else togglePlay();
    }, zone ? 280 : 0);
  }

  // ---------- buttons ----------
  $('btn-back').onclick = () => { exitFullscreen(); const s = series; navigate(s ? seriesHash(s) : '#/', true); };
  $('sp-back').onclick = () => navigate('#/', true);
  // Fill in the top bar once the title has scrolled under it.
  $('series-page').addEventListener('scroll', () => {
    const page = $('series-page');
    $('sp-bar').classList.toggle('solid', page.scrollTop > page.querySelector('.series-hero').offsetHeight - 90);
  }, { passive: true });
  $('btn-next').onclick = () => go(1);
  $('btn-prev').onclick = () => go(-1);
  $('btn-eps').onclick = openSheet;
  $('btn-fit').onclick = () => {
    settings.fill = !settings.fill;
    els.player.classList.toggle('fill', settings.fill);
    saveSettings();
    toast(settings.fill ? 'Fill screen' : 'Fit to screen', 900);
  };
  els.rotate.onclick = () => {
    settings.rotate = !settings.rotate;
    saveSettings();
    updateOrientation();
    toast(settings.rotate ? 'Sideways videos: rotate to fill screen' : 'Sideways videos: keep upright', 1500);
    showChrome();
  };
  $('btn-fs').onclick = () => (isFullscreen() ? exitFullscreen() : enterFullscreen(false));
  els.speed.textContent = settings.speed + '×';
  els.speed.onclick = () => {
    settings.speed = SPEEDS[(SPEEDS.indexOf(settings.speed) + 1) % SPEEDS.length];
    video.playbackRate = settings.speed;
    els.speed.textContent = settings.speed + '×';
    saveSettings();
    showChrome();
  };
  els.autoplay.checked = settings.autoNext;
  els.autoplay.onchange = () => { settings.autoNext = els.autoplay.checked; saveSettings(); };
  els.sheet.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); });

  function openSheet() {
    const p = read(progressKey(series));
    els.epGrid.innerHTML = '';
    series.episodes.forEach((ep, i) => {
      const b = document.createElement('button');
      const f = (p.frac || {})[i] || 0;
      b.textContent = i + 1;
      if (i === idx) b.className = 'current';
      else if (f > 0.9) b.className = 'watched';
      if (f > 0 && f <= 0.9) b.innerHTML += `<i style="width:${f * 100}%"></i>`;
      b.onclick = () => { closeSheet(); if (i !== idx) { saveProgress(true); loadEpisode(i, 0, i > idx ? 1 : -1); } };
      els.epGrid.appendChild(b);
    });
    els.sheet.hidden = false;
    showChrome(true);
    els.epGrid.querySelector('.current')?.scrollIntoView({ block: 'center' });
  }
  function closeSheet() { els.sheet.hidden = true; scheduleIdle(); }

  // Keyboard (desktop)
  document.addEventListener('keydown', (e) => {
    if (!series) return;
    if (e.key === 'ArrowDown' || e.key === 'PageDown') go(1);
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') go(-1);
    else if (e.key === ' ' || e.key === 'k') togglePlay();
    else if (e.key === 'ArrowRight') video.currentTime += 10;
    else if (e.key === 'ArrowLeft') video.currentTime -= 10;
    else if (e.key === 'f') $('btn-fs').click();
    else if (e.key === 'm') els.mute.click();
    else return;
    e.preventDefault();
    showChrome();
  });

  // ---------- subtitles (made by tools/subtitles.py) ----------
  // On by default; turning them off is remembered per series (some series have subtitles
  // burned into the picture already).
  const subsOn = () => !!series && !settings.subsOff[series.id];
  // Drawn by the page instead of a <track> element: on iPhone, adding a <track> made the
  // video fail to load ("error 4"). Reading the .vtt ourselves also keeps subtitles turning
  // with the picture for sideways videos.
  let cues = [];
  let subsToken = 0;
  function parseVtt(text) {
    const secs = (t) => t.split(':').reduce((acc, x) => acc * 60 + parseFloat(x), 0);
    const out = [];
    for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
      const rows = block.split('\n');
      const k = rows.findIndex((r) => r.includes('-->'));
      if (k < 0) continue;
      const [a, b] = rows[k].split('-->').map((x) => x.trim().split(/\s+/)[0]);
      const text = rows.slice(k + 1).join('\n').trim();
      if (text) out.push({ start: secs(a), end: secs(b), text });
    }
    return out;
  }
  function setSubtitles(ep) {
    const token = ++subsToken;
    cues = [];
    els.subs.textContent = '';
    els.cc.hidden = !ep.subs;
    applySubtitleMode();
    if (!ep.subs) return;
    fetch(ep.subs)
      .then((r) => (r.ok ? r.text() : ''))
      .then((text) => { if (token === subsToken) { cues = parseVtt(text); renderSubtitle(); } })
      .catch(() => {});
  }
  function renderSubtitle() {
    const t = video.currentTime;
    const cue = subsOn() ? cues.find((c) => t >= c.start && t < c.end) : null;
    const text = cue ? cue.text : '';
    if (els.subs.textContent !== text) els.subs.textContent = text;
    els.subs.hidden = !text;
  }
  ['timeupdate', 'seeked', 'emptied'].forEach((e) => video.addEventListener(e, renderSubtitle));
  function applySubtitleMode() {
    els.cc.classList.toggle('off', !subsOn());
    renderSubtitle();
  }
  els.cc.onclick = () => {
    if (subsOn()) settings.subsOff[series.id] = true;
    else delete settings.subsOff[series.id];
    saveSettings();
    applySubtitleMode();
    toast(subsOn() ? 'Subtitles on' : 'Subtitles off', 900);
    showChrome();
  };

  // ---------- volume ----------
  // iPhone ignores video.volume (it stays 1; the side buttons own the volume), so there the
  // sound is sent through Web Audio, where a gain node can turn it down. Other browsers use
  // video.volume. Mute uses video.muted, which works everywhere.
  const VOL_HIGH = 'M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z';
  const VOL_LOW = 'M18.5 12A4.5 4.5 0 0 0 16 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z';
  const VOL_OFF = 'M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z';
  const volumeWritable = (() => { const v = document.createElement('video'); v.volume = 0.5; return v.volume === 0.5; })();
  let audioCtx = null, gain = null;
  function ensureGain() {
    if (volumeWritable) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) {
      if (settings.volume >= 1) return; // leave the audio alone until it's actually turned down
      try {
        if (navigator.audioSession) navigator.audioSession.type = 'playback'; // keep sound with the silent switch on
        audioCtx = new AC();
        gain = audioCtx.createGain();
        gain.gain.value = settings.volume;
        audioCtx.createMediaElementSource(video).connect(gain);
        gain.connect(audioCtx.destination);
      } catch (e) {
        console.error('volume control unavailable', e);
        audioCtx = gain = null;
        return;
      }
    }
    if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
  }
  function applyVolume() {
    const v = settings.volume, pct = Math.round(v * 100);
    video.muted = settings.muted;
    if (volumeWritable) video.volume = v;
    else { ensureGain(); if (gain) gain.gain.value = v; }
    els.vol.value = pct;
    els.vol.style.setProperty('--v', pct + '%');
    els.volPct.textContent = settings.muted ? 'Muted' : pct + '%';
    const d = settings.muted || v === 0 ? VOL_OFF : v < 0.5 ? VOL_LOW : VOL_HIGH;
    els.volBtn.querySelector('path').setAttribute('d', d);
    els.mute.querySelector('path').setAttribute('d', d);
    els.mute.setAttribute('aria-label', settings.muted ? 'Unmute' : 'Mute');
  }
  function setVolumeRow(open) {
    els.volRow.hidden = !open;
    els.volBtn.setAttribute('aria-expanded', String(open));
    els.player.classList.toggle('vol-open', open);
  }
  els.volBtn.onclick = () => { setVolumeRow(els.volRow.hidden); showChrome(); };
  els.mute.onclick = () => {
    settings.muted = !settings.muted;
    if (!settings.muted && settings.volume === 0) settings.volume = 0.5;
    applyVolume();
    saveSettings();
    if (els.volRow.hidden) toast(settings.muted ? 'Muted' : 'Sound on', 900);
    showChrome();
  };
  els.vol.addEventListener('input', () => {
    settings.volume = els.vol.value / 100;
    if (settings.volume > 0) settings.muted = false;
    applyVolume();
    showChrome();
  });
  els.vol.addEventListener('change', saveSettings);
  // iPhone pauses the audio engine in the background; wake it with the video.
  video.addEventListener('play', ensureGain);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !video.paused) ensureGain(); });
  applyVolume();

  // ---------- sideways (landscape) videos ----------
  // A 16:9 video on a phone held upright is a thin strip. If the video is wider than tall
  // and the screen is taller than wide, turn the whole player 90° so it fills the screen;
  // the viewer just turns the phone. If the phone itself is already in landscape (rotation
  // unlocked, or Android full screen locked to landscape), nothing needs rotating.
  let rotated = false;
  const isLandscapeVideo = () => video.videoWidth > video.videoHeight;
  function updateOrientation() {
    const landscapeVideo = !!series && isLandscapeVideo();
    els.rotate.hidden = !landscapeVideo;
    // Android full screen: ask the OS to turn the screen instead of rotating with CSS.
    if (document.fullscreenElement && screen.orientation?.lock) {
      screen.orientation.lock(landscapeVideo && settings.rotate ? 'landscape' : 'portrait').catch(() => {});
    }
    const portraitScreen = window.innerHeight > window.innerWidth;
    const next = landscapeVideo && settings.rotate && portraitScreen;
    if (next !== rotated) {
      rotated = next;
      els.player.classList.toggle('rotated', rotated);
    }
  }
  window.addEventListener('resize', updateOrientation);
  screen.orientation?.addEventListener?.('change', updateOrientation);
  document.addEventListener('fullscreenchange', updateOrientation);

  // ---------- fullscreen ----------
  const isStandalone = () => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone;
  const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement || video.webkitDisplayingFullscreen);
  const pageFsSupported = () => {
    const el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen) && (document.fullscreenEnabled || document.webkitFullscreenEnabled);
  };

  // quiet = automatic attempt when a series opens; only the button shows messages / falls back.
  function enterFullscreen(quiet) {
    if (isStandalone()) {
      if (!quiet) toast('Already running as a full-screen app', 2000);
      return;
    }
    if (pageFsSupported()) {
      // Android Chrome, desktop, iPad: the whole page (with swipe controls) goes full screen.
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      Promise.resolve(req.call(el, { navigationUI: 'hide' }))
        .then(updateOrientation)
        .catch((err) => {
          if (quiet) return;
          if (!nativeVideoFullscreen()) toast('Full screen blocked: ' + (err?.message || err), 3500);
        });
    } else if (!quiet) {
      // iPhone Safari: no page full screen. The built-in full-screen player ignores our
      // rotation and would show a sideways video as a small strip on an upright screen,
      // so for a rotated video keep our own player and explain the Home Screen option.
      if (rotated) showHelp(true);
      else if (!nativeVideoFullscreen()) showHelp();
    }
  }

  // iPhone native player. Episodes still auto-advance inside it (see loadEpisode).
  function nativeVideoFullscreen() {
    if (!video.webkitEnterFullscreen) return false;
    if (video.readyState < 1) { toast('Wait for the video to load, then try again', 2000); return true; }
    try {
      video.webkitEnterFullscreen();
      if (!localStorage.getItem('swp:hinted')) {
        localStorage.setItem('swp:hinted', '1');
        setTimeout(showHelp, 600);
      }
      return true;
    } catch { return false; }
  }

  function exitFullscreen() {
    if (video.webkitDisplayingFullscreen) return video.webkitExitFullscreen?.();
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    }
  }

  // One-time help panel explaining the iPhone Home Screen app (the only true full-screen mode on iPhone).
  function showHelp(sideways) {
    if (document.getElementById('fs-help')) return;
    const d = document.createElement('div');
    d.id = 'fs-help';
    d.className = 'fs-help';
    d.innerHTML = `
      <div class="fs-help-card">
        <b>Full screen on iPhone</b>
        <p>${sideways
          ? "This video is already turned to fill the screen. iPhone's own full-screen player can't keep it sideways while your rotation lock is on, so for full screen without Safari's bars:"
          : "Safari can't hide its own bars. For a true full-screen player:"}</p>
        <ol>
          <li>Tap the <b>Share</b> button in Safari</li>
          <li>Choose <b>Add to Home Screen</b> (keep "Open as Web App" on)</li>
          <li>Open <b>Afterglow</b> from the new icon</li>
        </ol>
        ${sideways ? '<p>Or turn off <b>Rotation Lock</b> in Control Center, turn the phone sideways, then tap full screen again.</p>' : ''}
        <button type="button">Got it</button>
      </div>`;
    d.querySelector('button').onclick = () => d.remove();
    els.player.appendChild(d);
  }

  // ---------- keep screen awake ----------
  let wakeLock = null;
  async function requestWakeLock() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => (wakeLock = null)); } } catch {}
  }
  function releaseWakeLock() { wakeLock?.release().catch(() => {}); wakeLock = null; }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && series && !video.paused) requestWakeLock();
    if (document.visibilityState === 'hidden') saveProgress(true);
  });
  window.addEventListener('pagehide', () => saveProgress(true));

  // ---------- lock-screen / headphone controls ----------
  function updateMediaSession() {
    if (!('mediaSession' in navigator) || !series) return;
    const ep = series.episodes[idx];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: epLabel(idx), artist: series.title, album: `${idx + 1} / ${series.episodes.length}`,
      artwork: [{ src: location.origin + ep.poster, sizes: '360x640', type: 'image/jpeg' }],
    });
  }
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    const set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch {} };
    set('play', play);
    set('pause', () => video.pause());
    set('nexttrack', () => go(1));
    set('previoustrack', () => go(-1));
    set('seekforward', () => (video.currentTime += 10));
    set('seekbackward', () => (video.currentTime -= 10));
    set('seekto', (d) => (video.currentTime = d.seekTime));
  }

  window.addEventListener('popstate', handleRoute);
  loadLibrary().then(handleRoute).catch(() => {
    showScreen('home');
    $('home-empty').hidden = false;
    $('home-empty').textContent = 'Could not reach the Mac. Check that the server is running, then reload.';
  });
})();
