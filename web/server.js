// SyncPlay web server: serves the page, stores uploaded songs, and relays synchronized play state.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const MAX_BYTES = 80 * 1024 * 1024;
const LEAD_MS = 1200; // play starts this far in the future so every device is ready
const rooms = new Map(); // code -> {host, guests:Set, track, name, playing, refServer, refPos}
const tracks = new Map(); // id -> {buf, type}

const newCode = () => {
  let c;
  do { c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join(''); } while (rooms.has(c));
  return c;
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/upload') {
    const room = rooms.get((url.searchParams.get('room') || '').toUpperCase());
    if (!room) { res.writeHead(404).end('no room'); return; }
    const chunks = []; let size = 0;
    req.on('data', (d) => {
      size += d.length;
      if (size > MAX_BYTES) { res.writeHead(413).end('too big'); req.destroy(); return; }
      chunks.push(d);
    });
    req.on('end', () => {
      const id = crypto.randomUUID();
      tracks.set(id, { buf: Buffer.concat(chunks), type: req.headers['content-type'] || 'audio/mpeg' });
      room.trackId = id;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id }));
    });
    return;
  }
  const m = url.pathname.match(/^\/track\/([\w-]+)$/);
  if (m) {
    const t = tracks.get(m[1]);
    if (!t) { res.writeHead(404).end(); return; }
    const total = t.buf.length;
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (range) {
      const start = range[1] ? parseInt(range[1], 10) : 0;
      const end = range[2] ? Math.min(parseInt(range[2], 10), total - 1) : total - 1;
      res.writeHead(206, { 'content-type': t.type, 'accept-ranges': 'bytes', 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${total}` });
      res.end(t.buf.subarray(start, end + 1));
    } else {
      res.writeHead(200, { 'content-type': t.type, 'accept-ranges': 'bytes', 'content-length': total });
      res.end(t.buf);
    }
    return;
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const full = path.join(__dirname, 'public', path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
  if (!full.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(full)) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
});

const wss = new WebSocketServer({ server });
const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const stateOf = (r) => ({ t: 'state', trackId: r.trackId, name: r.name, playing: r.playing, refServer: r.refServer, refPos: r.refPos, guests: r.guests.size });
const broadcast = (r) => { const s = stateOf(r); send(r.host, s); r.guests.forEach((g) => send(g, s)); };
const posNow = (r) => (r.playing ? Math.max(r.refPos, r.refPos + (Date.now() - r.refServer)) : r.refPos);

wss.on('connection', (ws) => {
  let room = null, isHost = false;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'ping') return send(ws, { t: 'pong', c: m.c, s: Date.now() });
    if (m.t === 'create') {
      const code = newCode();
      room = { code, host: ws, guests: new Set(), trackId: null, name: '', playing: false, refServer: Date.now(), refPos: 0 };
      rooms.set(code, room); isHost = true;
      return send(ws, { t: 'created', code });
    }
    if (m.t === 'join') {
      const r = rooms.get(String(m.code || '').toUpperCase());
      if (!r) return send(ws, { t: 'error', msg: 'Room not found' });
      room = r; r.guests.add(ws);
      send(ws, { t: 'joined', code: r.code });
      return broadcast(r);
    }
    if (!room || !isHost) return;
    if (m.t === 'track') { room.name = m.name; room.playing = false; room.refPos = 0; room.refServer = Date.now(); broadcast(room); }
    if (m.t === 'play') { room.refPos = posNow(room); room.playing = true; room.refServer = Date.now() + LEAD_MS; broadcast(room); }
    if (m.t === 'pause') { room.refPos = posNow(room); room.playing = false; room.refServer = Date.now(); broadcast(room); }
    if (m.t === 'seek') { room.refPos = Math.max(0, +m.pos || 0); room.refServer = Date.now() + (room.playing ? LEAD_MS : 0); broadcast(room); }
  });
  ws.on('close', () => {
    if (!room) return;
    if (isHost) { room.guests.forEach((g) => send(g, { t: 'error', msg: 'Host left' })); rooms.delete(room.code); if (room.trackId) tracks.delete(room.trackId); }
    else { room.guests.delete(ws); send(room.host, stateOf(room)); }
  });
});

server.listen(PORT, () => console.log(`SyncPlay running on http://localhost:${PORT}`));
