const $ = id => document.getElementById(id);
const audio = $('a');
let ws, isHost = false, token = null, code = null;
let offset = 0;          // serverTime - localTime (ms), from best-RTT ping samples
let rtt = 0, samples = [];
let state = null;        // last server state
let drift = 0;

const serverNow = () => Date.now() + offset;

// ---- clock sync (NTP-style): offset = serverTs - (t0 + rtt/2); keep lowest-RTT sample.
function ping() { ws.send(JSON.stringify({ t: 'ping', c: Date.now() })); }
function onPong(m) {
  const t1 = Date.now(), r = t1 - m.c;
  samples.push({ r, o: m.s + r / 2 - t1 });
  if (samples.length > 12) samples.shift();
  const best = samples.reduce((a, b) => (b.r < a.r ? b : a));
  offset = best.o; rtt = best.r;
}

function connect(then) {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => {
    for (let i = 0; i < 8; i++) setTimeout(ping, i * 120); // burst for fast initial estimate
    setInterval(ping, 3000);
    then();
  };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'pong') onPong(m);
    else if (m.t === 'created') { token = m.token; isHost = true; enter(m.code); }
    else if (m.t === 'joined') { isHost = isHost || m.host; enter(m.code); }
    else if (m.t === 'state') { state = m.state; applyState(); }
    else if (m.t === 'error') alert(m.msg);
  };
}
const send = o => ws.send(JSON.stringify(o));

function enter(c) {
  code = c;
  $('home').classList.add('hide'); $('room').classList.remove('hide');
  $('roomCode').textContent = c;
  $('qr').src = '/qr?text=' + encodeURIComponent(location.origin + '/?room=' + c);
  if (isHost) $('hostCtl').classList.remove('hide');
}

// ---- playback: target position = pos + (serverNow - at), corrected continuously.
function targetPos() {
  if (!state) return 0;
  return state.playing ? Math.max(0, state.pos + (serverNow() - state.at) / 1000) : state.pos;
}
function applyState() {
  if (!state || !state.src) return;
  if (!audio.src.endsWith(state.src)) { audio.src = state.src; $('track').textContent = '♪ ' + state.name; }
  if (!state.playing) { audio.pause(); audio.playbackRate = 1; if (audio.readyState) audio.currentTime = state.pos; return; }
  hardSync();
}
function hardSync() {
  audio.currentTime = targetPos();
  audio.play().then(() => $('unlock').classList.add('hide'))
    .catch(() => $('unlock').classList.remove('hide')); // autoplay blocked -> needs a tap
}
$('unlock').onclick = () => { audio.play().then(() => { $('unlock').classList.add('hide'); hardSync(); }); };

// Drift loop: big error -> seek; small error -> nudge playbackRate to converge without audible jumps.
setInterval(() => {
  if (state && state.playing && !audio.paused && audio.readyState >= 2) {
    const t = targetPos();
    if (t < 0) return;
    drift = (audio.currentTime - t) * 1000; // + = we are ahead
    if (Math.abs(drift) > 250) audio.currentTime = t;
    else if (Math.abs(drift) > 20) audio.playbackRate = drift > 0 ? 0.97 : 1.03;
    else audio.playbackRate = 1;
  }
  $('status').textContent = `clock offset ${offset.toFixed(1)} ms · rtt ${rtt} ms · drift ${drift.toFixed(0)} ms` + (isHost ? ' · HOST' : '');
  if (isHost && !seeking && state) $('seek').value = audio.currentTime;
}, 200);
audio.onloadedmetadata = () => { $('seek').max = audio.duration; if (state) applyState(); };

// ---- host controls. delay gives every client time to receive the command before it takes effect.
const DELAY = 300;
$('play').onclick = () => send({ t: 'play', pos: audio.currentTime, delay: DELAY });
$('pause').onclick = () => send({ t: 'pause', pos: audio.currentTime });
let seeking = false;
$('seek').oninput = () => { seeking = true; };
$('seek').onchange = e => { seeking = false; send({ t: 'seek', pos: +e.target.value, delay: state && state.playing ? DELAY : 0 }); };
$('file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const r = await fetch(`/upload?room=${code}&token=${token}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
  const { url } = await r.json();
  send({ t: 'load', src: url, name: f.name });
};
$('demo').onclick = async () => {
  const blob = demoWav();
  const r = await fetch(`/upload?room=${code}&token=${token}&name=demo.wav`, { method: 'POST', body: blob });
  send({ t: 'load', src: (await r.json()).url, name: 'Demo tone track' });
};
// 20 s synthetic track: a click every 0.5 s plus rising melody, easy to hear sync errors.
function demoWav() {
  const sr = 22050, n = sr * 20, buf = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (o, s) => [...s].forEach((c, i) => buf.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); buf.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); buf.setUint32(16, 16, true);
  buf.setUint16(20, 1, true); buf.setUint16(22, 1, true); buf.setUint32(24, sr, true);
  buf.setUint32(28, sr * 2, true); buf.setUint16(32, 2, true); buf.setUint16(34, 16, true); w(36, 'data'); buf.setUint32(40, n * 2, true);
  const notes = [262, 294, 330, 392, 440, 392, 330, 294];
  for (let i = 0; i < n; i++) {
    const t = i / sr, ph = t % 0.5;
    const click = ph < 0.01 ? Math.sin(2 * Math.PI * 1500 * ph) : 0;
    const f = notes[Math.floor(t / 0.5) % 8];
    const tone = 0.3 * Math.sin(2 * Math.PI * f * t) * Math.exp(-ph * 4);
    buf.setInt16(44 + i * 2, Math.max(-1, Math.min(1, click * 0.8 + tone)) * 32767, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

$('create').onclick = () => connect(() => send({ t: 'create' }));
$('join').onclick = () => connect(() => send({ t: 'join', code: $('code').value.trim() }));
const q = new URLSearchParams(location.search).get('room');
if (q) { $('code').value = q; }
