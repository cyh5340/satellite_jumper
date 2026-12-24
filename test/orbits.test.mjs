// The geostationary game only works if the belt links up at its jump reach, so check in the current data that most
// of it is one group, jump by jump: you start in that group, on the satellite nearest you. The hops
// themselves are tested in flight.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as SAT from 'satellite.js';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const {ORBITS} = new Function(html.match(/const CAT_KEYS[\s\S]*?\n\};/)[0] + 'return {ORBITS};')();
const rows = fs.readFileSync(new URL('../data/objects.csv', import.meta.url), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
const when = new Date(rows.map(f => f[3]).sort()[rows.length >> 1].slice(0, 19) + 'Z'); // median epoch of the data

test('the page scripts parse', () => { // the tests below only read parts of them
  for (const f of ['eva.js', 'earth.js', 'facts.js', 'flight.js', 'presence.js']) new Function(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
  for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(js);
});

test('fewer pixels are drawn only where that makes frames faster', () => {
  const createPacer = new Function(fs.readFileSync(new URL('../earth.js', import.meta.url), 'utf8') + '\nreturn createPacer;')();
  const play = cost => { const pace = createPacer(); let s = 1; for (let i = 0; i < 2000; i++) s = pace(cost(s, i)) ?? s; return s; };
  assert.equal(play(() => 16.7), 1); // fast enough
  assert.equal(play(() => 33.3), 1); // a 30 Hz screen: fewer pixels change nothing, so back to all of them
  assert.equal(play((s, i) => i % 40 ? 16.7 : 120), 1); // a hitch now and then
  const slow = play(s => 40 * s * s); assert.ok(slow < 0.8 && slow >= 0.4, `ends at ${slow}`);
});

test('the geostationary belt links up at its reach', () => {
  const geo = ORBITS.geo, belt = rows.map(f => ({n: +f[4], e: +f[5], f})).filter(geo.start).map(({f}) => {
    const rec = SAT.json2satrec({NORAD_CAT_ID: f[0], OBJECT_NAME: f[1], EPOCH: f[3], MEAN_MOTION: f[4], ECCENTRICITY: f[5], INCLINATION: f[6], RA_OF_ASC_NODE: f[7], ARG_OF_PERICENTER: f[8], MEAN_ANOMALY: f[9], BSTAR: f[10], MEAN_MOTION_DOT: f[11], MEAN_MOTION_DDOT: f[12]});
    return {name: f[1], p: SAT.propagate(rec, when).position};
  });
  const km = (a, b) => Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y, a.p.z - b.p.z), seen = new Set();
  let big = [];
  for (const s of belt) if (!seen.has(s)) {
    const q = [s]; seen.add(s);
    for (let h = 0; h < q.length; h++) for (const v of belt) if (!seen.has(v) && km(q[h], v) < geo.reach) { seen.add(v); q.push(v); }
    if (q.length > big.length) big = q;
  }
  assert.ok(big.length >= 0.85 * belt.length, `only ${big.length} of ${belt.length} geostationary satellites link up`);
});

test('nobody is stranded: a full tank with nothing in reach still finds a satellite, an empty one waits', () => {
  const R = 6371, v = 7.6 / R; // three satellites: you, one 3,000 km ahead on your orbit, one closer but head-on
  const run = new Function('R', 'P', 'VEL', 'fuel', 'BASE', fs.readFileSync(new URL('../flight.js', import.meta.url), 'utf8') + html.match(/const TANK = .+/)[0] + `
    const N = 3, REACH = 800 / R, ATMOSPHERE_R = 1 + 100 / R, phase = 'play', plat = 0, flight = null, mode = 'map', geo = null;
    const ST = new Float32Array(N), tmp = [0, 0, 0], tmpV = [0, 0, 0], at = a => ({x: a[0], y: a[1], z: a[2]}), PP = at(P[0]), PV = at(VEL[0]); let cands;
    const posAt = (i, t, o) => Object.assign(o, P[i]), velAt = (i, p, o) => Object.assign(o, VEL[i]);
    ` + html.match(/function segMinR\([\s\S]*?(?=function jumpTo)/)[0] + '\nupdateReach(0); return {cands, TANK};');
  const r = 1.2, a = 3000 / R / r, P = [[r, 0, 0], [r * Math.cos(a), r * Math.sin(a), 0], [r * Math.cos(-0.35), r * Math.sin(-0.35), 0]];
  const VEL = [[0, v, 0], [-v * Math.sin(a), v * Math.cos(a), 0], [0, -v, 0]], base = new Float32Array(3);
  const full = run(R, P, VEL, 15, base);
  assert.equal(full.TANK, 15); assert.deepEqual(full.cands.map(c => c.i), [1]); assert.ok(full.cands[0].dv <= 15);
  assert.equal(run(R, P, VEL, 13, base).cands.length, 0);
});

test('the title view puts the Moon beside the astronaut, lights its face and keeps the ground sunlit', async () => {
  const THREE = await import('three'), D = Math.PI / 180, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const run = new Function('THREE', 'sky', 'sunV', 'fF', 'fU', 'fR', 'fB', 'fP', 'DEG', 'R', 'Y', 'innerWidth', 'innerHeight',
    html.match(/const mA = [\s\S]*?\nfunction menuFrame\(jd\) \{[\s\S]*?\n\}/)[0] + '\nmenuFrame(0);');
  const sunV = V(0.3, 0.5, -0.8).normalize(), side = V().crossVectors(sunV, V(0, 1, 0)).normalize();
  for (const aspect of [2.03, 0.46]) for (const elong of [60, 95, 120, 150, 179]) for (const roll of [0, 2, 4]) {
    const m = sunV.clone().applyAxisAngle(side.clone().applyAxisAngle(sunV, roll), elong * D);
    const f = {F: V(), U: V(), R: V(), B: V(), P: V()};
    run(THREE, {ephemeris: () => ({moon: [60 * m.x, -60 * m.z, 60 * m.y]})}, sunV, f.F, f.U, f.R, f.B, f.P, D, 6371, V(0, 1, 0), 800 * aspect, 800);
    const up = f.P.clone().normalize(), back = V().crossVectors(f.R, up);
    if (elong < 90) { assert.ok(Math.abs(up.y - Math.sin(20 * D)) < 1e-9, 'near new Moon the title keeps its 20°N morning view'); continue; }
    const az = -Math.atan(0.3 * Math.tan(19 * D) * aspect), el = -14 * D, sunUp = Math.asin(sunV.dot(up)) / D;
    assert.ok(V(m.dot(f.R), m.dot(up), m.dot(back)).distanceTo(V(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az))) < 1e-9,
      `the Moon ${elong}° from the Sun is off its spot beside the astronaut`);
    assert.ok(sunUp > 13.9 && sunUp < 32.3, `the Sun is ${sunUp.toFixed(1)}° up with the Moon ${elong}° from it`);
    const face = V(-Math.sin(.38), 0, Math.cos(.38)).applyAxisAngle(V(1, 0, 0), -15 * D); // eva.js, on the deck pitched 15° nose-down
    const sun = V(sunV.dot(f.R), sunV.dot(up), sunV.dot(back));
    assert.ok(sun.angleTo(face) < 68.5 * D, `the Sun lights the astronaut's face from ${(sun.angleTo(face) / D).toFixed(0)}° off`);
  }
});

test('the Moon arrow turns the map so the Moon shows beside the Earth, on wide and narrow screens', async () => {
  const THREE = await import('three'), D = Math.PI / 180;
  const run = new Function('THREE', 'moon', 'DEG', 'camera', 'mode', 'controls',
    html.match(/function lookToward\(x, y, z\) \{[\s\S]*?\n\}/)[0] + '\nlookToward(moon.x, moon.y, moon.z);');
  for (const aspect of [2.03, 0.46]) for (const dist of [1.5, 3.1, 25]) for (let k = 0; k < 5; k++) {
    const camera = new THREE.PerspectiveCamera(50, aspect, 0.005, 60), controls = {update: () => { camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); }};
    const u = new THREE.Vector3(Math.cos(k * 1.3), 0.4 * Math.sin(k * 2.1), Math.sin(k * 1.3)).normalize(), moon = u.clone().multiplyScalar(60);
    camera.position.set(0, 0.3, 1).setLength(dist);
    run(THREE, moon, D, camera, 'map', controls);
    const p = moon.clone().project(camera), ahead = moon.clone().applyMatrix4(camera.matrixWorldInverse).z < 0;
    const off = moon.clone().sub(camera.position).angleTo(camera.position.clone().negate()), limb = Math.asin(1 / camera.position.length());
    assert.ok(ahead && Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9, `aspect ${aspect}: the Moon is off screen at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`);
    assert.ok(off > limb + 2 * D, `aspect ${aspect}: the Moon is ${(off / D).toFixed(1)}° from the middle, behind the Earth's limb at ${(limb / D).toFixed(1)}°`);
  }
});
