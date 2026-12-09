const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const audio = document.getElementById('a');
const $ = id => document.getElementById(id);
let lines = [];           // {t, end, words:[{w,t0,t1,x,y}]}
let curIdx = -1;
// ---------- settings ----------
const DEF = { lineStyle: 'auto', lineW: 1.2, autoLight: false, lang: 'auto', accent: '#ff6a4d', fontScale: 1, glow: 1, motion: 1, stars: true, brand: true, onTop: false, source: 'auto' };
let S = Object.assign({}, DEF, JSON.parse(localStorage.getItem('settings') || '{}'));
let AC = {};
const FONT = "'Segoe UI','Noto Sans','Yu Gothic UI','Microsoft YaHei UI','Malgun Gothic','Nirmala UI','Leelawadee UI',system-ui,sans-serif";
const langCode = () => { const l = S.lang && S.lang !== 'auto' ? S.lang : (navigator.language || 'en').slice(0, 2); return I18N[l] ? l : 'en'; };
const t_ = k => (I18N[langCode()][k] || I18N.en[k] || k);
function applyLang(){
  const code = langCode();
  document.documentElement.lang = code; document.documentElement.dir = ['ar','fa','he','ur'].includes(code) ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i]').forEach(e => e.textContent = t_(e.dataset.i));
  const sel = $('lang'); if (!sel.options.length) {
    sel.innerHTML = '<option value="auto">Auto (system)</option>' + Object.keys(I18N).map(c => `<option value="${c}">${I18N[c].name}</option>`).join('');
  }
  sel.value = S.lang || 'auto';
  const first = $('source').options[0]; if (first) first.textContent = t_('auto');
  $('play').textContent = (sysMode ? '' : audio.paused) ? t_('play') : t_('pause');
  if (!sys.key && !lines.length) $('status').textContent = t_(sysMode ? 'waiting' : 'begin');
}
function hex2rgb(h){ const n = parseInt(h.slice(1), 16); return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 }; }
function setAccent(c){
  AC = { ...c, light: `rgb(${Math.round(c.r + (255 - c.r) * .3)},${Math.round(c.g + (255 - c.g) * .3)},${Math.round(c.b + (255 - c.b) * .3)})` };
  $('glow').style.boxShadow = `inset 0 0 90px 8px rgba(${c.r},${c.g},${c.b},${0.45 * S.glow})`;
}
function hsl2rgb(h){ const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (0.6 - 0.35 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return { r: f(0), g: f(8), b: f(4) }; }
function applySettings(){
  localStorage.setItem('settings', JSON.stringify(S));
  setAccent(hex2rgb(S.accent));
  document.documentElement.style.setProperty('--accent', S.accent);
  document.querySelectorAll('input[type=range]').forEach(i => i.style.accentColor = S.accent);
  document.body.classList.toggle('nobrand', !S.brand);
  window.api.setOnTop(S.onTop);
  $('lstyle').value = S.lineStyle; $('lwidth').value = S.lineW; $('lwv').textContent = S.lineW; $('autolight').checked = S.autoLight;
  $('accent').value = S.accent; $('fscale').value = S.fontScale; $('glow2').value = S.glow; $('motion').value = S.motion;
  $('stars').checked = S.stars; $('brandchk').checked = S.brand; $('ontop').checked = S.onTop;
  applyLang();
  $('fsv').textContent = S.fontScale + 'x'; $('glv').textContent = S.glow; $('mov').textContent = S.motion;
}
let sysMode = false, sys = { base: 0, wall: 0, playing: false, key: '' };
let offset = parseFloat(localStorage.getItem('offset') || '0');
function getTime(){
  const t = !sysMode ? audio.currentTime
    : sys.playing ? sys.base + (Date.now() - sys.wall) / 1000 : sys.base;
  return t + offset;
}
function setOffset(v){
  offset = Math.round(v * 100) / 100; localStorage.setItem('offset', offset);
  if ($('offs')) { $('offs').value = offset; $('offv').textContent = offset; }
  $('off').textContent = (offset > 0 ? '+' : '') + offset.toFixed(2).replace(/0$/, '') + 's';
}
// background starfield
const bg = Array.from({ length: 140 }, (_, i) => { const r = rng(i * 31 + 7); return { x: r(), y: r(), s: r() * 1.4 + 0.3, p: r() * 6 }; });
function drawBg(t, cam){
  if (!S.stars) return;
  for (const s of bg) {
    ctx.fillStyle = `rgba(200,205,255,${0.15 + 0.2 * Math.sin(t * 0.0008 + s.p)})`;
    ctx.fillRect(s.x * innerWidth + cam.x * s.s * 0.3, s.y * innerHeight + cam.y * s.s * 0.3, s.s, s.s);
  }
}

function resize(){ cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; }
addEventListener('resize', () => { resize(); layout(); }); resize();

// ---------- LRC ----------
const seg = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
const NOSPACE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff]/;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
function splitWords(s){
  let ws = (NOSPACE.test(s) && seg) ? [...seg.segment(s)].filter(x => x.isWordLike).map(x => x.segment) : s.split(/\s+/);
  ws = ws.map(w => w.replace(/[\p{P}\p{S}]/gu, '').toLocaleLowerCase()).filter(Boolean);
  return ws.length ? ws : [s];
}
function parseLrc(text){
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const m = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const txt = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (!m.length || !txt) continue;
    for (const g of m) out.push({ t: +g[1] * 60 + +g[2], text: txt });
  }
  out.sort((a, b) => a.t - b.t);
  return out.map((l, i) => {
    const end = i + 1 < out.length ? out[i + 1].t : l.t + 4;
    const ws = splitWords(l.text);
    const dur = Math.min(end - l.t, 0.45 * ws.length + 0.8);
    return { t: l.t, end, rtl: RTL.test(l.text), words: ws.map((w, k) => ({
      w,
      t0: l.t + dur * k / ws.length, t1: l.t + dur * (k + 1) / ws.length })) };
  });
}

