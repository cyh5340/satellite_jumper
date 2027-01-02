// Run against a fresh local room with the same browser as mobile_perf.mjs.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const browser = await chromium.launch({channel: process.env.BROWSER || 'msedge', args: ['--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e); });
  await page.route(/^https:/, r => r.abort());
  await page.route('**/where', r => r.fulfill({json:{lat:34.05,lon:-118.24}}));
  // On the four-destination day, carry one earlier visit into Three Stops.
  // The final docking should then complete both goals in a single report.
  const day = new Date().toISOString().slice(0,10);
  const visits = Date.parse(day) / 86400000 % 4 === 0;
  if (visits) await page.addInitScript(day => {
    localStorage.setItem('jumper.wandering.daily.v1', JSON.stringify({day, ids:[1], progress:1}));
  }, day);
  await page.goto(process.argv[2] || 'http://localhost:8000/');
  await page.click('#launch');
  await page.click('.mode[data-orbit="low"]');
  await page.locator('#me').evaluate(el => el.open = true);
  await page.fill('#callsign','stops_test');
  await page.click('#go');
  await page.getByText('Three Stops · 0/3').waitFor();
  await page.locator('#dailyGoal').waitFor();
  if (visits) assert.equal(await page.innerText('#dailyProgress'), '1/4');
  if (process.env.CAPTURE) await page.screenshot({path:join(tmpdir(), 'jumper-wandering.png')});
  await page.tap('#ridePassport');
  assert.equal(await page.innerText('#passportObjects b'), '0');
  await page.getByRole('button',{name:'Close passport'}).tap();
  await page.click('#stopToggle');
  await page.getByText('Start challenge').click();
  await page.click('#handBtn');
  for (let i = 1; i <= 3; i++) {
    const target = i === 1 ? '#jump' : '#cheapRoute';
    await page.locator(target).waitFor({timeout:60000});
    console.log('Jump', i, await page.innerText('#stops'));
    await page.click(target);
    await page.waitForFunction(n => Number(document.querySelector('#jumps').textContent) === n, i, {timeout:60000});
    if (i < 3) assert.match(await page.textContent('#toast'), /Autopilot.*fuel used/);
  }
  await page.locator('#report').waitFor();
  console.log(await page.innerText('#report'));
  assert.equal(await page.locator('#legs li').count(), 3);
  assert.ok(await page.isVisible('#reportDiscovery'));
  if (visits) assert.match(await page.innerText('#reportDiscovery'), /Daily goal complete/);
  assert.equal(await page.innerText('#ridePassport b'), '3');
  await page.getByText('Fly again',{exact:true}).click();
  await page.getByText('Three Stops · 0/3').waitFor();
  assert.equal(await page.innerText('#stopFuel'),'0.0% used');
  if (visits) {
    assert.match(await page.innerText('#dailyProgress'), /Complete/);
    await page.tap('#ridePassport');
    assert.ok(await page.locator('#passportStamps .pp-earned').filter({hasText:'Daily pilot'}).isVisible());
    await page.getByRole('button',{name:'Close passport'}).tap();
  }
  await page.click('#stopToggle');
  await page.locator('#modeDialog').waitFor();
  await page.click('#modeGo');
  await page.locator('body.lava').waitFor();
  assert.equal(await page.isVisible('#stops'),false);
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
