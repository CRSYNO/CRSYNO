const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const audio = document.getElementById('a');
const $ = id => document.getElementById(id);
let lines = [];           // {t, end, words:[{w,t0,t1,x,y}]}
let curIdx = -1;
// ---------- settings ----------
const DEF = { trans: 'off', trShow: 'sub', vdim: 0.55, rspeed: 1, videoPath: '', mode: 'normal', textAnim: 'auto', theme: 'auto', mStyle: 'auto', beat: true, beatGain: 1, lineStyle: 'auto', lineW: 1.2, autoLight: false, lang: 'auto', accent: '#ff6a4d', fontScale: 1, glow: 1, motion: 1, stars: true, brand: true, onTop: false, source: 'auto' };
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
  $('play').textContent = (sysMode ? !sys.playing : audio.paused) ? t_('play') : t_('pause');
  if (!sys.key && !lines.length) $('status').textContent = t_(sysMode ? 'waiting' : 'begin');
}
function hex2rgb(h){ const n = parseInt(h.slice(1), 16); return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 }; }
// ---------- theme ----------
let TH = {}, isLight = false;
function applyTheme(){
  isLight = S.mode !== 'video' && (S.theme === 'light' || (S.theme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches));
  document.body.classList.toggle('light', isLight);
  TH = isLight ? { star: '70,75,130', line: '50,55,110', dot: '40,40,90', node: '45,50,100', text: '25,27,55' }
               : { star: '200,205,255', line: '225,228,250', dot: '255,255,255', node: '220,225,255', text: '235,236,250' };
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (S.theme === 'auto') applyTheme(); });

