# Constellation Music

A music player where synced lyrics appear as a constellation: each word is a star, lines connect them, and the current word glows. 

- Open a song (mp3/wav/flac/ogg/m4a). A `.lrc` file with the same name is loaded automatically; otherwise lyrics are looked up on lrclib.net by file name (e.g. `Artist - Title.mp3`). You can also load an `.lrc` manually.
- Run: `npm install && npm start`
- Build the Windows exe: `npm run dist` on Windows (output in `dist/`), or run the **Build Windows exe** GitHub Action and download the artifact.
