// With npm start running, use node scripts/check_lava_music.mjs [base URL].
// Play the packaged edit and check that a loss never replaces its player.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const browser = await chromium.launch({channel:process.env.BROWSER || 'msedge', args:['--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({viewport:{width:390, height:844}, isMobile:true, hasTouch:true});
  const errors = [];
  page.setDefaultTimeout(90000);
  page.on('pageerror', e => {errors.push(e.message); console.error(e);});
  await page.route(/^https:/, r => r.abort());
  await page.route('**/where', r => r.fulfill({json:{lat:34.05,lon:-118.24}}));
  await page.addInitScript(() => {
    window.musicStarts = 0;
    // Observe the music gain separately from breathing, jets and radio.
    const connect = MediaElementAudioSourceNode.prototype.connect;
    MediaElementAudioSourceNode.prototype.connect = function(target, ...rest) {
      if (this.mediaElement.src.endsWith('/audio/lava.mp3') || !this.mediaElement.src) {
        const meter = this.context.createAnalyser();
        target.connect(meter);
        window.musicPeak = () => {
          const data = new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(data);
          return Math.max(...data.map(Math.abs));
        };
      }
      return connect.call(this, target, ...rest);
    };
    const play = HTMLAudioElement.prototype.play;
    HTMLAudioElement.prototype.play = function(...args) {
      if (this.paused && this.src.endsWith('/audio/lava.mp3')) {
        window.musicStarts++;
        window.song = this;
      }
      return play.apply(this, args);
    };
  });
  await page.goto(process.argv[2] || 'http://localhost:8000/');
  const music = page.locator('#lavaMusic');
  const radio = page.locator('#radioToggle');
  const checkLavaControls = async () => {
    assert.ok(await radio.isDisabled());
    assert.ok(await radio.isVisible());
    assert.equal(await radio.getAttribute('aria-pressed'), 'false');
    assert.ok(await page.locator('#radioNow').isHidden());
    const r = await radio.boundingBox(), m = await music.boundingBox();
    assert.equal(r.y, m.y);
    assert.ok(Math.abs(m.x - r.x - r.width) < 2, 'FM and soundtrack controls sit together');
  };
  const playing = page.locator('#lavaMusic[data-state="playing"][aria-pressed="true"]');
  const checkSilent = async () => {
    assert.ok(await music.isHidden());
    assert.equal(await music.getAttribute('data-state'), 'off');
    assert.ok(await page.evaluate(() => !window.song || window.song.paused && window.song.currentTime === 0));
  };
  await checkSilent();
  await page.tap('#launch');
  await page.tap('.mode[data-orbit="low"]');
  await page.locator('#me').evaluate(el => el.open = true);
  await page.fill('#callsign', 'music_test');
  await page.tap('#go');
  await page.locator('#stops #dailyGoal').waitFor();
  await checkSilent();
  for (const id of ['#sound', '#quit']) {
    assert.equal((await page.innerText(id)).trim(), '');
    assert.ok(await page.getAttribute(id, 'aria-label'));
    assert.ok(await page.isVisible(id + ' svg'));
  }
  assert.ok(await radio.isEnabled());
  await radio.tap();
  await page.locator('#radioNow').waitFor();
  const station = await page.locator('#radioNow').boundingBox();
  const toast = await page.locator('#toast').boundingBox();
  if (toast) assert.ok(station.y + station.height < toast.y, 'station details clear the landing message');
  if (process.env.CAPTURE) await page.screenshot({path:join(tmpdir(),'jumper-radio.png')});
  await page.tap('#quit');
  await page.tap('#launch');
  await page.tap('.mode[data-orbit="lava"]');
  await checkSilent();
  assert.equal(await page.evaluate(() => window.musicStarts), 0);
  await page.tap('#go');
  await playing.waitFor();
  await checkLavaControls();
  await page.setViewportSize({width:320, height:640});
  await checkLavaControls();
  const exit = await page.locator('#quit').boundingBox();
  assert.ok(exit.x + exit.width <= 320 && exit.y < 20);
  await page.setViewportSize({width:390, height:844});
  await page.waitForFunction(() => window.song.currentTime > .3);
  assert.ok(await page.evaluate(() => Math.abs(window.song.duration - 197.56) < .2 && window.song.loop));
  await page.waitForFunction(() => window.musicPeak() > .01);
  await page.locator('#pass').waitFor();
  await page.locator('#toast.on').waitFor({state:'hidden'});
  if (process.env.CAPTURE) await page.screenshot({path:join(tmpdir(),'jumper-lavamusic.png')});
  assert.equal(await page.evaluate(() => window.musicStarts), 1);
  await page.locator('#modeDialog[open]').waitFor();
  assert.equal(await page.innerText('#modeTitle'), 'Time ran out');
  assert.equal(await page.locator('body.lava').count(), 1, 'the retry screen stays in Lava');
  assert.equal(await music.getAttribute('data-state'), 'playing');
  const lossTime = await page.evaluate(() => window.song.currentTime);
  assert.ok(lossTime > 10);
  await page.waitForFunction(t => window.song.currentTime > t + .5, lossTime);
  await page.tap('#modeGo');
  await page.locator('body.lava').waitFor();
  await playing.waitFor();
  assert.ok(await page.evaluate(() => window.song.currentTime) > lossTime);
  assert.equal(await page.evaluate(() => window.musicStarts), 1, 'death and retry must keep the same source');
  const sound = await page.getAttribute('#sound', 'aria-pressed');
  await music.tap();
  await page.locator('#lavaMusic[aria-pressed="false"]').waitFor();
  await page.waitForFunction(() => window.musicPeak() < .0001);
  assert.notEqual(await music.getAttribute('data-state'), 'playing');
  assert.equal(await page.getAttribute('#sound', 'aria-pressed'), sound);
  await music.tap();
  await playing.waitFor();
  await page.waitForFunction(() => window.musicPeak() > .01);
  await page.tap('#sound');
  await page.locator('#lavaMusic[data-state="muted"]').waitFor();
  assert.ok(await page.isVisible('#sound .silent'));
  assert.ok(await page.isHidden('#sound .waves'));
  await page.tap('#sound');
  assert.ok(await page.isVisible('#sound .waves'));
  await playing.waitFor();
  assert.equal(await page.evaluate(() => window.musicStarts), 1);
  await page.evaluate(() => { window.song.currentTime = window.song.duration - .35; });
  await page.waitForFunction(() => window.song.currentTime < 3 && !window.song.paused);
  // Inspect the media element in the same event turn as leaving the mode.
  assert.ok(await page.evaluate(() => {
    document.querySelector('#modeTag').click();
    return window.song.paused && window.song.currentTime === 0;
  }));
  await checkSilent();
  assert.equal(await page.locator('body.lava').count(), 0);
  assert.ok(await radio.isEnabled());
  assert.equal(await radio.getAttribute('aria-pressed'), 'true');
  await page.locator('#radioNow').waitFor();
  await page.setViewportSize({width:1100, height:680});
  await page.tap('#modeTag');
  await playing.waitFor();
  await checkLavaControls();
  await page.locator('#pass').waitFor();
  const countdown = await page.locator('#pass').boundingBox();
  const stats = await page.locator('#stats').boundingBox();
  assert.ok(countdown.x + countdown.width + 8 <= stats.x, 'music controls leave room for the countdown');
  if (process.env.CAPTURE) await page.screenshot({path:join(tmpdir(),'jumper-lavadesktop.png')});
  await page.locator('#modeDialog[open]').waitFor();
  await page.getByRole('button', {name:'Keep wandering'}).tap();
  await page.locator('body.lava').waitFor({state:'detached'});
  await checkSilent();
  assert.ok(await radio.isEnabled());
  await radio.tap();
  await page.tap('#sound');
  await page.tap('#sound');
  await checkSilent();
  await page.tap('#modeTag');
  await playing.waitFor();
  await page.tap('#quit');
  await checkSilent();
  const starts = await page.evaluate(() => window.musicStarts);
  await page.tap('#launch');
  await page.tap('.mode[data-orbit="low"]');
  await page.tap('#go');
  await page.locator('#stops #dailyGoal').waitFor();
  await checkSilent();
  await page.tap('#quit');
  await page.tap('#tryJump');
  await page.locator('#jump').filter({hasText:'Line up'}).waitFor();
  await checkSilent();
  assert.equal(await page.evaluate(() => window.musicStarts), starts);
  assert.deepEqual(errors, []);
  console.log('Audio icons, radio lockout and restoration, Lava music, continuous retry, mute and exit passed.');
} finally {
  await browser.close();
}
