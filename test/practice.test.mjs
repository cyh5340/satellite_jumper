import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as SAT from 'satellite.js';
import * as THREE from 'three';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const html = read('index.html');
const {ORBITS, CAT_KEYS, TANK} = new Function(html.match(/const CAT_KEYS[\s\S]*?\n\};/)[0] +
  html.match(/const TANK = .+/)[0] + '\nreturn {ORBITS,CAT_KEYS,TANK};')();
const {pickPracticePair, simulateHop, LEAD} = new Function('THREE', read('flight.js') + '\n' +
  read('practice.js') + '\nreturn {pickPracticePair,simulateHop,LEAD};')(THREE);
const R = 6371, scene = v => [v.x, v.z, -v.y];

test('tutorial dismissal exits to the menu and retry starts only the tutorial', () => {
  const events = [];
  const nodes = {'#lesson':{showModal() {}}, '#tryJump':{focus() {}, click() { events.push('retry'); }}};
  const create = new Function('$', 'events', `
    let practice = {};
    function leaveGame() { events.push('leave'); practice = null; }
    function setup() { events.push('setup'); }
    ${html.slice(html.indexOf('const lesson ='), html.indexOf('function openSky()'))}
    return {showLesson, retryPractice};
  `);
  const $ = selector => nodes[selector] ??= {};
  create($, events).showLesson({title:'Docked', fact:'On target'}, true);
  $('#lesson').onclose(); // Escape has no button value
  assert.deepEqual(events, ['leave']);
  assert.equal(nodes['#lessonTip'].hidden, true);

  events.length = 0;
  create($, events).retryPractice({title:'Launch window closed', fact:'Out of reach', tip:'Try again'});
  $('#lesson').returnValue = $('#lessonAction').value;
  $('#lesson').onclose();
  assert.equal(nodes['#lessonAction'].textContent, 'Try again');
  assert.equal(nodes['#lessonTip'].hidden, false);
  assert.deepEqual(events, ['leave', 'retry']);
});
const frame = (sats, ms, sunV) => ({
  sats, ms, sunV, tr:0, R, TANK, ORBITS, CAT_KEYS, BASE:sats.map(s => !s.p),
  posAt:(i,t,p) => sats[i].p.map(x => x/R),
  velAt:(i,p,v) => sats[i].v.map(x => x/R),
  stateOf:i => sats[i]
});

test('practice skips dark, unavailable, high, station, debris and crossing targets', () => {
  const sat = (y, cat = 'starlink') => ({p:[6900,y,0], v:[0,7.6,0], n:15, cat:CAT_KEYS.indexOf(cat)});
  const sats = [sat(0),sat(30,'stations'),sat(32,'junk'),{...sat(34),n:1},{...sat(36),v:[7,0,0]},
    {},sat(40),sat(100),{...sat(0),p:[-6900,0,0]},{...sat(25),p:[-6900,25,0]}];
  const args = frame(sats,0,new THREE.Vector3(1,0,0));
  args.stateOf = i => i === 6 ? null : sats[i];
  assert.deepEqual(pickPracticePair(args),{from:0,to:7});
  args.BASE[7] = true;
  assert.equal(pickPracticePair(args),null);
});

test('real catalog yields a short, affordable daylight practice flight, even after a data gap', () => {
  const rows = read('data/objects.csv').trim().split('\n').slice(1).map(row => row.split(','));
  const epoch = Date.parse(rows.map(f => f[3]).sort()[rows.length >> 1].slice(0,19) + 'Z');
  const sats = rows.map(f => ({cat:CAT_KEYS.indexOf(f[2]), n:+f[4], rec:SAT.json2satrec({
    NORAD_CAT_ID:f[0],OBJECT_NAME:f[1],EPOCH:f[3],MEAN_MOTION:f[4],ECCENTRICITY:f[5],INCLINATION:f[6],
    RA_OF_ASC_NODE:f[7],ARG_OF_PERICENTER:f[8],MEAN_ANOMALY:f[9],BSTAR:f[10],MEAN_MOTION_DOT:f[11],MEAN_MOTION_DDOT:f[12]
  })}));
  function stateOf(i, ms) {
    const r = SAT.propagate(sats[i].rec, new Date(ms));
    return r?.position && {p:scene(r.position),v:scene(r.velocity)};
  }
  for (const ms of [epoch,epoch + 30 * 86400000]) {
    const sunV = new THREE.Vector3(...scene(SAT.sunPos(SAT.jday(new Date(ms))).rsun)).normalize();
    const args = frame(sats.map((s,i) => ({...s,...stateOf(i,ms)})), ms, sunV);
    args.stateOf = stateOf;
    const pair = pickPracticePair(args);
    assert.ok(pair);
    const start = ms + 1000 * LEAD, a = stateOf(pair.from,start), b = stateOf(pair.to,start);
    const delta = b.p.map((v,i) => v-a.p[i]), gap = Math.hypot(...delta);
    assert.ok(gap < ORBITS.low.reach);
    const sim = simulateHop(a, b, [0,0,0,1], TANK, delta.map(x => x/gap));
    assert.ok(sim && !sim.short && sim.need < TANK/2);
    assert.ok(sim.plan.wall.at(-1) <= 13);
    assert.ok(sim.plan.p.every(p => new THREE.Vector3(...p).dot(sunV)>0));
  }
});