// ---------- beat detection (PC audio loopback, or the local file) ----------
const beat = { v: 0, avg: 0, last: 0, an: null, buf: null, ac: null, started: false, fileSrc: null };
function beatConnect(stream, toSpeakers){
  beat.ac = beat.ac || new AudioContext();
  const src = stream instanceof MediaStream ? beat.ac.createMediaStreamSource(stream) : beat.ac.createMediaElementSource(stream);
  beat.an = beat.ac.createAnalyser(); beat.an.fftSize = 1024; beat.an.smoothingTimeConstant = 0.15;
  src.connect(beat.an); if (toSpeakers) beat.an.connect(beat.ac.destination);
  beat.buf = new Uint8Array(beat.an.frequencyBinCount);
}
async function startBeatCapture(){
  if (beat.started || !S.beat) return; beat.started = true;
  try {
    const st = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    st.getVideoTracks().forEach(t => t.stop());
    if (!st.getAudioTracks().length) throw new Error('no audio');
    beatConnect(new MediaStream(st.getAudioTracks()), false);
  } catch { beat.started = false; beat.failed = true; }
}
const ring = [];
function beatUpdate(dt, now){
  if (!S.beat || !beat.an) { beat.v *= Math.exp(-8 * dt); return; }
  beat.an.getByteFrequencyData(beat.buf);
  const e = (beat.buf[1] + beat.buf[2] + beat.buf[3] + beat.buf[4] + beat.buf[5]) / 1275;   // bass energy 0..1
  ring.push(e); if (ring.length > 7) ring.shift();
  const flux = e - Math.min(...ring);                 // sudden rise in bass = a kick/beat onset (works for loud, steady music)
  beat.avg += (flux - beat.avg) * (1 - Math.exp(-2.5 * dt));
  if (flux > beat.avg * (2.0 / S.beatGain) + 0.03 && e > 0.15 && now - beat.last > 230) { beat.v = 1; beat.last = now; }
  beat.v *= Math.exp(-6.5 * dt);
}
const fileUrl = p => 'file:///' + p.replace(/\\/g, '/').split('/').map((s, i) => (i === 0 && /^[A-Za-z]:$/.test(s)) ? s : encodeURIComponent(s)).join('/');
let curVid = '';
function setVideoSrc(){
  const v = $('vid'), want = (S.mode === 'video' && S.videoPath) ? S.videoPath : '';
  if (want === curVid) return; curVid = want;
  if (want) { v.src = fileUrl(want); v.onerror = () => { $('status').textContent = 'Could not play that video'; }; } else { v.removeAttribute('src'); v.load(); }
}
async function pickVideo(){
  const p = await window.api.openVideo(); if (!p) return false;
  S.videoPath = p; S.mode = 'video'; applySettings(); return true;
}
function setAccent(c){
  AC = { ...c, light: `rgb(${Math.round(c.r + (255 - c.r) * .3)},${Math.round(c.g + (255 - c.g) * .3)},${Math.round(c.b + (255 - c.b) * .3)})` };
  $('glow').style.boxShadow = `inset 0 0 90px 8px rgba(${c.r},${c.g},${c.b},${0.45 * S.glow})`;
}
function hsl2rgb(h){ const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (0.6 - 0.35 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return { r: f(0), g: f(8), b: f(4) }; }
function applySettings(){
  localStorage.setItem('settings', JSON.stringify(S));
  setAccent(hex2rgb(S.accent)); applyTheme();
  document.documentElement.style.setProperty('--accent', S.accent);
  document.querySelectorAll('input[type=range]').forEach(i => i.style.accentColor = S.accent);
  document.body.classList.toggle('nobrand', !S.brand);
  window.api.setOnTop(S.onTop);
  $('trans').value = S.trans; $('trshow').value = S.trShow; $('mode').value = S.mode; $('tanim').value = S.textAnim; document.body.classList.toggle('liquid', S.mode === 'liquid'); document.body.classList.toggle('video', S.mode === 'video'); if (typeof lines !== 'undefined' && lines.length && S._lm !== S.mode) { S._lm = S.mode; layout(); }
  $('vdim').value = S.vdim; $('vdv').textContent = S.vdim; $('rspeed').value = S.rspeed; $('rsv').textContent = S.rspeed;
  $('vid').style.filter = `brightness(${1 - S.vdim}) saturate(1.15)`; setVideoSrc();
  $('theme').value = S.theme; $('mstyle').value = S.mStyle; $('beatchk').checked = S.beat; $('bgain').value = S.beatGain; $('bgv').textContent = S.beatGain;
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
    ctx.fillStyle = `rgba(${TH.star},${(0.15 + 0.2 * Math.sin(t * 0.0008 + s.p)) * (1 + beat.v * 1.2 * S.beat)})`;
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
function parseEntries(text){
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const m = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const txt = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (!m.length || !txt) continue;
    for (const g of m) out.push({ t: +g[1] * 60 + +g[2], text: txt });
  }
  return out.sort((a, b) => a.t - b.t);
}
function buildLines(out){
  return out.map((l, i) => {
    const end = i + 1 < out.length ? out[i + 1].t : l.t + 4;
    const ws = splitWords(l.text);
    const dur = Math.min(end - l.t, 0.45 * ws.length + 0.8);
    return { t: l.t, end, text: l.text, rtl: RTL.test(l.text), words: ws.map((w, k) => ({
      w,
      t0: l.t + dur * k / ws.length, t1: l.t + dur * (k + 1) / ws.length })) };
  });
}
const parseLrc = text => buildLines(parseEntries(text));
// seeded random so each line has a stable shape
function rng(seed){ return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function layout(){
  const W = innerWidth, H = innerHeight;
  lines.forEach((ln, i) => {
    const r = rng(i * 977 + 13);
    let x = W * (0.2 + r() * 0.1), y = H * (0.3 + r() * 0.35);
    const n = ln.words.length, step = (W * 0.6) / Math.max(n, 1);
    const near = [...(lines[i - 1] ? lines[i - 1].words : []), ...(lines[i - 2] ? lines[i - 2].words : [])];
    const clash = (px, py, own) => [...near, ...own].some(o => o.x !== undefined && Math.abs(o.x - px) < (S.mode === 'bubble' ? 130 : 110) && Math.abs(o.y - py) < (S.mode === 'bubble' ? 104 : 46));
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
    ln.cx = ln.words.reduce((s, w) => s + w.x, 0) / n; ln.cy = ln.words.reduce((s, w) => s + w.y, 0) / n;
    ln.links = [];
    for (let k = 1; k < n; k++) ln.links.push([k - 1, k]);
    for (let k = 0; k < n - 2; k++) if (r() < 0.35) ln.links.push([k, k + 2]);
  });
}

let entries = [], trToken = 0;
function setLyrics(text){
  entries = parseEntries(text); lines = buildLines(entries); trOut = null; curIdx = -1; capIdx = -2; layout();
  $('status').textContent = lines.length ? '' : 'No synced lyrics found - use "Load .lrc"';
  $('caption').classList.remove('on');
  if (lines.length && S.trans !== 'off') translateLyrics();
}

// ---------- translate to English (any language) ----------
const trGet = k => { try { return (JSON.parse(localStorage.getItem('trc') || '{}'))[k]; } catch { return null; } };
function trSet(k, v){ try { const c = JSON.parse(localStorage.getItem('trc') || '{}'); c[k] = v; const ks = Object.keys(c); if (ks.length > 30) delete c[ks[0]]; localStorage.setItem('trc', JSON.stringify(c)); } catch {} }
async function gtxBatch(texts){                                       // one request per ~1800 characters; maps each piece back to its line by position
  const enc = encodeURIComponent, out = texts.map(() => ''); let lang = '', i = 0;
  while (i < texts.length) {
    let j = i, len = 0; while (j < texts.length && len + texts[j].length + 1 < 1800) { len += texts[j].length + 1; j++; } if (j === i) j = i + 1;
    const chunk = texts.slice(i, j), joined = chunk.join('\n');
    const d = await window.api.fetchJson('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=' + enc(joined));
    if (!d || !Array.isArray(d[0])) return null;
    lang = lang || d[2] || '';
    const offs = []; let acc = 0; chunk.forEach(tx => { offs.push(acc); acc += tx.length + 1; });
    let pos = 0;
    for (const seg of d[0]) {
      if (typeof seg[1] !== 'string') continue;
      let li = 0; for (let q = 0; q < offs.length; q++) if (offs[q] <= pos) li = q;
      out[i + li] += (typeof seg[0] === 'string' ? seg[0] : ''); pos += seg[1].length;
    }
    i = j;
  }
  return { out: out.map(s => s.replace(/\s+/g, ' ').trim()), lang };
}
async function myMemory(texts){                                       // backup translator, 5 lines at a time
  const out = [];
  for (let i = 0; i < texts.length; i += 5) {
    const part = await Promise.all(texts.slice(i, i + 5).map(tx => window.api.fetchJson('https://api.mymemory.translated.net/get?langpair=Autodetect%7Cen&q=' + encodeURIComponent(tx))));
    part.forEach((d, k) => out.push(d && d.responseData ? String(d.responseData.translatedText || '') : texts[i + k]));
  }
  return { out, lang: '' };
}
async function romanize(texts){                                       // same words, written in English letters (one line per request, 6 at a time)
  const enc = encodeURIComponent, out = texts.map(() => ''); let next = 0, lang = '', failed = 0, nonLatin = 0;
  const worker = async () => {
    while (next < texts.length) {
      const i = next++, tx = texts[i];
      if (!/[^\u0000-\u024f\u2000-\u206f]/.test(tx)) { out[i] = tx; continue; }                  // already English letters
      nonLatin++;
      const d = await window.api.fetchJson('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&dt=rm&q=' + enc(tx));
      if (!d || !Array.isArray(d[0])) { failed++; out[i] = tx; continue; }
      lang = lang || d[2] || '';
      let rom = ''; for (const seg of d[0]) if (seg && typeof seg[3] === 'string' && seg[3]) rom = seg[3];
      out[i] = rom || tx;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { out, lang, failed, nonLatin };
}
async function translateLyrics(){
  const token = ++trToken, texts = entries.map(e => e.text), roman = S.trans === 'roman';
  const key = (roman ? 'r|' : 'm|') + texts.length + '|' + texts.slice(0, 3).join('/');
  let res = trGet(key);
  if (!res) {
    $('status').textContent = t_('translating');
    res = roman ? await romanize(texts) : (await gtxBatch(texts) || await myMemory(texts));
    if (token !== trToken) return;
    if (res && res.out && res.out.some(Boolean) && !(res.nonLatin && res.failed === res.nonLatin)) trSet(key, res);
  }
  if (!res || !res.out || (roman && res.nonLatin && res.failed === res.nonLatin)) { $('status').textContent = t_('trfail'); return; }
  if (roman && !res.nonLatin) { $('status').textContent = t_('already'); return; }
  if (!roman && res.lang === 'en') { $('status').textContent = t_('already'); return; }
  $('status').textContent = '';
  trOut = res.out; applyTranslation();
}
let trOut = null;
function applyTranslation(){                                          // rebuild the lyric lines for the chosen option (off / English below / replace)
  if (!entries.length) return;
  if (S.trans === 'off' || !trOut) lines = buildLines(entries);
  else if (S.trShow === 'replace') lines = buildLines(entries.map((e, i) => ({ t: e.t, text: trOut[i] || e.text })));
  else { lines = buildLines(entries); lines.forEach((ln, i) => { ln.en = trOut[i] || ''; }); }
  capIdx = -2; layout();
}
const capEl = () => $('caption');
let capIdx = -2;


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
async function fetchLyrics(name, artist, dur, retry = 0, manual = false){
  const token = ++fetchToken, enc = encodeURIComponent, key = (artist + '|' + name).toLowerCase();
  if (!manual) lastTrack = { name, artist, dur, origKey: key };
  const cached = !manual && cacheGet(key);
  if (cached) { setLyrics(cached); $('status').textContent = t_('synced'); return; }
  $('status').textContent = retry ? t_('finding') + ' (' + retry + ')' : t_('finding');
  const clean = s => (s || '')
    .replace(/\(.*?\)|\[.*?\]|\{.*?\}|【.*?】/g, ' ')
    .replace(/\s[-–—|]\s*(\d{4}\s*)?(remaster(ed)?|live|remix|radio edit|single version|acoustic|explicit|clean|full song|full video|video song|lyrical|lyric video|audio).*$/i, '')
    .replace(/\b(feat|ft|featuring)\.?\s.*$/i, '')
    .replace(/official\s*(music\s*)?(video|audio|lyric video)|lyric\s*video|lyrical\s*video|video\s*song|full\s*(video|song)|lyrics?|\bhd\b|\bhq\b|\b4k\b|\bmv\b|\s-\sTopic|\s*VEVO/gi, '')
    .replace(/[\s\-\u2013\u2014|\u00b7\u2022:,]+$/g, '').replace(/^[\s\-\u2013\u2014|\u00b7\u2022:,]+/g, '')
    .replace(/\s+/g, ' ').trim();
  const n = clean(name), a = clean(artist).split(/\s*(?:,|&| x |;)\s*/i)[0];
  // YouTube titles come as "Artist - Song", "Song | Artist", "Song - Movie | Singer", "Artist 「Song」"...
  const segs = n.split(/\s*[-–—|·•:]\s*|[「」『』《》“”"]/).map(s => s.trim()).filter(s => s.length > 1);
  const combos = [], seen = new Set(), add = (ar, tr) => { const k = (ar + '|' + tr).toLowerCase(); if (tr && !seen.has(k)) { seen.add(k); combos.push([ar, tr]); } };
  if (a) add(a, n);
  if (segs.length >= 2) {
    add(segs[0], segs[1]); add(segs[1], segs[0]);
    for (let j = 2; j < Math.min(segs.length, 4); j++) { add(segs[j], segs[0]); add(segs[0], segs[j]); }      // "Song | Movie | Singer"
    if (a) { add(a, segs[0]); add(a, segs[1]); }
  }
  else if (a) add(a, segs[0] || n);
  const words = n.split(' ').slice(0, 6).join(' ');
  const tries = combos.slice(0, 7).map(([ar, tr]) => 'track_name=' + enc(tr) + '&artist_name=' + enc(ar));
  tries.push('q=' + enc((a + ' ' + n).trim()), 'q=' + enc(n));
  segs.slice(0, 3).forEach(sg => tries.push('q=' + enc(a ? a + ' ' + sg : sg)));
  tries.push('q=' + enc(words), 'track_name=' + enc(segs[0] || n));
  const show = lrc => { setLyrics(lrc); cacheSet(key, lrc); if (lastTrack && lastTrack.origKey) cacheSet(lastTrack.origKey, lrc); $('status').textContent = t_('synced'); };
  let plain = null;
  // 1) exact matches and every search variant at the same time (fast), then pick the best in order of preference
  const [gets, searches] = await Promise.all([
    Promise.all(combos.slice(0, 6).map(([ar, tr]) => window.api.fetchJson('https://lrclib.net/api/get?artist_name=' + enc(ar) + '&track_name=' + enc(tr) + (dur > 0 ? '&duration=' + Math.round(dur) : '')))),
    Promise.all(tries.map(q => window.api.searchLyrics(q)))
  ]);
  if (token !== fetchToken) return;
  for (const o of gets) { if (o && o.syncedLyrics) { show(o.syncedLyrics); return; } if (o && o.plainLyrics && !plain) plain = o.plainLyrics; }
  for (const list of searches) {
    const synced = (list || []).filter(x => x.syncedLyrics);
    if (synced.length) {
      if (dur > 0) synced.sort((x, y) => Math.abs((x.duration || 0) - dur) - Math.abs((y.duration || 0) - dur));
      show(synced[0].syncedLyrics); return;
    }
    if (!plain) { const p = (list || []).find(x => x.plainLyrics); if (p) plain = p.plainLyrics; }
  }
  // 2) unsynced fallbacks, timing estimated
  if (!plain) {
    const os = await Promise.all(combos.slice(0, 3).map(([ar, tr]) => window.api.fetchJson('https://api.lyrics.ovh/v1/' + enc(ar) + '/' + enc(tr))));
    if (token !== fetchToken) return;
    const o = os.find(x => x && x.lyrics); if (o) plain = o.lyrics;
  }
  if (plain) { setLyrics(spread(plain, dur)); $('status').textContent = t_('approx'); return; }
  lines = [];
  $('status').textContent = t_('nolyrics') + ' "' + (n || name).slice(0, 40) + '" - ' + t_('search');
  if (!manual && retry < 2) setTimeout(() => { if (token === fetchToken) fetchLyrics(name, artist, dur, retry + 1); }, [8000, 25000][retry]);
}
// click the status text to search by hand ("Artist - Song")
$('status').onclick = () => {
  const box = $('lsbox'); box.classList.toggle('on');
  if (box.classList.contains('on') && lastTrack) { $('lsq').value = (lastTrack.artist ? lastTrack.artist + ' - ' : '') + lastTrack.name; $('lsq').focus(); $('lsq').select(); }
};
function manualSearch(){
  const q = $('lsq').value.trim(); if (!q) return;
  const m = q.split(/\s[-–—]\s/); const dur = lastTrack ? lastTrack.dur : 0;
  $('lsbox').classList.remove('on');
  if (m.length >= 2) fetchLyrics(m.slice(1).join(' - '), m[0], dur, 0, true); else fetchLyrics(q, '', dur, 0, true);
}
$('lsgo').onclick = manualSearch; $('lsq').onkeydown = e => { if (e.key === 'Enter') manualSearch(); e.stopPropagation(); };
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

// ---------- liquid mode + text animation helpers ----------
const clamp01 = u => Math.max(0, Math.min(1, u));
const eob = u => { u = clamp01(u) - 1; const c1 = 1.70158; return 1 + (c1 + 1) * u * u * u + c1 * u * u; };   // ease out back
const LATIN = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}0-9']+$/u;
function rgb2hue(c){ const r = c.r / 255, g = c.g / 255, b = c.b / 255, mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  if (!d) return 0; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; }
function drawLiquidBg(sec, BT){
  const W = innerWidth, H = innerHeight, base = rgb2hue(AC), R = Math.min(W, H) * 0.42 * (1 + 0.18 * BT);
  ctx.save(); ctx.globalCompositeOperation = isLight ? 'source-over' : 'lighter';
  for (let k = 0; k < 5; k++) {
    const x = W / 2 + Math.cos(sec * 0.17 + k * 1.3) * W * 0.32 + Math.sin(sec * 0.11 + k) * W * 0.1, y = H / 2 + Math.sin(sec * 0.14 + k * 2.1) * H * 0.3;
    const c = hsl2rgb((base + k * 28) % 360), rr = R * (0.8 + 0.25 * Math.sin(sec * 0.4 + k));
    const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
    g.addColorStop(0, `rgba(${c.r},${c.g},${c.b},${isLight ? 0.22 : 0.3 * (1 + 0.5 * BT)})`); g.addColorStop(1, `rgba(${c.r},${c.g},${c.b},0)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}
function drawDrop(x, y, r, lit, al){
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.08, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${0.95 * al})`);
  g.addColorStop(0.45, lit ? AC.light : `rgba(${AC.r},${AC.g},${AC.b},${0.85 * al})`);
  g.addColorStop(1, `rgba(${AC.r},${AC.g},${AC.b},${0.15 * al})`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
}
// animated lyric text: letters stagger in (Latin/Cyrillic/Greek); other scripts animate as a whole word so shaping stays correct
function drawWordText(wd, x, y, alpha, s, ts, sec, BT, liq){
  const a = wd.a || 0, txt = wd.w;
  if (wd.lat === undefined) wd.lat = LATIN.test(txt);
  ctx.textAlign = 'center';
  const col = al => `rgba(${TH.text},${al})`;
  if (!wd.lat || ts === 'none') {
    const e = ease(a), pop = ts === 'pop' ? 0.6 + 0.4 * eob(a) : 1;
    ctx.save(); ctx.translate(x, y + (ts === 'none' ? 0 : (1 - e) * (ts === 'drop' ? -26 : 14)) + Math.sin(sec * 4) * 1.6 * s);
    ctx.scale(pop * (1 + 0.1 * BT * s), pop * (1 + 0.1 * BT * s)); ctx.fillStyle = col(alpha); ctx.fillText(txt, 0, 0); ctx.restore(); return;
  }
  const ch = [...txt], w = ch.map(c => ctx.measureText(c).width), tot = w.reduce((p, c) => p + c, 0);
  let cx = x - tot / 2;
  ch.forEach((c, k) => {
    const u = clamp01((a * (ch.length + 3) - k) / 3);
    let oy = 0, sc = 1, al = 1;
    if (ts === 'rise') { oy = (1 - ease(u)) * 16; al = u; }
    else if (ts === 'pop') { sc = 0.3 + 0.7 * eob(u); al = Math.min(1, u * 2); }
    else if (ts === 'typewriter') { al = u > 0.05 ? 1 : 0; }
    else if (ts === 'wave') { oy = (1 - ease(u)) * 10 + Math.sin(sec * 4.5 - k * 0.7) * (2 + 4 * s); al = u; }
    else if (ts === 'drop') { oy = -(1 - eob(u)) * 30; al = u; }
    if (liq) oy += Math.sin(sec * 3 + k * 0.8) * (1 + 2.5 * s);
    sc *= 1 + 0.12 * BT * s;
    ctx.save(); ctx.translate(cx + w[k] / 2, y + oy); ctx.scale(sc, sc); ctx.fillStyle = col(alpha * al); ctx.fillText(c, 0, 0); ctx.restore();
    cx += w[k];
  });
}

// ---------- bubble pop mode ----------
const mini = Array.from({ length: 46 }, (_, i) => { const q = rng(i * 53 + 5); return { x: q(), p: q(), r: 3 + q() * 11, s: 0.012 + q() * 0.03, w: q() * 6 }; });
function drawMiniBubbles(sec, BT){
  for (const m of mini) {
    const y = ((m.p - sec * m.s) % 1 + 1) % 1, px = (m.x + Math.sin(sec * 0.6 + m.w) * 0.02) * innerWidth, py = y * (innerHeight + 40) - 20, rr = m.r * (1 + 0.15 * BT);
    ctx.strokeStyle = `rgba(${TH.dot},${isLight ? 0.18 : 0.2})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(px, py, rr, 0, 6.283); ctx.stroke();
    ctx.fillStyle = `rgba(${TH.dot},${isLight ? 0.12 : 0.28})`; ctx.beginPath(); ctx.arc(px - rr * 0.35, py - rr * 0.35, rr * 0.2, 0, 6.283); ctx.fill();
  }
}
function drawBubble(x, y, R, hue, al){
  const c1 = hsl2rgb(hue % 360), c2 = hsl2rgb((hue + 70) % 360);
  const g = ctx.createRadialGradient(x, y, R * 0.5, x, y, R);
  g.addColorStop(0, `rgba(${c1.r},${c1.g},${c1.b},${0.04 * al})`); g.addColorStop(0.72, `rgba(${c1.r},${c1.g},${c1.b},${0.2 * al})`); g.addColorStop(1, `rgba(${c2.r},${c2.g},${c2.b},${0.7 * al})`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, 6.283); ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.5 * al})`; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, y, R - 0.8, 0, 6.283); ctx.stroke();
  ctx.fillStyle = `rgba(255,255,255,${0.78 * al})`; ctx.beginPath(); ctx.ellipse(x - R * 0.38, y - R * 0.42, R * 0.24, R * 0.11, -0.75, 0, 6.283); ctx.fill();   // shiny highlight
  ctx.fillStyle = `rgba(255,255,255,${0.3 * al})`; ctx.beginPath(); ctx.arc(x + R * 0.4, y + R * 0.42, R * 0.07, 0, 6.283); ctx.fill();
}
function drawBubbleWord(wd, wi, i, t, sec, BT, base, a, s){
  const x = wd.px, y = wd.py, hue = rgb2hue(AC) + wi * 41 + i * 23 + sec * 14;
  ctx.font = `${s > 0.5 ? 600 : 500} ${(15 + 14 * s) * S.fontScale}px ${FONT}`;
  const w = ctx.measureText(wd.w).width;
  if (t < wd.t1) wd.popAt = undefined; else if (wd.popAt === undefined && t >= wd.t1 + 0.45) wd.popAt = sec;     // the bubble pops shortly after the word is sung
  const pp = wd.popAt === undefined ? 0 : clamp01((sec - wd.popAt) / 0.45);
  const R = Math.max(30, w / 2 + 20) * (0.35 + 0.65 * eob(wd.a || 0)) * (1 + 0.22 * wd.s) * (1 + 0.05 * BT) * (1 + 0.03 * Math.sin(sec * 2 + wi));
  if (wd.s > 0.05) {                                              // the bubble being sung glows
    const gR = R * 2.2, g = ctx.createRadialGradient(x, y, R * 0.6, x, y, gR);
    g.addColorStop(0, `rgba(${AC.r},${AC.g},${AC.b},${0.35 * wd.s * S.glow * (1 + 0.8 * BT)})`); g.addColorStop(1, `rgba(${AC.r},${AC.g},${AC.b},0)`);
    ctx.fillStyle = g; ctx.fillRect(x - gR, y - gR, gR * 2, gR * 2);
  }
  if (pp < 1) drawBubble(x, y, R * (1 + 0.28 * pp), hue, base * a * (1 - pp));
  if (pp > 0 && pp < 1) {                                         // pop: expanding ring + little droplets
    ctx.strokeStyle = `rgba(${TH.dot},${0.6 * (1 - pp) * base})`; ctx.lineWidth = 2 * (1 - pp); ctx.beginPath(); ctx.arc(x, y, R * (1.1 + 0.9 * pp), 0, 6.283); ctx.stroke();
    for (let q = 0; q < 10; q++) { const ang = q * 0.628 + wi, dd = R * (0.9 + 1.4 * ease(pp)), c = hsl2rgb((hue + q * 25) % 360);
      ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${0.8 * (1 - pp) * base})`; ctx.beginPath(); ctx.arc(x + Math.cos(ang) * dd, y + Math.sin(ang) * dd, 3.2 * (1 - pp) + 0.4, 0, 6.283); ctx.fill(); }
  }
  ctx.save(); ctx.shadowColor = isLight ? 'rgba(255,255,255,.6)' : 'rgba(0,0,0,.45)'; ctx.shadowBlur = 5;
  const ts = S.textAnim === 'auto' ? ['rise', 'pop', 'wave', 'drop', 'typewriter'][(i + wi) % 5] : S.textAnim;
  drawWordText(wd, x, y, (0.9 + 0.1 * s) * base * a * (pp > 0 ? 1 - 0.35 * pp : 1), s, ts, sec, BT, false);       // the lyric sits on the bubble
  ctx.restore();
}

function frame(){
  const now = performance.now(), dt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
  const k = rate => 1 - Math.exp(-rate * dt);          // frame-rate independent smoothing
  const playing = sysMode ? sys.playing : !audio.paused;
  beatUpdate(dt, now);
  const BT = (S.beat ? beat.v : 0), liq = S.mode === 'liquid', vm = S.mode === 'video', bub = S.mode === 'bubble';
  if (playing) animT += dt;
  if (vm) { const v = $('vid'); if (playing && v.paused) v.play().catch(() => {}); else if (!playing && !v.paused) v.pause(); }
  document.body.classList.toggle('paused', !playing && !!(sys.key || audio.src));
  if (S.autoLight) { setAccent(hsl2rgb((animT * 14) % 360)); document.documentElement.style.setProperty('--accent', AC.light); }
  const d = devicePixelRatio, t = getTime();
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  let idx = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i].t <= t) idx = i; else break;
  curIdx = idx;
  if (idx !== capIdx) {                                                // English subtitle for the line being sung
    capIdx = idx; const txt = (S.trans !== 'off' && S.trShow === 'sub' && idx >= 0 && lines[idx]) ? lines[idx].en : '', c = $('caption');
    if (txt) { c.textContent = txt; c.classList.add('on'); } else c.classList.remove('on');
  }

  // camera glides toward the word being sung
  let tx = 0, ty = 0;
  if (idx >= 0) {
    const ln = lines[idx];
    const w = ln.words.find(w => t >= w.t0 && t < w.t1) || ln.words.filter(w => t >= w.t0).pop();
    if (w) { tx = (innerWidth / 2 - w.x) * 0.3; ty = (innerHeight / 2 - w.y) * 0.3; }
  }
  tx *= S.motion; ty *= S.motion;
  cam.x += (tx - cam.x) * k(1.6); cam.y += (ty - cam.y) * k(1.6);
  if (liq || bub) drawLiquidBg(animT, BT); else if (!vm) drawBg(animT * 1000, cam);
  if (bub) drawMiniBubbles(animT, BT);

  ctx.save(); const zoom = 1 + 0.018 * BT * S.motion;
  ctx.translate(innerWidth / 2 + cam.x, innerHeight / 2 + cam.y); ctx.scale(zoom, zoom);
  const theta = vm ? (Math.sin(animT * 0.13 * S.rspeed) * 0.42 + 0.012 * BT) : 0;       // the whole constellation sways and rotates
  if (vm) { ctx.rotate(theta); ctx.transform(1, 0.07 * Math.sin(animT * 0.21 * S.rspeed), 0.05 * Math.cos(animT * 0.17 * S.rspeed), 1, 0, 0); }
  ctx.translate(-innerWidth / 2, -innerHeight / 2);
  $('glow').style.opacity = 0.8 + 0.2 * BT;
  const lg = $('brand').firstChild; if (lg && lg.style) lg.style.transform = `scale(${1 + 0.16 * BT})`;
  ctx.textBaseline = 'middle';
  const sec = animT;
  const MOTIONS = ['float', 'orbit', 'wave', 'burst', 'spiral', 'rain', 'drift'], TEXTS = ['rise', 'pop', 'wave', 'drop', 'typewriter'];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i], age = idx - i;
    const target = (age >= 0 && age <= 2) ? [1, 0.35, 0.12][age] : 0;
    ln.alpha = (ln.alpha || 0) + (target - (ln.alpha || 0)) * k(target > (ln.alpha || 0) ? 6 : 2.2);
    if (ln.alpha < 0.01) continue;
    const base = ln.alpha;
    ln.words.forEach((wd, wi) => {
      const ms = bub ? 'bubble' : S.mStyle === 'auto' ? MOTIONS[i % MOTIONS.length] : S.mStyle, M = S.motion * (ms === 'calm' ? 0.25 : 1);
      if (ms === 'bubble') { wd.dx = Math.sin(sec * 0.9 + wi * 1.3 + i) * 10 * S.motion; wd.dy = Math.cos(sec * 0.7 + wi * 0.9) * 8 * S.motion; }
      else if (ms === 'orbit') { wd.dx = Math.cos(sec * 0.9 + wi * 1.1) * 13 * M; wd.dy = Math.sin(sec * 0.9 + wi * 1.1) * 13 * M; }
      else if (ms === 'wave') { wd.dx = 0; wd.dy = Math.sin(sec * 2.2 + wd.x * 0.012) * 11 * M; }
      else if (ms === 'drift') { wd.dx = (Math.sin(sec * 0.5 + wi * 1.7) + Math.sin(sec * 0.23 + i * 2.1 + wi)) * 7 * M; wd.dy = (Math.cos(sec * 0.43 + wi * 1.3) + Math.cos(sec * 0.29 + i + wi * 2)) * 7 * M; }
      else { wd.dx = Math.sin(sec * 0.6 + i * 1.7 + wi) * 5 * M; wd.dy = Math.cos(sec * 0.5 + i + wi * 1.3) * 5 * M; }
      let bx = wd.x, by = wd.y;
      const wa = clamp01(wd.a || 0);
      if (ms === 'bubble') { by = wd.y + (1 - eob(wa)) * 140; }                                                            // bubbles float up into place
      else if (ms === 'burst') { const e = eob(wa); bx = ln.cx + (wd.x - ln.cx) * e; by = ln.cy + (wd.y - ln.cy) * e; }          // fly out from the middle of the line
      else if (ms === 'spiral') { const e = eob(wa), ang = (1 - wa) * 2.6, vx = wd.x - ln.cx, vy = wd.y - ln.cy;           // spiral into place
        bx = ln.cx + (vx * Math.cos(ang) - vy * Math.sin(ang)) * e; by = ln.cy + (vx * Math.sin(ang) + vy * Math.cos(ang)) * e; }
      else if (ms === 'rain') { by = wd.y - (1 - eob(wa)) * 220; }                                                         // fall from above
      wd.px = bx + wd.dx; wd.py = by + wd.dy;
      const sung = t >= wd.t0;
      wd.a = (wd.a || 0) + ((sung && age >= 0 ? 1 : 0) - (wd.a || 0)) * k(7);
      const active = age === 0 && t >= wd.t0 && t < wd.t1;
      wd.s = (wd.s || 0) + ((active ? 1 : 0) - (wd.s || 0)) * k(10);
    });
    for (const [a, b] of ln.links) {
      if (bub) break;                                               // bubbles float free, no lines
      const A = ln.words[a], Bw = ln.words[b];
      const lp = ease(Bw.a || 0); if (lp < 0.01) continue;
      const ax = A.px, ay = A.py, bx = Bw.px, by = Bw.py;
      const ex = ax + (bx - ax) * lp, ey = ay + (by - ay) * lp;
      const drawing = lp < 0.98;                                   // line is still being drawn: extra bright
      if (liq) {                                                    // liquid: flowing glossy ribbons with a drop travelling along them
        const mx = (ax + ex) / 2, my = (ay + ey) / 2, len = Math.hypot(ex - ax, ey - ay) || 1, nx = -(ey - ay) / len, ny = (ex - ax) / len;
        const off = Math.sin(sec * 1.4 + a * 1.7 + i) * Math.min(28, len * 0.2) * S.motion + len * 0.08 * Math.sin(i + a);
        const cpx = mx + nx * off, cpy = my + ny * off;
        ctx.save(); ctx.lineCap = 'round';
        ctx.shadowColor = `rgba(${AC.r},${AC.g},${AC.b},${Math.min(1, 0.9 * base * S.glow)})`; ctx.shadowBlur = 26 * S.glow * (1 + 0.8 * BT);
        ctx.strokeStyle = `rgba(${AC.r},${AC.g},${AC.b},${0.35 * base})`; ctx.lineWidth = (drawing ? 10 : 7) * S.lineW;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cpx, cpy, ex, ey); ctx.stroke();
        ctx.shadowBlur = 8; ctx.strokeStyle = `rgba(${TH.dot},${0.85 * base})`; ctx.lineWidth = 2 * S.lineW;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cpx, cpy, ex, ey); ctx.stroke();
        if (!drawing && base > 0.3) {
          const u = (sec * 0.4 + a * 0.31 + i * 0.13) % 1, v = 1 - u, qx = v * v * ax + 2 * v * u * cpx + u * u * ex, qy = v * v * ay + 2 * v * u * cpy + u * u * ey;
          drawDrop(qx, qy, 4.5, true, base);
        }
        ctx.restore(); continue;
      }
      const style = S.lineStyle === 'auto' ? ['solid', 'wavy', 'dashed', 'dotted', 'comet'][(i + a) % 5] : S.lineStyle;
      ctx.save();
      ctx.shadowColor = `rgba(${AC.r},${AC.g},${AC.b},${Math.min(1, 0.95 * base * S.glow)})`;
      ctx.shadowBlur = (drawing ? 22 : 12) * S.glow * (1 + 0.7 * BT);
      ctx.strokeStyle = drawing ? AC.light : `rgba(${TH.line},${(style === 'comet' ? 0.4 : 0.78) * base})`;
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
      if (style === 'comet' && !drawing) {                         // a bright comet with a fading tail races along the line
        const u1 = (sec * 0.55 + a * 0.27 + i * 0.19) % 1, u0 = Math.max(0, u1 - 0.3);
        const x0 = ax + (bx - ax) * u0, y0 = ay + (by - ay) * u0, x1 = ax + (bx - ax) * u1, y1 = ay + (by - ay) * u1;
        const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, `rgba(${AC.r},${AC.g},${AC.b},0)`); g.addColorStop(1, AC.light);
        ctx.strokeStyle = g; ctx.lineWidth = 3.4 * S.lineW; ctx.shadowBlur = 18 * S.glow;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      } else if (lp > 0.98 && base > 0.3) {                        // light pulse travelling along the line
        const u = (sec * 0.45 + (a * 0.31 + b * 0.17 + i * 0.13)) % 1;
        const px = ax + (bx - ax) * u, py = ay + (by - ay) * u;
        ctx.shadowBlur = 16 * S.glow; ctx.fillStyle = `rgba(${TH.dot},${0.9 * base})`;
        ctx.beginPath(); ctx.arc(px, py, 2.3, 0, 6.283); ctx.fill();
      }
      ctx.restore();
    }
    ln.words.forEach((wd, wi) => {
      const a = ease(wd.a || 0); if (a < 0.01) return;
      const x = wd.px, y = wd.py, s = wd.s;
      if (bub) { drawBubbleWord(wd, wi, i, t, sec, BT, base, a, s); return; }
      if (s > 0.02) {
        const pulse = 1 + 0.08 * Math.sin(sec * 5), R = (liq ? 115 : 80) * pulse;
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, `rgba(${AC.r},${AC.g},${AC.b},${Math.min(1, 0.55 * s * S.glow * (1 + 0.8 * BT))})`); g.addColorStop(1, `rgba(${AC.r},${AC.g},${AC.b},0)`);
        ctx.fillStyle = g; ctx.fillRect(x - R, y - R, R * 2, R * 2);
      }
      if (liq) drawDrop(x, y, (6 + 9 * s * (1 + 0.4 * BT)) * (0.4 + 0.6 * a), s > 0.5, base * a);
      else if (vm) {                                                  // see-through glowing stars over the video
        const rr = (6 + 6 * s * (1 + 0.45 * BT)) * (0.4 + 0.6 * a), hg = ctx.createRadialGradient(x, y, 0, x, y, rr * 4.2);
        hg.addColorStop(0, `rgba(${AC.r},${AC.g},${AC.b},${0.5 * a * base * S.glow})`); hg.addColorStop(1, `rgba(${AC.r},${AC.g},${AC.b},0)`);
        ctx.fillStyle = hg; ctx.fillRect(x - rr * 4.2, y - rr * 4.2, rr * 8.4, rr * 8.4);
        ctx.save(); ctx.globalAlpha = 0.62; ctx.shadowColor = AC.light; ctx.shadowBlur = 14 * S.glow; star(x, y, rr, s > 0.5 ? AC.light : `rgba(${TH.node},${base * a})`); ctx.restore();
      }
      else star(x, y, (5 + 5 * s * (1 + 0.45 * BT)) * (0.4 + 0.6 * a), s > 0.5 ? AC.light : `rgba(${TH.node},${base * a})`);
      ctx.font = `${s > 0.5 ? 600 : (liq ? 500 : 400)} ${(13 + 22 * s) * S.fontScale}px ${FONT}`;
      const ts = S.textAnim === 'auto' ? TEXTS[(i + wi) % TEXTS.length] : S.textAnim;
      if (vm) {                                                       // keep the words upright while the constellation turns; soft shadow so they read over video
        ctx.save(); ctx.translate(x, y); ctx.rotate(-theta); ctx.shadowColor = 'rgba(0,0,0,.9)'; ctx.shadowBlur = 10; ctx.font = ctx.font.replace(/^(\d+) /, '600 ');
        drawWordText(wd, 0, (16 + 10 * s) * S.fontScale, (0.85 + 0.15 * s) * base * a, s, ts, sec, BT, false); ctx.restore();
      } else drawWordText(wd, x, y + (16 + 10 * s) * S.fontScale + (liq ? 8 : 0), (0.8 + 0.2 * s) * base * a, s, ts, sec, BT, liq);
    });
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
  if (!beat.fileSrc && S.beat) { try { beatConnect(audio, true); beat.fileSrc = true; } catch {} }
  audio.play(); $('play').textContent = t_('pause');
  if (f.lrc) setLyrics(f.lrc); else { lines = []; fetchLyrics(f.name); }
}
$('open').onclick = openSong;
$('lrc').onclick = async () => { const t = await window.api.openLrc(); if (t) setLyrics(t); };
$('play').onclick = () => {
  if (!sysMode) { audio.paused ? audio.play() : audio.pause(); return; }
  if (!sys.key) return;
  const now = Date.now(), cur = sys.playing ? sys.base + (now - sys.wall) / 1000 : sys.base;
  sys.base = cur; sys.wall = now; sys.playing = !sys.playing; sys.lock = now + 1500;      // instant feedback; Windows confirms a moment later
  $('play').textContent = t_(sys.playing ? 'pause' : 'play');
  window.api.mediaControl('toggle', sys.app, sys.title);
};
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
  startBeatCapture();
  audio.pause(); sysMode = true; $('seek').style.display = 'none'; $('play').style.display = '';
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
  lastD = { d, upd };
  const raw = d.pos + '|' + d.updated + '|' + d.playing;
  const fresh = raw !== prevRaw; prevRaw = raw;                       // the source gave us new timing info
  const reported = d.pos + (d.playing ? Math.max(0, now - upd) / 1000 : 0);
  if (key !== sys.key) {
    sys.key = key; sys.base = reported; sys.wall = now; sys.playing = d.playing; sys.app = d.app; sys.title = d.title; lines = []; $('play').textContent = t_(sys.playing ? 'pause' : 'play');
    $('title').textContent = (d.artist ? d.artist + ' - ' : '') + d.title + '  [' + src + ']';
    fetchLyrics(d.title, d.artist, d.dur);
    return;
  }
  const cur = sys.playing ? sys.base + (now - sys.wall) / 1000 : sys.base;
  sys.app = d.app; sys.title = d.title;
  if (sys.lock && now < sys.lock) { /* just toggled by the button: ignore the old state for a moment */ }
  else if (sys.playing !== d.playing) { sys.base = reported; sys.wall = now; sys.playing = d.playing; $('play').textContent = t_(sys.playing ? 'pause' : 'play'); }
  else if (fresh && Math.abs(cur - reported) > 1.2) { sys.base = reported; sys.wall = now; }   // seek or real drift only
});

// ---------- settings panel wiring ----------
['#ff6a4d', '#ff4d8d', '#4dc3ff', '#7cff6a', '#ffd24d', '#b583ff', '#ffffff'].forEach(c => {
  const e = document.createElement('span'); e.className = 'sw'; e.style.background = c;
  e.onclick = () => { S.accent = c; applySettings(); }; $('sws').appendChild(e);
});
$('trans').onchange = e => { S.trans = e.target.value; trOut = null; applySettings(); if (S.trans === 'off') applyTranslation(); else if (entries.length) translateLyrics(); };
$('trshow').onchange = e => { S.trShow = e.target.value; applySettings(); if (trOut) applyTranslation(); };
$('mode').onchange = async e => {
  if (e.target.value === 'video' && !S.videoPath && !(await pickVideo())) { e.target.value = S.mode; return; }
  S.mode = e.target.value; applySettings(); };
$('vidbtn').onclick = async () => { if (S.mode === 'video') { S.mode = 'normal'; applySettings(); } else if (S.videoPath) { S.mode = 'video'; applySettings(); } else await pickVideo(); };
$('pickvid').onclick = pickVideo;
$('vdim').oninput = e => { S.vdim = parseFloat(e.target.value); applySettings(); };
$('rspeed').oninput = e => { S.rspeed = parseFloat(e.target.value); applySettings(); };
$('modebtn').onclick = () => { const c = ['normal', 'liquid', 'bubble']; S.mode = c[(c.indexOf(S.mode) + 1) % 3]; applySettings(); };
$('tanim').onchange = e => { S.textAnim = e.target.value; applySettings(); };
$('theme').onchange = e => { S.theme = e.target.value; applySettings(); };
$('mstyle').onchange = e => { S.mStyle = e.target.value; applySettings(); };
$('beatchk').onchange = e => { S.beat = e.target.checked; applySettings(); if (S.beat) startBeatCapture(); };
$('bgain').oninput = e => { S.beatGain = parseFloat(e.target.value); applySettings(); };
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
let lastD = null;
// Sync button: read the song time again from Windows and clear the manual offset
$('syncbtn').onclick = () => {
  if (sysMode && lastD) {
    const now = Date.now(), { d, upd } = lastD;
    sys.base = d.pos + (d.playing ? Math.max(0, now - upd) / 1000 : 0); sys.wall = now; sys.playing = d.playing;
  }
  setOffset(0);
  const st = $('status'); st.textContent = 'Synced'; setTimeout(() => { if (st.textContent === 'Synced') st.textContent = ''; }, 1500);
};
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
