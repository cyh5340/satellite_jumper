import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as SAT from 'satellite.js';

const source = readFileSync(new URL('../radio.js', import.meta.url), 'utf8');
const {radioLink, radioHorizon, radioStation, radioFrequency, radioAntennaDb, radioMix} =
  new Function('SAT', source + '\nreturn {radioLink, radioHorizon, radioStation, radioFrequency, radioAntennaDb, radioMix};')(SAT);
const RAD = Math.PI / 180, A = 6378.137;
const over = (lat, lon, height) => SAT.geodeticToEcf({latitude:lat * RAD, longitude:lon * RAD, height});
const at = (geo_lat, geo_long) => ({geo_lat, geo_long});
const near = (x, y, by) => assert.ok(Math.abs(x - y) <= by, `${x} is not within ${by} of ${y}`);

test('distance and elevation follow a straight line from the transmitter', () => {
  const up = radioLink(at(48.86, 2.35), over(48.86, 2.35, 550));
  near(up.km, 550, .01); near(up.elevation / RAD, 90, .1);
  // Along the equator the ellipsoid is a circle, so plane trigonometry gives the answer.
  for (const east of [2, 10, 20]) {
    const r = A + 550, c = Math.cos(east * RAD), km = Math.sqrt(A * A + r * r - 2 * A * r * c);
    const link = radioLink(at(0, east), over(0, 0, 550));
    near(link.km, km, .01); near(link.elevation, Math.asin((r * c - A) / km), 1e-6);
  }
});

test('a station is lost exactly at the horizon, across the date line too', () => {
  for (const height of [400, 550, 1200, 35786]) {
    const you = over(0, 179, height), edge = radioHorizon(you) / A / RAD;
    near(edge, Math.acos(A / (A + height)) / RAD, 1e-9);
    assert.ok(radioLink(at(0, 179 + edge - .01 - 360), you).elevation > 0);
    assert.ok(radioLink(at(0, 179 + edge + .01 - 360), you).elevation < 0);
  }
  assert.ok(radioLink(at(0, 180), over(0, 0, 550)).elevation < 0);
  assert.equal(radioLink(at(0, 30), over(0, 0, 550)).level, 0);
});

test('the signal loses 6 dB with each doubling of distance and gets noisy from high orbit', () => {
  const low = radioLink(at(0, 0), over(0, 0, 500)), twice = radioLink(at(0, 0), over(0, 0, 1000)), geo = radioLink(at(0, 0), over(0, 0, 35786));
  near(low.snr - twice.snr, 6.02, .01);
  assert.ok(low.level > .8 && low.hiss > .1);
  assert.equal(geo.hiss, 1);
  assert.equal(geo.level, 0);
});

test('FM arrays favour low angles and have weaker side lobes above the first null', () => {
  near(radioAntennaDb(-RAD), 0, .01);
  assert.ok(radioAntennaDb(5 * RAD) > -3);
  assert.ok(radioAntennaDb(17 * RAD) < -25);
  assert.ok(radioAntennaDb(26 * RAD) > -15 && radioAntennaDb(26 * RAD) < -10);
  near(radioAntennaDb(90 * RAD), -32, .1);
  for (const [height, offset] of [[550, 18], [35786, 76]]) {
    const you = over(0, 0, height);
    const overhead = radioLink(at(0, 0), you), low = radioLink(at(0, offset), you);
    assert.ok(low.km > overhead.km && low.snr > overhead.snr + 15);
    assert.ok(low.level > .5 && low.hiss < overhead.hiss);
  }
});

test('frequency comes from FM names including decimal commas and whole MHz labels', () => {
  for (const [name, expected] of [['99.5 FM', 99.5], ['Radio 88,7', 88.7], ['FM104', 104], ['98 MHz', 98],
    ['100% hits 96.3', 96.3], ['105.1FM', 105.1], ['Citi FM', null], ['Radio 1999', null],
    ['Top 100', null], ['87.1', null], ['108.3 FM', null]]) assert.equal(radioFrequency({name}), expected, name);
  const you = over(0, 0, 550), station = at(0, 0);
  assert.equal(radioLink(station, you).snr, radioLink({...station, name:'98 MHz'}, you).snr);
});

