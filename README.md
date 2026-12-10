# SyncPlay

Android app: one phone hosts, other phones connect over Bluetooth / Wi-Fi Direct
(Google Nearby Connections — **no internet needed**). The host picks a song, it is copied to every
phone, and all phones play it in sync.

## How it works
- **Connect:** host advertises, guests discover and tap to join (`Strategy.P2P_STAR`, one host, many guests).
- **Song transfer:** host sends the audio file to each guest as a Nearby file payload.
- **Sync:** guests measure the clock offset to the host with PING/PONG (best of 6 samples, refreshed
  every ~10 s). The host broadcasts `STATE = (playing, hostTime, position)`; every phone computes
  the expected position and seeks if it is more than 80 ms off. Play starts 1.5 s in the future so
  everyone is ready.

## Build
1. Install Android Studio and open this folder (it will create the Gradle wrapper and sync).
2. Run on 2+ real Android phones (Android 7.0+, Google Play services). Emulators don't do Bluetooth.
3. Phone A: **Host a party**, then **Pick a song**. Phone B/C: **Join a party**, tap the host.
4. When the song has arrived on every phone, host taps **Play**.

## Notes / limits
- Sync is typically within tens of ms; phones differ in audio output latency, so a small fixed offset may remain.
- Not yet compiled or tested on a device (written without an Android SDK available) — expect small fixes on first build.

## Web version (`/web`)
Same idea in the browser: host creates a room, friends join with a 4-letter code, song plays in sync.
```bash
cd web && npm install && npm start    # then open http://<this-computer-ip>:3000 on every phone (same Wi-Fi / hotspot)
```