// seeded random so each line has a stable shape
function rng(seed){ return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function layout(){
  const W = innerWidth, H = innerHeight;
  lines.forEach((ln, i) => {
    const r = rng(i * 977 + 13);
    let x = W * (0.2 + r() * 0.1), y = H * (0.3 + r() * 0.35);
    const n = ln.words.length, step = (W * 0.6) / Math.max(n, 1);
    const near = [...(lines[i - 1] ? lines[i - 1].words : []), ...(lines[i - 2] ? lines[i - 2].words : [])];
    const clash = (px, py, own) => [...near, ...own].some(o => o.x !== undefined && Math.abs(o.x - px) < 110 && Math.abs(o.y - py) < 46);
    ln.words.forEach((wd, k) => {
      let px, py;
      for (let tries = 0; tries < 25; tries++) {                 // re-roll until the word does not sit on another word
        px = Math.max(60, Math.min(W - 60, x + k * step * (0.7 + r() * 0.6) + (tries ? (r() - 0.5) * 140 : 0)));
        py = Math.max(80, Math.min(H - 140, y + (r() - 0.5) * H * 0.4 + (tries ? (r() - 0.5) * H * 0.3 : 0)));
        if (!clash(px, py, ln.words.slice(0, k))) break;
      }
      wd.x = px; wd.y = py;
    });
    if (ln.rtl) ln.words.forEach(wd => wd.x = W - wd.x);   // right-to-left scripts read from the right
    ln.links = [];
    for (let k = 1; k < n; k++) ln.links.push([k - 1, k]);
    for (let k = 0; k < n - 2; k++) if (r() < 0.35) ln.links.push([k, k + 2]);
  });
}

function setLyrics(text){
  lines = parseLrc(text); curIdx = -1; layout();
  $('status').textContent = lines.length ? '' : 'No synced lyrics found - use "Load .lrc"';
}

let fetchToken = 0, lastTrack = null;
const cacheGet = k => { try { return (JSON.parse(localStorage.getItem('lyr') || '{}'))[k]; } catch { return null; } };
function cacheSet(k, v){ try { const c = JSON.parse(localStorage.getItem('lyr') || '{}'); c[k] = v;
  const ks = Object.keys(c); if (ks.length > 80) delete c[ks[0]]; localStorage.setItem('lyr', JSON.stringify(c)); } catch {} }
const fmtTs = t => `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]`;
function spread(plain, dur){                                          // no timestamps: spread lines across the song
  const ls = plain.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const total = dur > 0 ? dur : 200, start = Math.min(12, total * 0.06), step = (total - start - 6) / Math.max(1, ls.length);
  return ls.map((l, i) => fmtTs(start + i * step) + l).join('\n');
}
async function fetchLyrics(name, artist, dur, retry = 0){
  lastTrack = { name, artist, dur };
  const token = ++fetchToken, enc = encodeURIComponent, key = (artist + '|' + name).toLowerCase();
  const cached = cacheGet(key);
  if (cached) { setLyrics(cached); $('status').textContent = t_('synced'); return; }
  $('status').textContent = retry ? t_('finding') + ' (' + retry + ')' : t_('finding');
  const clean = s => (s || '')
    .replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ')
    .replace(/\s[-\u2013\u2014|]\s*(\d{4}\s*)?(remaster(ed)?|live|remix|radio edit|single version|acoustic|explicit|clean).*$/i, '')
    .replace(/\b(feat|ft|featuring)\.?\s.*$/i, '')
    .replace(/official\s*(music\s*)?(video|audio)|lyric\s*video|lyrics?|\bhd\b|\bhq\b|\b4k\b|\bmv\b|\s-\sTopic|\s*VEVO/gi, '')
    .replace(/\s+/g, ' ').trim();
  const n = clean(name), a = clean(artist).split(/\s*(?:,|&| x |;)\s*/i)[0];
  const parts = n.split(/\s[-\u2013\u2014]\s/);                       // YouTube: "Artist - Song"
  const combos = [];                                                  // [artist, track] guesses
  if (a) combos.push([a, n]);
  if (parts.length >= 2) combos.push([parts[0], parts.slice(1).join(' ')]);
  if (a && parts.length >= 2) combos.push([a, parts.slice(1).join(' ')]);
  const tries = combos.map(([ar, tr]) => 'track_name=' + enc(tr) + '&artist_name=' + enc(ar));
  tries.push('q=' + enc((a + ' ' + n).trim()), 'q=' + enc(n));
  const found = (lrc, plainText) => { /* returns true when something was shown */
    if (lrc) { setLyrics(lrc); cacheSet(key, lrc); $('status').textContent = t_('synced'); return true; }
    return false; };
  let plain = null;
  // 1) exact match (best timing)
  for (const [ar, tr] of combos) {
    const o = await window.api.fetchJson('https://lrclib.net/api/get?artist_name=' + enc(ar) + '&track_name=' + enc(tr) + (dur > 0 ? '&duration=' + Math.round(dur) : ''));
    if (token !== fetchToken) return;
    if (o && o.syncedLyrics && found(o.syncedLyrics)) return;
    if (o && o.plainLyrics && !plain) plain = o.plainLyrics;
  }
  // 2) searches
  for (const q of tries) {
    const list = await window.api.searchLyrics(q);
    if (token !== fetchToken) return;
    const synced = list.filter(x => x.syncedLyrics);
    if (synced.length) {
      if (dur > 0) synced.sort((x, y) => Math.abs((x.duration || 0) - dur) - Math.abs((y.duration || 0) - dur));
      if (found(synced[0].syncedLyrics)) return;
    }
    if (!plain) { const p = list.find(x => x.plainLyrics); if (p) plain = p.plainLyrics; }
  }
  // 3) unsynced fallbacks, timing estimated
  if (!plain) for (const [ar, tr] of combos) {
    const o = await window.api.fetchJson('https://api.lyrics.ovh/v1/' + enc(ar) + '/' + enc(tr));
    if (token !== fetchToken) return;
    if (o && o.lyrics) { plain = o.lyrics; break; }
  }
  if (plain) { setLyrics(spread(plain, dur)); $('status').textContent = t_('approx'); return; }
  lines = [];
  $('status').textContent = t_('nolyrics') + ' - ' + t_('retry');
  if (retry < 3) setTimeout(() => { if (token === fetchToken) fetchLyrics(name, artist, dur, retry + 1); }, [8000, 20000, 45000][retry]);
}
$('status').onclick = () => { if (lastTrack) fetchLyrics(lastTrack.name, lastTrack.artist, lastTrack.dur); };
$('status').style.cursor = 'pointer';

// ---------- drawing ----------
function star(x, y, r, color){
  ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, rad = i % 2 ? r * 0.28 : r;
    ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath(); ctx.fill();
}

const ease = x => x < 0 ? 0 : x > 1 ? 1 : 1 - Math.pow(1 - x, 3);
const cam = { x: 0, y: 0 };
let animT = 0;   // animation clock: stops while music is paused
let lastNow = performance.now();

function frame(){
  const now = performance.now(), dt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
  const k = rate => 1 - Math.exp(-rate * dt);          // frame-rate independent smoothing
  const playing = sysMode ? sys.playing : !audio.paused;
  if (playing) animT += dt;
  document.body.classList.toggle('paused', !playing && !!(sys.key || audio.src));
  if (S.autoLight) { setAccent(hsl2rgb((animT * 14) % 360)); document.documentElement.style.setProperty('--accent', AC.light); }
  const d = devicePixelRatio, t = getTime();
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  let idx = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i].t <= t) idx = i; else break;
  curIdx = idx;

  // camera glides toward the word being sung
  let tx = 0, ty = 0;
  if (idx >= 0) {
    const ln = lines[idx];
    const w = ln.words.find(w => t >= w.t0 && t < w.t1) || ln.words.filter(w => t >= w.t0).pop();
    if (w) { tx = (innerWidth / 2 - w.x) * 0.3; ty = (innerHeight / 2 - w.y) * 0.3; }
  }
  tx *= S.motion; ty *= S.motion;
  cam.x += (tx - cam.x) * k(1.6); cam.y += (ty - cam.y) * k(1.6);
  drawBg(animT * 1000, cam);

  ctx.save(); ctx.translate(cam.x, cam.y);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const sec = animT;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i], age = idx - i;
    const target = (age >= 0 && age <= 2) ? [1, 0.35, 0.12][age] : 0;
    ln.alpha = (ln.alpha || 0) + (target - (ln.alpha || 0)) * k(target > (ln.alpha || 0) ? 6 : 2.2);
    if (ln.alpha < 0.01) continue;
    const base = ln.alpha;
    ln.words.forEach((wd, wi) => {
      // gentle floating drift
      wd.dx = Math.sin(sec * 0.6 + i * 1.7 + wi) * 5 * S.motion; wd.dy = Math.cos(sec * 0.5 + i + wi * 1.3) * 5 * S.motion;
      const sung = t >= wd.t0;
      wd.a = (wd.a || 0) + ((sung && age >= 0 ? 1 : 0) - (wd.a || 0)) * k(7);
      const active = age === 0 && t >= wd.t0 && t < wd.t1;
      wd.s = (wd.s || 0) + ((active ? 1 : 0) - (wd.s || 0)) * k(10);
    });
    for (const [a, b] of ln.links) {
      const A = ln.words[a], B = ln.words[b];
      const lp = ease(B.a || 0); if (lp < 0.01) continue;
      const ax = A.x + A.dx, ay = A.y + A.dy, bx = B.x + B.dx, by = B.y + B.dy;
      const ex = ax + (bx - ax) * lp, ey = ay + (by - ay) * lp;
      const drawing = lp < 0.98;                                   // line is still being drawn: extra bright
      const style = S.lineStyle === 'auto' ? ['solid', 'wavy', 'dashed', 'dotted'][(i + a) % 4] : S.lineStyle;
      ctx.save();
      ctx.shadowColor = `rgba(${AC.r},${AC.g},${AC.b},${Math.min(1, 0.95 * base * S.glow)})`;
      ctx.shadowBlur = (drawing ? 22 : 12) * S.glow;
      ctx.strokeStyle = drawing ? AC.light : `rgba(225,228,250,${0.78 * base})`;
      ctx.lineWidth = (drawing ? 2.6 : 1.7) * S.lineW; ctx.lineCap = 'round';
      if (style === 'dashed') { ctx.setLineDash([10 * S.lineW, 8]); ctx.lineDashOffset = -sec * 16; }
      if (style === 'dotted') { ctx.setLineDash([0.1, 7 * S.lineW + 3]); ctx.lineWidth *= 1.6; ctx.lineDashOffset = -sec * 10; }
      ctx.beginPath(); ctx.moveTo(ax, ay);
      if (style === 'wavy') {
        const len = Math.hypot(ex - ax, ey - ay), nx = -(ey - ay) / (len || 1), ny = (ex - ax) / (len || 1), N = Math.max(6, Math.round(len / 10));
        for (let n = 1; n <= N; n++) { const u = n / N, o = Math.sin(u * len / 14 - sec * 3) * 4.5 * Math.sin(Math.PI * u);
          ctx.lineTo(ax + (ex - ax) * u + nx * o, ay + (ey - ay) * u + ny * o); }
      } else ctx.lineTo(ex, ey);
      ctx.stroke(); ctx.setLineDash([]);
      if (lp > 0.98 && base > 0.3) {                              // light pulse travelling along the line
        const u = (sec * 0.45 + (a * 0.31 + b * 0.17 + i * 0.13)) % 1;
        const px = ax + (bx - ax) * u, py = ay + (by - ay) * u;
        ctx.shadowBlur = 16 * S.glow; ctx.fillStyle = `rgba(255,255,255,${0.9 * base})`;
        ctx.beginPath(); ctx.arc(px, py, 2.3, 0, 6.283); ctx.fill();
      }
      ctx.restore();
    }
    for (const wd of ln.words) {
      const a = ease(wd.a || 0); if (a < 0.01) continue;
      const x = wd.x + wd.dx, y = wd.y + wd.dy, s = wd.s;
      if (s > 0.02) {
        const pulse = 1 + 0.08 * Math.sin(sec * 5);
        const g = ctx.createRadialGradient(x, y, 0, x, y, 80 * pulse);
        g.addColorStop(0, `rgba(${AC.r},${AC.g},${AC.b},${Math.min(1, 0.55 * s * S.glow)})`); g.addColorStop(1, `rgba(${AC.r},${AC.g},${AC.b},0)`);
        ctx.fillStyle = g; ctx.fillRect(x - 90, y - 90, 180, 180);
      }
      const r = (5 + 5 * s) * (0.4 + 0.6 * a);
      star(x, y, r, s > 0.5 ? AC.light : `rgba(220,225,255,${base * a})`);
      ctx.font = `${s > 0.5 ? 600 : 400} ${(13 + 22 * s) * S.fontScale}px ${FONT}`;
      ctx.fillStyle = `rgba(235,236,250,${(0.8 + 0.2 * s) * base * a})`;
      ctx.fillText(wd.w, x, y + (16 + 10 * s) * S.fontScale + (1 - a) * 10);
    }
  }
  ctx.restore();
  if (!sysMode && (!audio.paused || audio.duration)) $('seek').value = (audio.currentTime / audio.duration) * 1000 || 0;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- controls ----------
