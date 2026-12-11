// CRSYNO sync server: rooms, clock ping/pong, authoritative playback state, file upload.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const UPLOADS = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const rooms = new Map(); // code -> { host, clients:Set, state }
const pairs = new Map(); // code -> { a:ws, b:ws|null } (exactly two devices)
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac' };

const newCode = () => { let c; do { c = String(crypto.randomInt(0, 10000)).padStart(4, '0'); } while (rooms.has(c) || pairs.has(c)); return c; };
const now = () => Date.now();

// Serve a file honoring Range requests (needed for audio seeking on mobile Safari).
function serveFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? +m[1] : 0, end = m[2] ? +m[2] : st.size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
      fs.createReadStream(file).pipe(res);
    }
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/upload') {
    const room = rooms.get(url.searchParams.get('room'));
    if (!room || room.hostToken !== url.searchParams.get('token')) { res.writeHead(403); return res.end(); }
    const ext = path.extname(url.searchParams.get('name') || '').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.mp3';
    const id = crypto.randomBytes(8).toString('hex') + ext;
    const out = fs.createWriteStream(path.join(UPLOADS, id));
    req.pipe(out);
    out.on('finish', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ url: '/media/' + id })); });
    return;
  }
  if (url.pathname.startsWith('/media/')) return serveFile(req, res, path.join(UPLOADS, path.basename(url.pathname)));
  if (url.pathname === '/qr') {
    return QRCode.toString(url.searchParams.get('text') || '', { type: 'svg', margin: 1 }, (e, svg) => {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); res.end(svg);
    });
  }
  const rel = url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, '');
  serveFile(req, res, path.join(PUBLIC, rel));
});

const wss = new WebSocketServer({ server });
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const broadcast = (room, msg) => room.clients.forEach(c => send(c, msg));

// state = { src, name, playing, pos (seconds), at (server ms when pos was true) }

wss.on('connection', ws => {
  let room = null, isHost = false;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'ping') return send(ws, { t: 'pong', c: m.c, s: now() }); // clock sync
    // ---- dual-device pairing: exactly two devices per code ----
    if (m.t === 'pair_create') {
      const code = newCode();
      pairs.set(code, { a: ws, b: null, names: { a: String(m.name || 'Device A').slice(0, 24) } });
      ws.pairCode = code;
      return send(ws, { t: 'pair_created', code });
    }
    if (m.t === 'pair_join') {
      const p = pairs.get(m.code);
      if (!p) return send(ws, { t: 'error', msg: 'Pair code not found' });
      if (p.b) return send(ws, { t: 'error', msg: 'That pair is already full' });
      p.b = ws; ws.pairCode = m.code;
      const nameB = String(m.name || 'Device B').slice(0, 24);
      send(p.a, { t: 'paired', code: m.code, peer: nameB });
      return send(ws, { t: 'paired', code: m.code, peer: p.names.a });
    }
    if (m.t === 'pair_msg') { // relay to the other device only
      const p = pairs.get(ws.pairCode); if (!p) return;
      const other = p.a === ws ? p.b : p.a;
      return other && send(other, { t: 'pair_msg', data: m.data });
    }
    if (m.t === 'create') {
      const code = newCode();
      room = { clients: new Set([ws]), hostToken: crypto.randomBytes(8).toString('hex'),
        state: { src: null, name: '', playing: false, pos: 0, at: now() } };
      rooms.set(code, room); ws.code = code; isHost = true;
      return send(ws, { t: 'created', code, token: room.hostToken });
    }
    if (m.t === 'join') {
      room = rooms.get(m.code);
      if (!room) return send(ws, { t: 'error', msg: 'Room not found' });
      room.clients.add(ws); ws.code = m.code;
      if (m.token && m.token === room.hostToken) isHost = true; // host reconnect
      send(ws, { t: 'joined', code: m.code, host: isHost });
      return send(ws, { t: 'state', state: room.state, s: now() });
    }
    if (!room || !isHost) return;
    const s = room.state;
    if (m.t === 'load') { Object.assign(s, { src: m.src, name: m.name, playing: false, pos: 0, at: now() }); }
    else if (m.t === 'play') { Object.assign(s, { playing: true, pos: m.pos, at: now() + (m.delay || 0) }); }
    else if (m.t === 'pause') { Object.assign(s, { playing: false, pos: m.pos, at: now() }); }
    else if (m.t === 'seek') { Object.assign(s, { pos: m.pos, at: now() + (s.playing ? (m.delay || 0) : 0) }); }
    else return;
    broadcast(room, { t: 'state', state: s, s: now() });
  });
  ws.on('close', () => {
    const p = pairs.get(ws.pairCode);
    if (p) { const other = p.a === ws ? p.b : p.a; other && send(other, { t: 'peer_left' }); pairs.delete(ws.pairCode); }
    if (!room) return;
    room.clients.delete(ws);
    if (isHost && room.clients.size === 0) rooms.delete(ws.code);
  });
});

server.listen(PORT, () => console.log(`CRSYNO on http://localhost:${PORT}`));
