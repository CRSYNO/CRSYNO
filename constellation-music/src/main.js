const { app, BrowserWindow, dialog, ipcMain, net, desktopCapturer, session } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

// Reads Windows' "now playing" (Chrome/YouTube, Spotify, Edge, etc.) via SMTC.
const PS = `
$ErrorActionPreference='Continue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$g=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
function Await($t,$r){$n=$g.MakeGenericMethod($r).Invoke($null,@($t));$n.Wait(-1)|Out-Null;$n.Result}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]|Out-Null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime]|Out-Null
$mgr=Await([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
while($true){
  $out=@()
  foreach($s in $mgr.GetSessions()){
    $p=Await($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $tl=$s.GetTimelineProperties(); $pb=$s.GetPlaybackInfo()
    $out+=[pscustomobject]@{
      title=$p.Title; artist=$p.Artist; app=$s.SourceAppUserModelId;
      playing=([int]$pb.PlaybackStatus -eq 4);
      pos=$tl.Position.TotalSeconds; dur=$tl.EndTime.TotalSeconds;
      updated=$tl.LastUpdatedTime.ToUnixTimeMilliseconds()
    }
  }
  ConvertTo-Json -InputObject @($out) -Compress
  [Console]::Out.Flush(); Start-Sleep -Milliseconds 500
}`;

let ps = null;
function startNowPlaying(win) {
  if (process.platform !== 'win32' || ps) return;
  const f = path.join(os.tmpdir(), 'cm-nowplaying.ps1');
  fs.writeFileSync(f, PS);
  ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], { windowsHide: true });
  let buf = '';
  ps.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      try { win.webContents.send('now-playing', JSON.parse(line)); } catch {}
    }
  });
  let errSent = false;
  ps.stderr.on('data', d => { if (!errSent) { errSent = true; try { win.webContents.send('np-error', String(d).slice(0, 300)); } catch {} } });
  ps.on('error', err => { try { win.webContents.send('np-error', String(err)); } catch {} });
  ps.on('exit', () => { ps = null; });
}
// Lyrics are fetched here (not in the page) so CORS/CSP can't block them
ipcMain.handle('search-lyrics', async (e, q) => {
  try {
    const r = await net.fetch('https://lrclib.net/api/search?' + q, { headers: { 'User-Agent': 'SynoMusic/1.0' }, signal: AbortSignal.timeout(9000) });
    if (!r.ok) return [];
    return (await r.json()).slice(0, 20).map(x => ({ duration: x.duration, syncedLyrics: x.syncedLyrics, plainLyrics: x.plainLyrics }));
  } catch { return []; }
});
// JSON fetch for the lyric sources the app uses (allow-listed hosts only)
ipcMain.handle('fetch-json', async (e, url) => {
  try {
    const u = new URL(url);
    if (!['lrclib.net', 'api.lyrics.ovh', 'translate.googleapis.com', 'api.mymemory.translated.net'].includes(u.hostname)) return null;
    const r = await net.fetch(url, { headers: { 'User-Agent': 'SynoMusic/1.0' }, signal: AbortSignal.timeout(9000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
});
// Pause / play the app that is playing (Spotify, Chrome tab...) through the Windows media session
const CTL = `
param([string]$app,[string]$title,[string]$action)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$g=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
function Await($t,$r){$n=$g.MakeGenericMethod($r).Invoke($null,@($t));$n.Wait(-1)|Out-Null;$n.Result}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]|Out-Null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime]|Out-Null
$mgr=Await([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$pick=$null
foreach($s in $mgr.GetSessions()){
  if($s.SourceAppUserModelId -ne $app){continue}
  $p=Await($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  if($p.Title -eq $title){$pick=$s;break}
  if($pick -eq $null){$pick=$s}
}
if($pick -eq $null){$pick=$mgr.GetCurrentSession()}
if($pick -eq $null){exit 2}
switch($action){
  'toggle'{Await($pick.TryTogglePlayPauseAsync()) ([bool])|Out-Null}
  'pause'{Await($pick.TryPauseAsync()) ([bool])|Out-Null}
  'play'{Await($pick.TryPlayAsync()) ([bool])|Out-Null}
}`;
ipcMain.handle('media-control', (e, action, appId, title) => {
  if (process.platform !== 'win32' || !['toggle', 'pause', 'play'].includes(action)) return false;
  const f = path.join(os.tmpdir(), 'cm-control.ps1'); fs.writeFileSync(f, CTL);
  spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f, '-app', String(appId || ''), '-title', String(title || ''), '-action', action], { windowsHide: true });
  return true;
});
app.on('quit', () => ps && ps.kill());
ipcMain.handle('set-fullscreen', (e, v) => { BrowserWindow.fromWebContents(e.sender).setFullScreen(!!v); });
ipcMain.handle('set-on-top', (e, v) => { BrowserWindow.fromWebContents(e.sender).setAlwaysOnTop(!!v); });
ipcMain.handle('start-now-playing', e => { startNowPlaying(BrowserWindow.fromWebContents(e.sender)); return process.platform === 'win32'; });

function createWindow() {
  const win = new BrowserWindow({
    width: 1200, height: 750, backgroundColor: '#05060d', title: 'Syno Music', icon: path.join(__dirname, 'logo.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('enter-full-screen', () => win.webContents.send('fullscreen', true));
  win.on('leave-full-screen', () => win.webContents.send('fullscreen', false));
  win.webContents.on('before-input-event', (e, input) => { if (input.key === 'F11') e.preventDefault(); });
}

ipcMain.handle('open-audio', async () => {
  const r = await dialog.showOpenDialog({
    filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac'] }],
    properties: ['openFile']
  });
  if (r.canceled) return null;
  const file = r.filePaths[0];
  const base = file.replace(/\.[^.]+$/, '');
  let lrc = null;
  try { lrc = fs.readFileSync(base + '.lrc', 'utf8'); } catch {}
  return { path: file, name: path.basename(base), lrc };
});

ipcMain.handle('open-video', async () => {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'Video', extensions: ['mp4', 'webm', 'mkv', 'mov', 'm4v'] }], properties: ['openFile'] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('open-lrc', async () => {
  const r = await dialog.showOpenDialog({
    filters: [{ name: 'Lyrics', extensions: ['lrc'] }], properties: ['openFile']
  });
  return r.canceled ? null : fs.readFileSync(r.filePaths[0], 'utf8');
});

app.whenReady().then(() => {
  // lets the page listen to the computer's own audio (for beat detection). Audio stays on this PC.
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] })
      .then(src => cb({ video: src[0], audio: 'loopback' }))
      .catch(() => cb({}));
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
