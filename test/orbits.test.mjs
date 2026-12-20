// The geostationary game only works if the belt links up at its jump reach, so check in the current data that most
// of it is one group, jump by jump, and that every destination in that group has enough starting points. Also check
// the shape of a jump: it spans the gap exactly and leaves and lands above both decks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as SAT from 'satellite.js';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const {ORBITS, ARC, ease} = new Function(html.match(/const CAT_KEYS[\s\S]*?\n\};/)[0] + html.match(/const ARC = .+;$/m)[0] + html.match(/const ease = .+;$/m)[0] + 'return {ORBITS, ARC, ease};')();
const rows = fs.readFileSync(new URL('../data/objects.csv', import.meta.url), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
const when = new Date(rows.map(f => f[3]).sort()[rows.length >> 1].slice(0, 19) + 'Z'); // median epoch of the data

test('the geostationary belt links up at its reach, with enough starts for every destination', () => {
  const geo = ORBITS.geo, belt = rows.map(f => ({n: +f[4], e: +f[5], f})).filter(geo.dest).map(({f}) => {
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
  for (const end of big) {
    const starts = big.filter(s => km(s, end) > geo.from[0] && km(s, end) < geo.from[1]).length;
    assert.ok(starts >= 10, `${end.name}: only ${starts} starting points link up with it`);
  }
});

test('a jump spans the gap exactly, eases out of one deck and into the next, and arcs above both', () => {
  for (const D of [2e3, 1.4e5, 8e5, 4e6]) { // metres
    let last = -1;
    for (let i = 0; i <= 1000; i++) { const x = ease(i / 1000, D); assert.ok(x >= last, `D=${D}: goes back at k=${i / 1000}`); last = x; }
    assert.equal(ease(0, D), 0); assert.ok(Math.abs(ease(1, D) - D) < 1e-6 * D);
    assert.ok(ease(0.02, D) < 2 && D - ease(0.97, D) < 2, `D=${D}: the ends go by too fast`);
  }
  // Leaving at slope ARC above the line to the next satellite, which is b above the horizontal: the angle above the
  // deck, here and (mirrored) on landing, for any b.
  for (let b = -89; b <= 89; b++) {
    const r = b * Math.PI / 180, k = ARC(Math.sin(r)), up = Math.atan2(Math.sin(r) + k, Math.cos(r)), down = Math.atan2(k - Math.sin(r), Math.cos(r));
    assert.ok(Math.min(up, down) > 26 * Math.PI / 180, `a jump ${b}° above the horizontal leaves or lands at a shallow angle`);
  }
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
