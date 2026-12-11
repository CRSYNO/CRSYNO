// Dual-device Wi-Fi pairing client: pair via code/QR, measure device-to-device RTT, exchange messages.
const $ = id => document.getElementById(id);
let ws, lastPong = 0, timers = [];
const show = id => ['start', 'waiting', 'linked'].forEach(x => $(x).classList.toggle('hide', x !== id));
const name = () => $('name').value.trim() || (/iPhone|Android/.test(navigator.userAgent) ? 'Phone' : 'Computer');
const rel = d => ws.send(JSON.stringify({ t: 'pair_msg', data: d }));
const log = (who, text) => { const d = document.createElement('div'); d.textContent = who + ': ' + text; $('log').append(d); $('log').scrollTop = 1e9; };

function connect(onOpen) {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = onOpen;
  ws.onclose = () => { setStatus(false, 'Disconnected'); timers.forEach(clearInterval); };
  ws.onmessage = e => handle(JSON.parse(e.data));
}
function setStatus(ok, text) { $('status').className = ok ? 'ok' : 'bad'; $('stext').textContent = text; }

function handle(m) {
  if (m.t === 'error') $('err').textContent = m.msg;
  else if (m.t === 'pair_created') {
    $('pcode').textContent = m.code; $('err').textContent = '';
    $('qr').src = '/qr?text=' + encodeURIComponent(location.origin + '/pair.html?code=' + m.code);
    show('waiting');
  } else if (m.t === 'paired') {
    $('peer').textContent = m.peer; $('err').textContent = ''; show('linked'); setStatus(true, 'Connected');
    lastPong = Date.now();
    timers.push(setInterval(() => { rel({ k: 'ping', ts: Date.now() }); // RTT over the Wi-Fi/server path
      setStatus(Date.now() - lastPong < 6000, Date.now() - lastPong < 6000 ? 'Connected' : 'Link lost'); }, 2000));
  } else if (m.t === 'peer_left') { setStatus(false, 'Other device left'); timers.forEach(clearInterval); }
  else if (m.t === 'pair_msg') {
    const d = m.data;
    if (d.k === 'ping') rel({ k: 'pong', ts: d.ts });
    else if (d.k === 'pong') { lastPong = Date.now(); $('rtt').textContent = lastPong - d.ts; }
    else if (d.k === 'text') log($('peer').textContent, d.text);
  }
}

$('create').onclick = () => connect(() => ws.send(JSON.stringify({ t: 'pair_create', name: name() })));
$('join').onclick = () => { const code = $('code').value.trim(); if (code.length !== 4) return $('err').textContent = 'Enter the 4-digit code';
  connect(() => ws.send(JSON.stringify({ t: 'pair_join', code, name: name() }))); };
$('send').onclick = () => { const t = $('msg').value.trim(); if (!t) return; rel({ k: 'text', text: t }); log('Me', t); $('msg').value = ''; };
$('leave').onclick = () => { ws && ws.close(); show('start'); $('log').innerHTML = ''; $('rtt').textContent = '–'; };

const q = new URLSearchParams(location.search).get('code'); // opened from QR
if (q) { $('code').value = q; $('join').click(); }
