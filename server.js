#!/usr/bin/env node
// Afterglow — tiny zero-dependency server for streaming vertical mp4 series to a phone.
// Layout expected:  videos/<Series Name>/<EP01.mp4, EP02.mp4, ...>
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');

const ROOT = __dirname;
const VIDEO_DIR = path.resolve(process.env.VIDEO_DIR || path.join(ROOT, 'videos'));
const PUBLIC_DIR = path.join(ROOT, 'public');
const CACHE_DIR = path.join(ROOT, '.cache');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.vtt': 'text/vtt; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
};
const VIDEO_EXT = new Set(['.mp4', '.m4v', '.mov']);
const naturalSort = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

// Resolve a user-supplied relative path and make sure it stays inside `base`.
function safeJoin(base, rel) {
  const p = path.resolve(base, '.' + path.sep + rel);
  return p === base || p.startsWith(base + path.sep) ? p : null;
}

// ---------- episode durations (ffprobe), cached in .cache/durations.json ----------
const DUR_FILE = path.join(CACHE_DIR, 'durations.json');
let durCache = null;
function loadDurations() {
  if (!durCache) { try { durCache = JSON.parse(fs.readFileSync(DUR_FILE, 'utf8')); } catch { durCache = {}; } }
  return durCache;
}
function probeDuration(file) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
      (err, out) => resolve(err ? null : Math.round(parseFloat(out) * 10) / 10 || null));
  });
}
async function durationOf(file) {
  const cache = loadDurations();
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  const key = path.relative(VIDEO_DIR, file);
  const sig = `${st.size}:${Math.round(st.mtimeMs)}`;
  if (cache[key] && cache[key].sig === sig) return cache[key].d;
  const d = await probeDuration(file);
  if (d) {
    cache[key] = { sig, d };
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFile(DUR_FILE, JSON.stringify(cache), () => {});
  }
  return d;
}

// Series description and episode titles/summaries written by tools/subtitles.py --only info.
function readInfo(seriesId) {
  if (!seriesId) return {};
  try {
    const info = JSON.parse(fs.readFileSync(path.join(VIDEO_DIR, seriesId, 'info.json'), 'utf8'));
    return info && typeof info === 'object' ? info : {};
  } catch { return {}; }
}

async function listSeriesFull() {
  const list = listSeries();
  await Promise.all(list.flatMap((s) => s.episodes.map(async (ep) => {
    ep.duration = await durationOf(path.join(VIDEO_DIR, s.id, ep.file));
  })));
  return list;
}

function listSeries() {
  if (!fs.existsSync(VIDEO_DIR)) return [];
  const series = [];
  const loose = [];
  for (const d of fs.readdirSync(VIDEO_DIR, { withFileTypes: true })) {
    if (d.name.startsWith('.')) continue;
    if (d.isDirectory()) {
      const eps = fs.readdirSync(path.join(VIDEO_DIR, d.name))
        .filter((f) => !f.startsWith('.') && VIDEO_EXT.has(path.extname(f).toLowerCase()))
        .sort(naturalSort);
      if (eps.length) series.push({ id: d.name, title: d.name, episodes: eps });
    } else if (VIDEO_EXT.has(path.extname(d.name).toLowerCase())) {
      loose.push(d.name);
    }
  }
  series.sort((a, b) => naturalSort(a.title, b.title));
  // Videos dropped directly in videos/ show up as their own playlist.
  if (loose.length) series.push({ id: '', title: 'Loose videos', episodes: loose.sort(naturalSort) });
  const url = (s, f) => [s.id, f].filter(Boolean).map(encodeURIComponent).join('/');
  return series.map((s) => {
    const info = readInfo(s.id);
    const epInfo = (info.episodes && typeof info.episodes === 'object') ? info.episodes : {};
    return {
    ...s,
    description: typeof info.description === 'string' ? info.description : null,
    episodes: s.episodes.map((f) => {
      const base = f.slice(0, -path.extname(f).length);
      // English subtitles made by tools/subtitles.py sit next to the video as <name>.en.vtt
      const subsFile = base + '.en.vtt';
      const hasSubs = fs.existsSync(path.join(VIDEO_DIR, s.id, subsFile));
      const e = epInfo[base] || {};
      return {
        file: f,
        name: path.basename(f, path.extname(f)),
        title: typeof e.title === 'string' ? e.title : null,
        summary: typeof e.summary === 'string' ? e.summary : null,
        src: '/media/' + url(s, f),
        poster: '/poster/' + url(s, f),
        hero: '/poster/' + url(s, f) + '?s=hero',
        subs: hasSubs ? '/media/' + url(s, subsFile) : null,
      };
    }),
    };
  });
}