async function openSong(){
  const f = await window.api.openAudio(); if (!f) return;
  audio.src = 'file:///' + f.path.replace(/\\/g, '/');
  $('title').textContent = f.name;
  audio.play(); $('play').textContent = t_('pause');
  if (f.lrc) setLyrics(f.lrc); else { lines = []; fetchLyrics(f.name); }
}
$('open').onclick = openSong;
$('lrc').onclick = async () => { const t = await window.api.openLrc(); if (t) setLyrics(t); };
$('play').onclick = () => { audio.paused ? audio.play() : audio.pause(); };
audio.onplay = () => $('play').textContent = t_('pause');
audio.onpause = () => $('play').textContent = t_('play');
$('seek').oninput = e => { audio.currentTime = e.target.value / 1000 * audio.duration; };
addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); $('play').click(); } });
let idle; addEventListener('mousemove', () => { document.body.classList.remove('idle'); clearTimeout(idle);
  idle = setTimeout(() => audio.paused || document.body.classList.add('idle'), 3000); });

// ---------- system "Now Playing" (Spotify, YouTube in Chrome, ...) ----------
$('np').onclick = async () => {
  const ok = await window.api.startNowPlaying();
  if (!ok) { $('status').textContent = t_('winonly'); return; }
  audio.pause(); sysMode = true; $('seek').style.display = 'none'; $('play').style.display = 'none';
  $('status').textContent = t_('waiting');
};
let lastList = '';
const friendly = a => /chrome/i.test(a) ? 'Chrome (YouTube / YouTube Music)' : /spotify/i.test(a) ? 'Spotify' : /msedge/i.test(a) ? 'Edge' :
  /firefox/i.test(a) ? 'Firefox' : /brave/i.test(a) ? 'Brave' : /opera/i.test(a) ? 'Opera' : /youtube|th-ch/i.test(a) ? 'YouTube Music app' : a.replace(/\.exe$/i, '');