test('both stations leak into a noisy tuning gap, with more bleed for close frequencies', () => {
  const a = {mhz:99.5, level:.98}, b = {mhz:103.1, level:.94};
  const start = radioMix(a, b, 0, 1), end = radioMix(a, b, 1, 1);
  const gap = radioMix(a, b, .5, 1), adjacent = radioMix(a, {...b, mhz:99.7}, .5, 1);
  assert.ok(start.outgoing > .8 && start.incoming === 0 && start.hiss > 0);
  assert.ok(end.incoming > .8 && end.outgoing === 0 && end.hiss > 0);
  assert.ok(gap.incoming > 0 && gap.outgoing > 0 && gap.hiss > 5 * start.hiss);
  assert.ok(adjacent.incoming > gap.incoming && adjacent.outgoing > gap.outgoing && adjacent.hiss < gap.hiss);
  const weak = radioMix(null, {level:.3}, 1, 1), off = radioMix(null, null, 1, 1);
  assert.ok(weak.hiss > end.hiss && weak.cutoff < end.cutoff && weak.incoming < end.incoming);
  assert.ok(off.hiss > weak.hiss && off.incoming === 0 && off.outgoing === 0);
  assert.notEqual(weak.hiss, radioMix(null, {level:.3}, 1, 1.2).hiss);
});

test('only secure FM streams with a real place are used', () => {
  const s = {name:'Rádio JB 99.9', codec:'AAC+', hls:0, url_resolved:'https://x.test/a', geo_lat:-22.9, geo_long:-43.2};
  assert.ok(radioStation(s)); assert.ok(radioStation({...s, name:'Citi FM'}));
  for (const bad of [{name:'Jazz Online'}, {name:'Radio 1999'}, {hls:1}, {codec:'FLAC'}, {url_resolved:'http://x.test/a'}, {geo_lat:null},
    {geo_lat:36.204824, geo_long:138.252924}, {geo_lat:51.165691, geo_long:10.451526}, {geo_lat:31.0545, geo_long:-97.5635}])
    assert.ok(!radioStation({...s, ...bad}), JSON.stringify(bad));
  assert.ok(radioStation({...s, geo_lat:48.8566, geo_long:2.3522})); // Paris is a real pin, however many share it
});

function receiver(stations) {
  const power = {title:'Live FM', setAttribute(name, value) { this[name] = value; }}, next = {};
  const title = {}, place = {};
  const box = {
    querySelectorAll: s => s === 'button' ? [power, next] : [title, place],
    classList:{toggle: (key, value) => { box[key] = value; }}
  };
  const gains = [], streams = [], lookups = [];
  const node = () => ({context:ctx, connect: target => target, disconnect() {}, start() {},
    frequency:{setTargetAtTime(value) { this.value = value; }}, Q:{}});
  const ctx = {
    currentTime:1, createBufferSource:node, createBiquadFilter:node, createMediaElementSource:node,
    createGain() {
      const gain = {setTargetAtTime(value) { this.value = value; }, cancelScheduledValues() {},
        setValueAtTime(value) { this.value = value; }};
      gains.push(gain);
      return {...node(), gain};
    }
  };
  class Stream {
    constructor() { streams.push(this); this.readyState = 4; }
    play() { return Promise.resolve(); }
    pause() { this.paused = true; }
    removeAttribute(key) { delete this[key]; }
    load() {}
  }
  const fetch = async (url, opts) => {
    if (!url.includes('stations/search')) return;
    lookups.push(opts.signal);
    return {ok:true, json:async () => stations};
  };
  let saved = 'on';
  const create = new Function('SAT', 'document', 'navigator', 'localStorage', 'fetch', 'Audio', source + '\nreturn createRadio;')(
    SAT, {addEventListener() {}}, {userAgent:''}, {getItem:() => saved, setItem:(_, v) => { saved = v; }}, fetch, Stream);
  const radio = create(box, {tap:() => ({ctx})});
  const update = (position = over(0, 0, 550)) => radio.update(position, false);
  return {radio, update, power, next, box, gains, streams, lookups, ctx, title, place, saved:() => saved};
}

