import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';

// The air column toward the Sun (Chapman function) that colours and eclipses sunlight in earth.js,
// against direct numerical integration. The shader uses the same formulas.
const src = readFileSync(new URL('../earth.js', import.meta.url), 'utf8');
test('lava plumes grow slowly, track Earth rotation, reuse volumes and clear on exit', () => {
  const make = new Function('THREE', src.match(/function createVolcanism\([\s\S]*?\n\}/)[0] + '\nreturn createVolcanism;')(T);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(50, 16/9, .0004, 60);
  camera.position.set(0, 1.09, 0);
  const vents = Array.from({length: 5}, () => new T.Vector4());
  const world = make(scene, {domElement: {height: 720}}, vents, 1);
  world.update(camera, 0, 0, true);
  assert.equal(world.events.length, 0);
  world.update(camera, 0, .01, true);
  const start = world.events[0].normal.clone();
  world.update(camera, 0, .44, true);
  const first = world.events[0].box;
  assert.ok(vents[0].w > 0 && first.visible);
  assert.equal(first.material.uniforms.age.value, .43);
  camera.rotateY(1);
  world.update(camera, .1, 1.1, true);
  assert.ok(world.events[0].normal.distanceTo(start.applyAxisAngle(new T.Vector3(0,1,0), .1)) < 1e-8);
  world.update(camera, .1, 6, true);
  assert.equal(world.events.length, 1);
  assert.ok(first.visible && first.material.uniforms.age.value > 5);
  for (let t = 7; t < 50; t += .25) {
    world.update(camera, .1, t, true);
    assert.ok(world.events.length > 0 && world.events.length <= vents.length);
    assert.equal(scene.children.filter(c => c.visible).length, world.events.length);
  }
  world.reset();
  assert.equal(world.events.length, 0);
  assert.ok(vents.every(v => v.w === 0));
  assert.ok(scene.children.every(c => !c.visible));
});
const chUp = src.match(/const chUp = \(x, mu\) => \{.*?\};/)[0];
const fn = src.match(/function column\(r, mu, H\) \{[\s\S]*?\n {2}\}/)[0];
const column = new Function('PI', `${chUp}\n${fn}\nreturn column;`)(Math.PI);

function integrate(r, mu, H) {
  let sum = 0;
  const dt = H / 50;
  for (let t = dt / 2; t < 0.5; t += dt) {
    const h = Math.sqrt(r * r + t * t + 2 * r * t * mu) - 1;
    if (h < 0) return Infinity; // ray hits the ground
    sum += Math.exp(-h / H) * dt;
  }
  return sum;
}

test('sunlight air column matches numerical integration', () => {
  for (const H of [8 / 6371, 1.2 / 6371]) {
    for (const km of [0, 6, 30, 100]) {
      for (const mu of [1, 0.5, 0.1, 0, -0.03, -0.1]) {
        const r = 1 + km / 6371, want = integrate(r, mu, H);
        if (!isFinite(want)) continue;
        const got = column(r, mu, H);
        assert.ok(Math.abs(got / want - 1) < 0.02, `H ${H * 6371} km, ${km} km, mu ${mu}: ${got} vs ${want}`);
      }
    }
  }
});

// The Moon and planets in earth.js against JPL Horizons (geocentric astrometric RA and Dec, visual magnitude and the
// Moon's distance), at two dates inside the elements' 1800-2050 span.
test('the Moon and planets are where JPL Horizons puts them', () => {
  const block = src.match(/ {2}const EMB = [\s\S]*?\n {2}function ephemeris\(jd\) \{[\s\S]*?\n {2}\}/)[0];
  const ephemeris = new Function('PI', `${block}\nreturn ephemeris;`)(Math.PI);
  const AU = 149597870.7 / 6371, D = Math.PI / 180;
  const REF = { // Moon: RA, Dec (°), distance (AU); then Mercury to Neptune: RA, Dec, magnitude
    2461393.5: [[14.885293, 10.956943, 0.00253556945], [258.041573, -23.549445, -0.799], [219.413156, -12.188739, -4.708], [159.928248, 11.526019, 0.169],
      [149.118265, 13.476924, -2.320], [7.979342, 0.711256, 0.686], [60.313646, 20.488971, 5.609], [1.692546, -0.777675, 7.746]],
    2466580.0: [[328.343067, -18.129621, 0.00239372522], [316.205102, -16.940679, 0.155], [1.857967, 8.896905, -4.685], [325.284283, -15.035866, 1.237],
      [209.237793, -10.401280, -2.287], [202.476603, -6.519454, 0.491], [126.545342, 19.857534, 5.436], [31.505142, 10.935000, 7.786]],
  };
  const off = (u, ra, de) => Math.acos(Math.min(1, (u[0] * Math.cos(ra * D) * Math.cos(de * D) + u[1] * Math.sin(ra * D) * Math.cos(de * D) + u[2] * Math.sin(de * D)) / Math.hypot(u[0], u[1], u[2]))) / D;
  for (const [jd, [[ra, de, au], ...ref]] of Object.entries(REF)) {
    const {moon, planets} = ephemeris(+jd);
    assert.ok(off(moon, ra, de) < 0.5, `Moon ${jd}: ${off(moon, ra, de)}°`);
    assert.ok(Math.abs(Math.hypot(...moon) / (au * AU) - 1) < 0.01, `Moon distance ${jd}`);
    ref.forEach(([ra, de, mag], k) => {
      assert.ok(off(planets[k], ra, de) < 0.25, `planet ${k} ${jd}: ${off(planets[k], ra, de)}°`);
      assert.ok(Math.abs(planets[k][3] - mag) < 0.3, `planet ${k} ${jd}: magnitude ${planets[k][3]} vs ${mag}`);
    });
  }
});