function refreshSources(list){
  const sig = list.map(s => s.app + s.title).join('|');
  if (sig === lastList) return; lastList = sig;
  const sel = $('source');
  sel.innerHTML = '<option value="auto">' + t_('auto') + '</option>' +
    [...new Set(list.map(s => s.app))].map(a => `<option value="${a}">${friendly(a)} - ${list.filter(s => s.app === a).map(s => s.title).join(' / ').slice(0, 40)}</option>`).join('');
  sel.value = list.some(s => s.app === S.source) ? S.source : 'auto';
}
function pickSession(list){
  const live = list.filter(s => s.title);
  if (!live.length) return null;
  if (S.source !== 'auto') {
    const own = live.filter(s => s.app === S.source);
    if (own.length) return own.find(s => s.playing) || own[0];
  }
  const playing = live.filter(s => s.playing);
  // stay on the current track while it is still playing (no flapping between tabs)
  const sticky = playing.find(s => s.title + '|' + s.artist === sys.key);
  if (sticky) return sticky;
  if (playing.length) return playing.sort((a, b) => b.updated - a.updated)[0];   // newest playing wins
  return live.find(s => s.title + '|' + s.artist === sys.key) || live[0];
}
let prevRaw = '';
let lastSeen = Date.now(), noSession = 0;
window.api.onNpError(e => { $('status').textContent = 'Media detection error: ' + e; });
window.api.onNowPlaying(list => {
  if (!sysMode) return;
  if (!Array.isArray(list)) list = [list];
  refreshSources(list);
  const d = pickSession(list);
  if (!d) {
    $('title').textContent = '';
    if (++noSession > 6) $('status').textContent = t_('nomusic');
    return;
  }
  noSession = 0;
  const now = Date.now();
  const key = d.title + '|' + d.artist;
  const src = friendly(d.app).split(' (')[0];
  // "updated" can be missing/garbage for some sources: only trust it when it is sane
  const upd = (d.updated > now - 3600000 && d.updated <= now + 5000) ? d.updated : now;
  const raw = d.pos + '|' + d.updated + '|' + d.playing;
  const fresh = raw !== prevRaw; prevRaw = raw;                       // the source gave us new timing info
  const reported = d.pos + (d.playing ? Math.max(0, now - upd) / 1000 : 0);
  if (key !== sys.key) {
    sys.key = key; sys.base = reported; sys.wall = now; sys.playing = d.playing; lines = [];
    $('title').textContent = (d.artist ? d.artist + ' - ' : '') + d.title + '  [' + src + ']';
    fetchLyrics(d.title, d.artist, d.dur);
    return;
  }
  const cur = sys.playing ? sys.base + (now - sys.wall) / 1000 : sys.base;
  if (sys.playing !== d.playing) { sys.base = reported; sys.wall = now; sys.playing = d.playing; }
  else if (fresh && Math.abs(cur - reported) > 1.2) { sys.base = reported; sys.wall = now; }   // seek or real drift only
});

