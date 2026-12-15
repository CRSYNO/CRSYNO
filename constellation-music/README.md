<p align="center"><img src="src/logo.png" width="96" alt="Syno Music logo"></p>

# Syno Music

Lyrics that float like stars. Each word of the song becomes a star, lines draw between them, and the word being sung glows.

![How to start](docs/how-to-start.png)

## Download (Windows)

Go to the [Releases page](https://github.com/CRSYNO/CRSYNO/releases) and download **`Syno.Music.1.0.0.exe`** (portable, no install). If Windows shows a blue "protected your PC" screen, click **More info**, then **Run anyway** (the app is not code-signed).

## What you will see

![Lyrics screen](docs/lyrics-screen.png)

- **Top-left:** the logo, and a status line ("Lyrics synced", or "No lyrics found, click here to retry").
- **Middle:** the lyric constellation.
- **Bottom bar:** open a song file, load a `.lrc`, timing `-` / `+`, settings (gear), fullscreen, and what is playing.

## Settings (click the gear)

![Settings](docs/settings.png)

Language (28), accent color, music source, lyric timing, text size, glow, motion, line style (solid, dashed, dotted, wavy, auto), line thickness, auto light-color change, starfield, logo, always on top.

## Modes and motion

- **Normal / Liquid mode:** the 💧 button in the bottom bar (or Settings) switches between the starry **Normal** look and **Liquid**, with flowing colour blobs, glossy ribbons, droplets and a liquid-glass interface.
- **Bubble pop mode:** the 💧 button cycles Normal, Liquid and Bubble pop. Each word floats up on a shiny soap bubble with the lyric on it; the bubble glows while the word is sung and pops afterwards.
- **Video background mode:** click the 🎬 button (or Settings, Mode, Video background) and choose a video file from your PC. It plays behind the lyrics (muted, it pauses when the music pauses), the constellation sways and rotates while the words stay upright, and the stars turn see-through with a glow. Settings has video dimming and rotation speed.
- **Dark / Light theme:** Settings, Theme (Auto follows Windows).
- **React to the beat:** the screen pulses with the bass of the music. It listens to the audio your PC is playing (processed on your computer only, nothing is recorded or sent). Turn it off or change sensitivity in Settings.
- **Text animation:** letters rise, pop, wave, drop or type in (Auto gives each word a different one).
- **Motion style:** float, orbit, wave, burst, spiral, rain, drift or calm (Auto gives each line its own).
- **Line style:** solid, dashed, dotted, comet, wavy, or Auto.

## Tips

- **Works with** Spotify, YouTube, YouTube Music, Chrome, Edge and other players. With several tabs or apps open it picks the one that is playing; you can choose a source in Settings.
- **Lyrics late or early?** Press `[` or `]` (0.25 s steps).
- **Fullscreen:** press `F` or click the fullscreen button. Only the gear stays visible. **Hold ESC for about a second to exit.**
- **Pause:** when the music pauses, the screen freezes and dims and the logo appears.
- **No lyrics found?** Click the status text at the top-left, type `Artist - Song` and press Enter to search by hand (for YouTube videos with unusual titles). You can also load your own `.lrc` file.
- Lyrics work in any language (Japanese, Chinese and Thai are split into words; Arabic, Hebrew, Persian and Urdu read right-to-left).

## For developers

```bash
npm install
npm start        # run
npm run dist     # build the Windows exe (on Windows)
```

The **Build Syno Music exe** GitHub Action builds the `.exe`; running it manually also publishes a GitHub Release.

## Pause button and English letters

- **Pause / Play button**: when music is detected from Spotify / YouTube, the Pause button controls that song on Windows.
- **Lyrics in English** (Settings): shows the *same words* written in English letters (for example Tamil, Hindi, Arabic), below the lyrics or instead of them. "English meaning" gives a translation instead. This uses a free online service, so it needs internet and quality can vary.
