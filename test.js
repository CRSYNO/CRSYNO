// E2E: host + guest in headless Chromium; guest's clock is skewed +5s to prove offset correction.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const host = await (await b.newContext()).newPage();
  const guestCtx = await b.newContext();
  await guestCtx.addInitScript(() => { const d = Date.now; Date.now = () => d() + 5000; });
  const guest = await guestCtx.newPage();
  await host.goto('http://localhost:3000'); await host.click('#create');
  await host.waitForSelector('#hostCtl:not(.hide)');
  const code = await host.textContent('#roomCode');
  await guest.goto('http://localhost:3000'); await guest.fill('#code', code); await guest.click('#join');
  await guest.waitForSelector('#roomCode'); await host.waitForTimeout(1500);
  await host.click('#demo'); await host.waitForTimeout(1500);
  await host.click('#play'); await host.waitForTimeout(4000);
  const pos = p => p.evaluate(() => ({ t: document.getElementById('a').currentTime, p: !document.getElementById('a').paused, s: document.getElementById('status').textContent }));
  const [h, g] = await Promise.all([pos(host), pos(guest)]);
  console.log('after play', h, g, 'diff ms', ((h.t - g.t) * 1000).toFixed(0));
  await host.evaluate(() => { const s = document.getElementById('seek'); s.value = 12; s.dispatchEvent(new Event('change')); });
  await host.waitForTimeout(2500);
  const [h2, g2] = await Promise.all([pos(host), pos(guest)]);
  console.log('after seek', h2.t, g2.t, 'diff ms', ((h2.t - g2.t) * 1000).toFixed(0));
  await host.click('#pause'); await host.waitForTimeout(800);
  console.log('guest paused:', !(await pos(guest)).p);
  await b.close();
})();
