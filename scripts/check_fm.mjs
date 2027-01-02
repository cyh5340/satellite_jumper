// With npm start running, use node scripts/check_fm.mjs [base URL].
// Real decoders and Web Audio, with an offline directory and two noise stations.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

// 8-bit mono PCM. Sum/difference of adjacent samples gives each station a different timbre.
function noiseWav(polarity) {
  const rate = 8000, count = rate * 45, wav = Buffer.alloc(44 + count);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
  wav.write('data', 36); wav.writeUInt32LE(count, 40);
  let prev = 0;
  for (let i = 44; i < wav.length; i++) {
    const x = Math.random() - .5;
    wav[i] = 128 + Math.round(64 * (x + polarity * prev));
    prev = x;
  }
  return wav;
}

const base = new URL(process.argv[2] || 'http://localhost:8000/');
const stations = [
  {name:'Test FM 99.5', stationuuid:'a', offset:2, wav:noiseWav(1)},
  {name:'Test FM 100.1', stationuuid:'b', offset:-3, wav:noiseWav(-1)}
];
const browser = await chromium.launch({channel:process.env.BROWSER || 'msedge', args:['--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({viewport:{width:390, height:844}, isMobile:true, hasTouch:true});
  const errors = [], requests = [];
  page.setDefaultTimeout(90000);
  page.on('pageerror', e => {errors.push(e.message); console.error(e);});
  const headers = {'Access-Control-Allow-Origin':'*'};
  // Hold the directory until we hear the receiver's own static in isolation.
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === base.origin) {
      if (url.pathname === '/where') return route.fulfill({json:{lat:34.05, lon:-118.24}});
      return route.continue();
    }
    if (url.host.endsWith('.api.radio-browser.info')) {
      requests.push(url.href);
      if (url.pathname !== '/json/stations/search') return route.fulfill({headers, json:{ok:true}});
      await ready;
      const lat = Number(url.searchParams.get('geo_lat')), lon = Number(url.searchParams.get('geo_long'));
      return route.fulfill({headers, json:stations.map(({name, stationuuid, offset}) => ({
        name, stationuuid, countrycode:'US', hls:0, codec:'AAC',
        geo_lat:lat + offset, geo_long:lon, url_resolved:'https://fm.test/' + stationuuid + '.wav'
      }))});
    }
    if (url.host === 'fm.test') {
      requests.push(url.href);
      const station = stations.find(s => url.pathname === '/' + s.stationuuid + '.wav');
      return route.fulfill({headers, contentType:'audio/wav', body:station.wav});
    }
    return route.abort();
  });
  await page.addInitScript(() => {
    // The suit is already connected when FM is switched on. Meter the new
    // inputs to its master gain so breathing cannot pass the static test.
    const connect = AudioNode.prototype.connect, meters = [], broadcasts = [];
    let master;
    window.streams = [];
    AudioNode.prototype.connect = function(target, ...args) {
      if (target === this.context.destination) master = this;
      if (window.watchFM && target === master) {
        const meter = this.context.createAnalyser();
        connect.call(this, meter);
        meters.push(meter);
      }
      if (this instanceof MediaElementAudioSourceNode && this.mediaElement.src.startsWith('https://fm.test/')) {
        window.streams.push(this.mediaElement);
        const meter = this.context.createAnalyser();
        connect.call(target, meter); // after this station's individual tuning gain
        broadcasts.push(meter);
      }
      return connect.call(this, target, ...args);
    };
    function peak(meter) {
      const data = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(data);
      return Math.max(...data.map(Math.abs));
    }
    window.peaks = () => meters.map(peak);
    window.broadcasts = () => broadcasts.map(peak);
  });
  await page.goto(base.href);
  await page.tap('#launch');
  await page.tap('.mode[data-orbit="low"]');
  await page.locator('#me').evaluate(el => el.open = true);
  await page.fill('#callsign', 'fm_test');
  await page.tap('#go');
  await page.locator('#stops').waitFor();
  await page.evaluate(() => window.watchFM = true);
  await page.tap('#radioToggle');
  await page.locator('#radioNow').waitFor();
  const hiss = await page.waitForFunction(() => {
    const i = window.peaks().findIndex(v => v > .001);
    return i >= 0 && {index:i};
  }, null, {timeout:8000});
  const {index} = await hiss.jsonValue();
  release();

  async function hearStation(choices) {
    const result = await page.waitForFunction(({choices, index}) => {
      const label = document.querySelector('#radioNow b').textContent;
      const station = choices.find(s => label.includes(s.name));
      if (!station) return false;
      const playing = window.streams.some(a => a.src.endsWith('/' + station.stationuuid + '.wav') &&
        !a.paused && !a.muted && a.currentTime > .15);
      const peaks = window.peaks();
      return playing && peaks[index] > .0001 && peaks.some((v,i) => i !== index && v > .001) && station.name;
    }, {choices:choices.map(({name, stationuuid}) => ({name, stationuuid})), index}, {timeout:20000});
    return result.jsonValue();
  }
  const first = await hearStation(stations);
  await page.waitForTimeout(300); // let the first acquisition settle
  const floor = await page.evaluate(index => window.peaks()[index], index);
  await page.tap('#radioNow button');
  await page.waitForFunction(({index, floor}) => {
    const both = window.broadcasts().filter(p => p > .001).length === 2;
    return both && window.peaks()[index] > floor * 2 && document.querySelector('#radioNow small').textContent.includes('MHz');
  }, {index, floor}, {timeout:15000});
  const second = await hearStation(stations.filter(s => s.name !== first));
  assert.ok(await page.evaluate(() => window.streams[0].paused && !window.streams[0].hasAttribute('src')));
  await page.evaluate(() => window.watchFM = false);
  await page.tap('#quit');
  await page.tap('#launch');
  await page.tap('.mode[data-orbit="lava"]');
  const beforeLava = requests.length;
  await page.tap('#go');
  await page.locator('body.lava').waitFor();
  assert.ok(await page.locator('#radioToggle').isDisabled());
  assert.ok(await page.locator('#radioNow').isHidden());
  await page.waitForFunction(() => window.streams.every(a => a.paused) && window.peaks().every(v => v < .0001));
  await page.waitForTimeout(600); // cover multiple radio updates
  assert.equal(requests.length, beforeLava, 'Lava must not search for or open stations');
  assert.deepEqual(errors, []);
  console.log('FM static, mixed reception, handoff and Lava lockout passed:', first, '→', second);
} finally {
  await browser.close();
}
