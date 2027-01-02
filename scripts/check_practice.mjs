// Run with npm start in a separate terminal. BROWSER can select a different Chromium channel.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const browser = await chromium.launch({channel:process.env.BROWSER || 'msedge', args:['--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({viewport:{width:390, height:844}, isMobile:true, hasTouch:true});
  const errors = [], connections = [], clips = [];
  const capture = name => process.env.CAPTURE ? page.screenshot({path:join(tmpdir(), 'jumper-' + name + '.png')}) : null;
  page.setDefaultTimeout(90000);
  page.on('pageerror', e => {errors.push(e.message); console.error(e);});
  page.on('websocket', ws => connections.push(ws.url()));
  page.on('request', req => { if (req.url().endsWith('/img/jump.mp4')) clips.push(req.url()); });
  await page.route(/^https:/, r => r.abort());
  await page.route('**/where', r => {
    connections.push('location');
    return r.fulfill({json:{lat:34.05,lon:-118.24}});
  });
  // Practice has its own view and coaching, even for returning pilots.
  const hintsOff = !!process.env.CHECK_SETUP;
  await page.addInitScript(disabled => {
    localStorage.setItem('jumper.mode', 'map');
    localStorage.setItem('jumper.control', 'Autopilot');
    if (disabled) localStorage.setItem('jumper.tutorial', '0');
  }, hintsOff);
  await page.goto(process.argv[2] || 'http://localhost:8000/');
  assert.ok(await page.isVisible('#entry #tryJump'));
  assert.equal(await page.isChecked('#showTips'), !hintsOff);
  assert.equal(await page.textContent('#practiceNote'), '');
  await capture('title');
  await page.getByRole('button', {name:'Tutorial', exact:true}).tap();
  await page.locator('#jump').filter({hasText:'Line up'}).waitFor();
  await page.locator('#aimT').waitFor();
  await capture('aim');
  assert.match(await page.innerText('#tip'), /Drag/);
  assert.match(await page.innerText('#range'), /Tutorial/);
  console.log(await page.innerText('#range'));
  const dot = await page.locator('#aimV').boundingBox();
  const ring = await page.locator('#aimT').boundingBox();
  assert.ok(ring.x >= 0 && ring.x + ring.width <= 390, 'target fits within phone viewport');
  await page.mouse.move(dot.x + dot.width/2, dot.y + dot.height/2);
  await page.mouse.down();
  await page.mouse.move(ring.x + ring.width/2, ring.y + ring.height/2, {steps:8});
  await page.mouse.up();
  await page.locator('#burn').waitFor();
  const burn = await page.locator('#burn').boundingBox();
  await page.mouse.move(burn.x + burn.width/2, burn.y + burn.height/2);
  await page.mouse.down();
  await capture('burn');
  await page.locator('#lesson').waitFor({timeout:150000});
  await page.mouse.up();
  console.log(await page.innerText('#lesson'));
  await capture('landing');
  assert.equal(await page.innerText('#lessonStage'), 'TUTORIAL COMPLETE');
  assert.match(await page.innerText('#lessonTitle'), /Docked/);
  assert.deepEqual(await page.locator('#lesson button').allTextContents(), ['Play', 'Main menu']);
  assert.doesNotMatch(await page.innerText('#lesson'), /Three Stops|callsign|solo/i);
  assert.ok(await page.isHidden('#stops'));
  assert.equal(await page.evaluate(() => localStorage.getItem('jumper.wandering.daily.v1')), null);
  assert.equal(clips.length, 0);
  assert.deepEqual(connections, []);
  assert.deepEqual(await page.evaluate(() => ['jumper.mode','jumper.control','jumper.tutorial','orbitnow.obs'].map(k=>localStorage.getItem(k))),
    ['map','Autopilot', hintsOff ? '0' : null, null]);
  if (process.env.CHECK_SETUP) {
    await page.tap('#lessonAction');
    await page.locator('#setup').waitFor();
    assert.equal(clips.length, 0);
  } else {
    await page.tap('#lesson [value=menu]');
    await page.locator('#entry').waitFor();
    assert.deepEqual(connections, []);
    assert.equal(await page.innerText('#passportCount'), '1 object');
    assert.ok(await page.isVisible('#menuLinks #tryJump'));
    await capture('returning');
    await page.reload();
    await page.locator('#menuLinks #tryJump').waitFor();
    assert.ok(!await page.isChecked('#showTips'));
    assert.deepEqual(connections, []);
    await page.tap('#launch');
  }
  await page.locator('#setup #showTips').waitFor();
  assert.ok(!await page.isChecked('#showTips'));
  assert.ok(!await page.locator('body.practice').count());
  await page.click('.mode[data-orbit="low"]');
  await page.locator('#me').evaluate(el => el.open = true);
  await page.fill('#callsign', 'practice_test');
  await page.tap('#go');
  await page.getByText('Three Stops · 0/3').waitFor();
  await page.locator('#online').filter({hasText:/^\d+ online$/}).waitFor();
  assert.ok(await page.isHidden('#coach') && await page.isHidden('#tip'));
  assert.equal(await page.innerText('#ridePassport b'), '1');
  await page.tap('#tutBtn');
  await page.locator('#guideDialog video').waitFor();
  await page.waitForFunction(() => document.querySelector('#guide video').currentTime > 0);
  assert.equal(clips.length, 1);
  await page.getByLabel('Show flight hints').check();
  await page.getByRole('button', {name:'Back to game'}).tap();
  await page.waitForFunction(() => document.querySelector('#guide video').paused);
  await page.tap('#quit');
  assert.ok(await page.isHidden('#toast'));
  await page.setViewportSize({width:1024,height:640});
  await capture('menu');
  await page.click('#launch');
  await page.locator('#setup #showTips').waitFor();
  assert.ok(await page.isChecked('#showTips'));
  assert.ok(await page.isHidden('#guide video'));
  assert.equal(clips.length, 1);
  await capture('setup');
  await page.click('.mode[data-orbit="lava"]');
  await page.locator('#me').evaluate(el => el.open = true);
  await page.fill('#callsign', 'practice_test');
  await page.click('#go');
  await page.locator('#online').filter({hasText:/^\d+ online$/}).waitFor();
  await page.locator('#modeDialog[open]').waitFor();
  await capture('timeout');
  console.log(await page.innerText('#modeDialog'));
  assert.equal(await page.innerText('#modeTitle'), 'Time ran out');
  assert.match(await page.innerText('#modeScore'), /0 jumps/);
  assert.ok(await page.innerText('#modeTip'));
  await page.click('#modeGo');
  await page.locator('body.lava').waitFor();
  assert.equal(await page.isVisible('#modeDialog'), false);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