function sendJSON(res, data) {
  const body = JSON.stringify(data);
  res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(body);
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
}

// Stream a file with HTTP Range support (required by iOS Safari for video).
function sendFile(req, res, file, extraHeaders = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return notFound(res);
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', ...extraHeaders };
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : NaN;
      let end = m && m[2] ? parseInt(m[2], 10) : NaN;
      if (isNaN(start)) { start = st.size - (isNaN(end) ? 0 : end); end = st.size - 1; } // suffix range
      if (isNaN(end) || end >= st.size) end = st.size - 1;
      if (!m || start < 0 || start > end || start >= st.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': st.size });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    }
  });
}

// Poster frames, made lazily with ffmpeg and cached. Two sizes: thumb (list rows) and hero
// (full-width backgrounds). The frame comes from the middle of the episode, skipping frames
// that are nearly black or washed out (fades, title cards).
const POSTER_SIZES = { thumb: 360, hero: 960 };
const pendingPosters = new Map();
function frameBrightness(videoFile, t) {
  return new Promise((resolve) => {
    execFile('ffmpeg', ['-v', 'info', '-ss', String(t), '-i', videoFile, '-frames:v', '1',
      '-vf', 'scale=64:-2,signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'],
    (err, _out, errOut) => {
      const m = /YAVG=([\d.]+)/.exec(errOut || '');
      resolve(err || !m ? null : parseFloat(m[1]) / 255);
    });
  });
}
async function pickFrameTime(videoFile) {
  const d = (await durationOf(videoFile)) || 10;
  const tries = [0.4, 0.55, 0.25, 0.7].map((f) => Math.max(0.5, d * f));
  for (const t of tries) {
    const y = await frameBrightness(videoFile, t);
    if (y != null && y > 0.12 && y < 0.85) return t;
  }
  return tries[0];
}
function sendPoster(req, res, videoFile, size) {
  const width = POSTER_SIZES[size] || POSTER_SIZES.thumb;
  const key = Buffer.from(path.relative(VIDEO_DIR, videoFile)).toString('base64url') + `.${width}.jpg`;
  const out = path.join(CACHE_DIR, key);
  const serve = () => sendFile(req, res, out, { 'Cache-Control': 'public, max-age=86400' });
  if (fs.existsSync(out)) return serve();
  if (!fs.existsSync(videoFile)) return notFound(res);
  let job = pendingPosters.get(out);
  if (!job) {
    job = (async () => {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const t = await pickFrameTime(videoFile);
      return new Promise((resolve) => {
        const p = spawn('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', videoFile, '-frames:v', '1',
          '-vf', `scale=${width}:-2`, '-q:v', '4', '-y', out]);
        p.on('error', () => resolve(false));
        p.on('close', (code) => resolve(code === 0));
      });
    })().finally(() => pendingPosters.delete(out));
    pendingPosters.set(out, job);
  }
  job.then((ok) => (ok ? serve() : notFound(res)));
}

const server = http.createServer((req, res) => {
  // Log requests from other devices (the phone), to help diagnose playback problems.
  const from = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (from !== '127.0.0.1' && from !== '::1') {
    res.on('finish', () => console.log(
      `${new Date().toTimeString().slice(0, 8)} ${from} ${req.method} ${req.url}` +
      `${req.headers.range ? ' [' + req.headers.range + ']' : ''} -> ${res.statusCode}`));
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return notFound(res);
  }

  if (pathname === '/api/series') {
    listSeriesFull().then((list) => sendJSON(res, list), () => sendJSON(res, listSeries()));
    return;
  }

  if (pathname.startsWith('/media/')) {
    const file = safeJoin(VIDEO_DIR, pathname.slice('/media/'.length));
    return file ? sendFile(req, res, file) : notFound(res);
  }

  if (pathname.startsWith('/poster/')) {
    const file = safeJoin(VIDEO_DIR, pathname.slice('/poster/'.length));
    const size = new URL(req.url, 'http://x').searchParams.get('s');
    return file ? sendPoster(req, res, file, size) : notFound(res);
  }

  const file = safeJoin(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!file) return notFound(res);
  fs.stat(file, (err, st) => {
    // Unknown routes fall back to the app shell.
    sendFile(req, res, !err && st.isFile() ? file : path.join(PUBLIC_DIR, 'index.html'), { 'Cache-Control': 'no-store' });
  });
});

server.listen(PORT, HOST, () => {
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`Afterglow serving ${VIDEO_DIR}`);
  console.log(`  local:  http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  phone:  http://${ip}:${PORT}   (same Wi-Fi)`);
});