// ---------- settings panel wiring ----------
['#ff6a4d', '#ff4d8d', '#4dc3ff', '#7cff6a', '#ffd24d', '#b583ff', '#ffffff'].forEach(c => {
  const e = document.createElement('span'); e.className = 'sw'; e.style.background = c;
  e.onclick = () => { S.accent = c; applySettings(); }; $('sws').appendChild(e);
});
$('lstyle').onchange = e => { S.lineStyle = e.target.value; applySettings(); };
$('lwidth').oninput = e => { S.lineW = parseFloat(e.target.value); applySettings(); };
$('autolight').onchange = e => { S.autoLight = e.target.checked; applySettings(); };
$('lang').onchange = e => { S.lang = e.target.value; applySettings(); };
const bind = (id, key, conv = parseFloat) => $(id).oninput = e => { S[key] = conv(e.target.value); applySettings(); };
bind('accent', 'accent', v => v); bind('fscale', 'fontScale'); bind('glow2', 'glow'); bind('motion', 'motion');
$('stars').onchange = e => { S.stars = e.target.checked; applySettings(); };
$('brandchk').onchange = e => { S.brand = e.target.checked; applySettings(); };
$('ontop').onchange = e => { S.onTop = e.target.checked; applySettings(); };
$('source').onchange = e => { S.source = e.target.value; sys.key = ''; applySettings(); };
$('offs').oninput = e => setOffset(parseFloat(e.target.value));
$('gear').onclick = () => $('panel').classList.toggle('open');
$('closep').onclick = () => $('panel').classList.remove('open');
$('reset').onclick = () => { S = Object.assign({}, DEF); setOffset(0); applySettings(); };
applySettings();

