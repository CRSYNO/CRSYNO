# Dual Wi‑Fi Pair (Android)
Open the `android/` folder in Android Studio (Hedgehog or newer) and press Run on two phones (Android 6+; the 2nd‑Wi‑Fi feature needs Android 10+).

- **Device A**: tap *Host* → shows a 4‑digit code.
- **Device B**: type the code → *Join*. Both phones must be on the same Wi‑Fi.
- Once paired: live latency (ping every 2 s) and chat.
- **Second Wi‑Fi**: enter an SSID and password → *Connect 2nd Wi‑Fi*. Works only on phones that can run two Wi‑Fi connections at once; the app shows whether the phone reports support.

Pairing uses mDNS (`_dualpair._tcp`) plus a TCP socket; the host stops listening after one peer connects.
