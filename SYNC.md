# CRSYNO prototype: synced music across phones

Run: `npm install && npm start`, open `http://<your-LAN-IP>:3000` on each phone (same Wi‑Fi). Host taps "Host a room", others enter the 4‑digit code or scan the QR.
Test: `npm test` (needs a running server and Playwright) — drives two tabs, one with a +5 s skewed clock.

## How sync works
1. Each client pings the server over WebSocket and computes `offset = serverTime - (t0 + rtt/2)`, keeping the lowest-RTT sample.
2. The server holds the room state `{src, playing, pos, at}` where `at` is a *server* timestamp. Play/seek carry a 300 ms lead so every client receives the command before it takes effect.
3. Each client plays at `pos + (serverNow - at)`, and every 200 ms corrects drift: >250 ms seek, >20 ms nudge playbackRate ±3%.
The host also plays from the server state, so it is treated like any other phone.

## Limits (prototype)
Songs are uploaded to the server by the host (no streaming services). Rooms are in memory. Mobile browsers need one tap to unlock audio. Bluetooth output latency isn't compensated.

## Dual Wi‑Fi Pair (`/pair.html`)
Pairs exactly two devices on the same Wi‑Fi: Device A taps "Create pair", Device B enters the 4‑digit code or scans the QR. The pair shows live link status, device‑to‑device latency (ping every 2 s) and a message box. A third device is rejected; if one side leaves, the other is told. Test: `node test-pair.js` against a running server.
