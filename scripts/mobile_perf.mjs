// Mobile smoothness check: emulates a phone in Edge/Chrome, throttles the CPU and records frame times per screen.
// Usage: npm start (in another shell), then  node scripts/mobile_perf.mjs [url] [cpuSlowdown=4]
// ponytail: desktop GPU, phone viewport and CPU only. A real phone GPU is slower; treat results as a best case.
import { chromium } from 'playwright-core';

const url = process.argv[2] || 'http://localhost:8000/';
const slow = +(process.argv[3] || 4);
const channel = process.env.BROWSER || 'msedge';
const browser = await chromium.launch({ channel, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  geolocation: { latitude: 34.05, longitude: -118.24 }, permissions: ['geolocation'] });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
page.on('pageerror', e => console.log('pageerror:', e.message));

// Frame intervals from rAF, plus long tasks.
await page.addInitScript(() => {
  window.__ft = []; let last = 0;
  const tick = t => { if (last) window.__ft.push(t - last); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.__lt = [];
  new PerformanceObserver(l => l.getEntries().forEach(e => window.__lt.push(e.duration))).observe({ type: 'longtask', buffered: true });
});

async function measure(name, ms = 5000, during) {
  await page.evaluate(() => { window.__ft = []; window.__lt = []; });
  await Promise.all([page.waitForTimeout(ms), during && during()]);
  const { ft, lt } = await page.evaluate(() => ({ ft: window.__ft, lt: window.__lt }));
  const s = [...ft].sort((a, b) => a - b), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))] || 0;
  const avg = ft.reduce((a, b) => a + b, 0) / (ft.length || 1);
  const row = { screen: name, fps: +(1000 / avg).toFixed(1), p50ms: +q(0.5).toFixed(1), p95ms: +q(0.95).toFixed(1), maxms: +(s.at(-1) || 0).toFixed(0),
    jank: ft.filter(d => d > 50).length, longTasks: lt.length };
  console.log(JSON.stringify(row)); return row;
}
const drag = async (x0, y0, dx, dy, steps = 30) => {
  for (let k = 0; k < 4; k++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dx * i / steps, y: y0 + dy * i / steps }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
};

const t0 = Date.now();
await page.goto(url, { waitUntil: 'load' });
console.log(JSON.stringify({ load: 'page', ms: Date.now() - t0, renderer: await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2'), d = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown'; }), canvas: await page.evaluate(() => { const c = document.querySelector('#gl'); return `${c.width}x${c.height}`; }) }));
await page.waitForFunction(() => window.jumper && document.querySelector('#countTxt').textContent !== '…', null, { timeout: 120000 });
console.log(JSON.stringify({ load: 'orbits', ms: Date.now() - t0 }));
const rows = [];
rows.push(await measure('title (idle)'));
rows.push(await measure('title (drag)', 5000, () => drag(200, 450, 150, 40)));
await page.tap('#launch');
await page.fill('#callsign', 'perf_' + Math.floor(Math.random() * 1e4));
await page.fill('#where', '34.05, -118.24'); await page.locator('#where').dispatchEvent('input'); await page.locator('#where').dispatchEvent('change');
await page.waitForFunction(() => !document.querySelector('#go').disabled, null, { timeout: 30000 });
await page.tap('#go');
await page.waitForFunction(() => window.jumper.phase === 'play', null, { timeout: 30000 });
const mode = await page.evaluate(() => document.querySelector('#viewBtn').textContent);
console.log(JSON.stringify({ startView: mode }));
rows.push(await measure('play ride (idle)'));
rows.push(await measure('play ride (drag look)', 5000, () => drag(200, 450, 160, 60)));
await page.evaluate(() => window.jumper.cands.length && window.jumper.jumpTo(window.jumper.cands[0].i));
rows.push(await measure('play ride (jumping)', 4000));
await page.tap('#viewBtn'); await page.waitForTimeout(500);
rows.push(await measure('play map (idle)'));
rows.push(await measure('play map (drag spin)', 5000, () => drag(200, 450, 150, 40)));
await page.goto(new URL('tracker/', url).href, { waitUntil: 'load' });
await page.waitForTimeout(8000); // catalog download and parse
rows.push(await measure('tracker (idle)'));
rows.push(await measure('tracker (drag spin)', 5000, () => drag(200, 450, 150, 40)));
console.table(rows);
await browser.close();
