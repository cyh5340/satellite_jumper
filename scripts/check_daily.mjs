// With npm start running, use node scripts/check_daily.mjs [base URL].
// The daily goal follows real Wandering flights in the shared room.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const browser = await chromium.launch({channel:process.env.BROWSER || 'msedge', args:['--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({viewport:{width:390, height:844}, isMobile:true, hasTouch:true});
  const errors = [], rooms = [], snapshots = [];
  const capture = name => process.env.CAPTURE ? page.screenshot({path:join(tmpdir(), 'jumper-'+name+'.png')}) : null;
  const url = process.argv[2] || 'http://localhost:8000/';
  const key = 'jumper.wandering.daily.v1';
  const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  const goal = page.locator('#stops #dailyGoal'), progress = page.locator('#stops #dailyProgress');
  const online = page.locator('#online').filter({hasText:/^[1-9]\d* online$/});
  page.setDefaultTimeout(90000);
  page.on('pageerror', e => {errors.push(e.message); console.error(e);});
  page.on('websocket', ws => { if (new URL(ws.url()).pathname === '/live') rooms.push(ws); });
  page.on('request', r => { if (/\/data\/day-v\d+\.csv/.test(r.url())) snapshots.push(r.url()); });
  await page.route(/^https:/, r => r.abort());
  await page.route('**/where', r => r.fulfill({json:{lat:34.05,lon:-118.24}}));
  await page.addInitScript(() => localStorage.setItem('jumper.control', 'Autopilot'));

  async function enter(orbit) {
    await page.tap('#launch');
    await page.tap('.mode[data-orbit="' + (orbit === 'lava' ? 'lava' : 'low') + '"]');
    if (orbit === 'geo') await page.tap('.pick[data-orbit="geo"]');
    await page.locator('#me').evaluate(el => el.open = true);
    await page.fill('#callsign', 'daily_test');
    await page.tap('#go');
    await online.waitFor();
    if (orbit !== 'lava') {
      await goal.waitFor();
      await progress.waitFor();
    }
  }

  // A legacy link must not replace the live sky or launch a separate mode.
  await page.goto(new URL('?daily=2024-02-29#fuel=30.0', url).href);
  await page.locator('#wait').waitFor({state:'detached'});
  assert.ok(await page.isVisible('#launch') && await page.isVisible('#openPassport'));
  assert.equal(await page.locator('#openDaily, #dailyDialog, #dailyHUD').count(), 0);
  assert.equal(rooms.length, 0);
  await capture('dailyhome');
  await enter('low');
  assert.equal(rooms.length, 1);
  const clock = await page.evaluate(() => window.jumper.now());
  assert.ok(Math.abs(clock - Date.now()) < 5000);
  await page.waitForFunction(before => window.jumper.now() > before + 250, clock);
  await page.getByText('Three Stops · 0/3').waitFor();
  assert.ok((await goal.innerText()).trim());
  const before = await progress.innerText();
  await capture('dailylow');
  await page.tap('#stopToggle');
  await page.getByText('Start challenge', {exact:true}).waitFor();
  assert.ok(await goal.isVisible());
  assert.equal(await progress.innerText(), before);

  await page.tap('#jump');
  await page.waitForFunction(() => document.querySelector('#jumps').textContent === '1');
  await progress.waitFor();
  await online.waitFor();
  assert.ok(rooms.length === 1 && !rooms[0].isClosed(), 'the jump keeps its original room connection');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  const record = await saved(), after = await progress.innerText();
  assert.equal(record.day, new Date().toISOString().slice(0,10));
  assert.ok(record.progress >= 0);
  if (record.progress > 0) assert.notEqual(after, before);
  console.log('Daily goal:', await goal.innerText(), before, '→', after);
  await capture('dailylanding');
  await page.tap('#ridePassport');
  assert.equal(await page.innerText('#passportObjects b'), '1');
  await page.fill('#passportSearch', 'not a matching satellite');
  assert.equal(await page.locator('#passportList li').count(), 0);
  await page.fill('#passportSearch', '');
  assert.equal(await page.locator('#passportList li').count(), 1);
  await page.tap('#passportPlaces');
  await capture('places');
  await page.getByRole('button',{name:'Close passport'}).tap();
  await page.tap('#quit');

  // A short jump may not qualify for today's goal. In that case seed one
  // qualifying jump so this reload still checks restoration of nonzero progress.
  if (record.progress === 0) {
    record.progress = 1;
    await page.evaluate(({key, record}) => localStorage.setItem(key, JSON.stringify(record)), {key, record});
  }
  await page.setViewportSize({width:1080, height:660});
  await page.reload();
  await page.locator('#menuLinks #tryJump').waitFor();
  assert.match(await page.innerText('#passportCount'), /1 object/i);
  await enter('geo');
  assert.ok(await page.isHidden('#stopToggle'));
  assert.deepEqual(await saved(), record);
  if (record.progress === 1) assert.match(await progress.innerText(), /1\s*\//);
  else assert.equal(await progress.innerText(), after);
  await capture('dailyhigh');
  await page.tap('#quit');

  await enter('lava');
  await page.locator('body.lava').waitFor();
  assert.ok(await goal.isHidden() && await progress.isHidden());
  const room = rooms.at(-1);
  await page.tap('#modeTag');
  await progress.waitFor();
  assert.ok(!room.isClosed(), 'switching back to Wandering keeps the same room');
  assert.deepEqual(await saved(), record);
  await page.tap('#quit');
  const count = rooms.length;
  await page.tap('#tryJump');
  await page.locator('#jump').filter({hasText:'Line up'}).waitFor();
  assert.ok(await goal.isHidden() && await progress.isHidden());
  assert.deepEqual(await saved(), record);
  assert.equal(rooms.length, count);
  assert.deepEqual(snapshots, []);
  assert.deepEqual(errors, []);
  console.log('Wandering daily goal, live clock and room, Passport, persistence and mode boundaries passed.');
} finally {
  await browser.close();
}
