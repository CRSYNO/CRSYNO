# Syno Music

A music player where synced lyrics appear as a constellation: each word is a star, lines connect them, and the current word glows. 

- **Now Playing mode (Windows):** click "Now Playing" and play music in Spotify, YouTube (Chrome, Edge, etc.) or any player that shows media controls. The app reads the current track and position from Windows and shows the lyrics in sync. No logins or API keys.
- Keys: `[` and `]` shift lyric timing by 0.25s (saved), `F` toggles fullscreen, Space plays or pauses a local file. On Windows the app starts in Now Playing mode.
- Works with Spotify, YouTube, YouTube Music (music.youtube.com or the desktop app), Chrome, Edge and more. With several tabs or apps open it auto-picks the one that is playing; choose a source manually in Settings (gear).
- Lyrics work in any language (Japanese, Chinese, Thai are split into words; Arabic, Hebrew, Persian, Urdu lay out right-to-left). The menus are translated into 28 languages including Malayalam, Hindi, Arabic, Japanese and more: pick one in Settings.
- Fullscreen (`F` or the button) hides everything except the settings gear; hold ESC for about a second to exit. Settings has line style (solid, dashed, dotted, wavy, auto), line thickness and an auto light-color change mode.
- Open a song (mp3/wav/flac/ogg/m4a). A `.lrc` file with the same name is loaded automatically; otherwise lyrics are looked up on lrclib.net by file name (e.g. `Artist - Title.mp3`). You can also load an `.lrc` manually.
- Run: `npm install && npm start`
- Build the Windows exe: `npm run dist` on Windows (output in `dist/`), or run the **Build Windows exe** GitHub Action and download the artifact.