// ---------- offset, fullscreen, shortcuts, auto start ----------
$('offm').onclick = () => setOffset(offset - 0.25);
$('offp').onclick = () => setOffset(offset + 0.25);
let isFs = false;
const setFs = v => window.api.setFullscreen(v);
$('fs').onclick = () => setFs(!isFs);
window.api.onFullscreen(v => { isFs = v; document.body.classList.toggle('fs', v); $('panel').classList.remove('open'); });
// hold ESC for 1.2s to leave full screen (a quick tap only shows the hint)
let escTimer = null, escStart = 0, escRaf = 0;
function escCancel(){ clearTimeout(escTimer); cancelAnimationFrame(escRaf); escTimer = null; $('holdbar').style.width = '0'; setTimeout(() => !escTimer && $('hold').classList.remove('on'), 1200); }
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !isFs || e.repeat || escTimer) return;
  $('hold').classList.add('on'); escStart = performance.now();
  const step = () => { $('holdbar').style.width = Math.min(100, (performance.now() - escStart) / 12) + '%'; escRaf = requestAnimationFrame(step); };
  step(); escTimer = setTimeout(() => { escCancel(); setFs(false); }, 1200);
});
addEventListener('keyup', e => { if (e.key === 'Escape' && escTimer) escCancel(); });
addEventListener('keydown', e => {
  if (e.key === '[') setOffset(offset - 0.25);
  if (e.key === ']') setOffset(offset + 0.25);
  if ((e.key === 'f' || e.key === 'F11') && !isFs) setFs(true);
});
setOffset(offset);
// start in Now Playing mode automatically (Windows)
window.api.startNowPlaying().then(ok => { if (ok) $('np').click(); });