const overhead = {...at(0, 0), name:'Local FM 99.5', codec:'AAC', url_resolved:'https://x.test/near'};
const lowAngle = {...at(0, 18), name:'Coast FM 99.7', codec:'AAC', url_resolved:'https://x.test/far'};

test('the stronger low-angle station wins, both play in the gap and Lava cuts both', async () => {
  const {update, radio, next, streams, gains, lookups, ctx, title, place} = receiver([overhead, lowAngle]);
  update();
  await new Promise(setImmediate);
  ctx.currentTime += 1;
  update();
  assert.equal(title.textContent, lowAngle.name);
  assert.equal(streams.length, 1);
  const floor = gains[0].value;
  await next.onclick();
  ctx.currentTime += .65;
  update();
  assert.equal(place.textContent, '99.6 MHz');
  assert.equal(gains.length, 3);
  assert.ok(gains[0].value > floor * 3 && gains[1].value > 0 && gains[2].value > 0);
  assert.ok(streams.every(s => !s.muted && !s.paused));
  await next.onclick();
  assert.equal(lookups.length, 2, 'a second click during tuning cannot leak a third stream');
  radio.setDisabled(true);
  assert.ok(gains.every(g => g.value === 0));
  assert.ok(streams.every(s => s.paused && !s.src));
});

test('a brief dropout recovers in place, setting below the horizon closes the stream', async () => {
  const {update, streams, gains, lookups, ctx} = receiver([overhead]);
  update();
  await new Promise(setImmediate);
  ctx.currentTime += 1;
  update();
  const floor = gains[0].value;
  streams[0].readyState = 2;
  update();
  assert.ok(gains[0].value > floor && gains[1].value === 0);
  ctx.currentTime += .5;
  streams[0].readyState = 4;
  update();
  assert.ok(gains[1].value > 0);
  assert.equal(lookups.length, 1);
  update(over(0, 45, 550));
  assert.ok(streams[0].paused && !streams[0].src);
  await new Promise(setImmediate);
  update(over(0, 45, 550));
  assert.equal(lookups.length, 2);
  assert.equal(streams.length, 1);
});

test('Lava stops live FM, silences static and cancels tuning without changing the saved preference', async () => {
  const {radio, update, power, next, box, gains, streams, lookups, ctx, saved} = receiver([overhead]);
  update();
  await new Promise(setImmediate);
  ctx.currentTime += 1;
  update();
  assert.ok(gains.every(g => g.value > 0));
  assert.equal(streams[0].muted, false);

  radio.setDisabled(true);
  assert.ok(power.disabled && next.disabled && !box.on);
  assert.equal(power['aria-pressed'], 'false');
  assert.match(power.title, /unavailable/);
  assert.ok(gains.every(g => g.value === 0));
  assert.ok(streams[0].paused && !streams[0].src);
  power.onclick(); next.onclick(); update();
  assert.equal(lookups.length, 1);
  assert.equal(saved(), 'on');

  radio.setDisabled(false);
  assert.ok(!power.disabled && !next.disabled && box.on);
  assert.equal(power.title, 'Live FM');
  update();
  assert.equal(lookups.length, 2);
  radio.setDisabled(true);
  assert.ok(lookups[1].aborted);
  await new Promise(setImmediate);
  assert.equal(streams.length, 1, 'a late lookup cannot start a stream during Lava');
});
