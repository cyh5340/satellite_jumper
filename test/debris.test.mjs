// Space junk: the close passes found are the real ones, and a satellite that breaks up does so by the book.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as SAT from 'satellite.js';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const {findPasses, shatter, scatter, CRAFT} = new Function(read('flight.js') + '\nreturn {findPasses, shatter, scatter, CRAFT};')();
const rows = read('data/objects.csv').trim().split('\n').slice(1).map(l => l.split(',')), from = +new Date(rows.map(f => f[3]).sort()[rows.length >> 1].slice(0, 19) + 'Z');
const sats = rows.map(f => ({cat: f[2], n: +f[4], rec: SAT.json2satrec({NORAD_CAT_ID: f[0], OBJECT_NAME: f[1], EPOCH: f[3], MEAN_MOTION: f[4], ECCENTRICITY: f[5], INCLINATION: f[6], RA_OF_ASC_NODE: f[7], ARG_OF_PERICENTER: f[8], MEAN_ANOMALY: f[9], BSTAR: f[10], MEAN_MOTION_DOT: f[11], MEAN_MOTION_DDOT: f[12]})}));
const state = (i, ms) => { const o = SAT.propagate(sats[i].rec, new Date(ms)), f = o => [o.x, o.z, -o.y]; return o?.position && isFinite(o.position.x) ? {p: f(o.position), v: f(o.velocity)} : null; };
const len = a => Math.hypot(...a), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const all = [...sats.keys()], junk = all.filter(i => sats[i].cat === 'junk'), low = all.filter(i => sats[i].cat !== 'junk' && sats[i].n > 11.25);

test('it finds every close pass there is, and the right time and distance', () => {
  const targets = low.filter((_, k) => k % 100 === 0), few = junk.filter((_, k) => k % 6 === 0), minutes = 8, out = [], seen = new Map(); // a sample, so that looking at every half second stays quick
  for (const _ of findPasses(targets, few, state, from, minutes, 150, out, seen));
  const want = new Set(), J = few.map(i => Array.from({length: minutes * 6}, (_, k) => state(i, from + 5000 + k * 1e4))); // every 10 s, straight lines between
  for (const t of targets) for (let k = 0; k < minutes * 6; k++) { const a = state(t, from + 5000 + k * 1e4); if (a) few.forEach((j, n) => { const b = J[n][k]; if (!b) return; const r = sub(b.p, a.p), u = sub(b.v, a.v), s = -dot(r, u) / dot(u, u); if (Math.abs(s) <= 5 && len(u) > .5 && len(r.map((x, i) => x + s * u[i])) < 149) want.add(t + ':' + j); }); }
  const got = new Set(out.filter(o => o.ms < from + minutes * 6e4).map(o => o.target + ':' + o.junk));
  assert.ok(want.size > 5, `only ${want.size} to find`); for (const w of want) assert.ok(got.has(w), `missed ${w}`);
  for (const o of out) for (const dt of [-300, 0, 300]) { const d = len(sub(state(o.junk, o.ms + dt).p, state(o.target, o.ms + dt).p)); assert.ok(dt ? d > o.km : Math.abs(d - o.km) < 1e-3, `${d} km ${dt} ms off the closest, ${o.km} km`); }
  assert.equal(new Set(out.map(o => o.target + ':' + o.junk + ':' + Math.round(o.ms / 1e5))).size, out.length, 'one pass is listed twice');
});

test('a hit makes as many pieces as the breakup model says, thrown off every way, each then on an orbit of its own', () => {
  const at = state(low[0], from), v = len(at.v), cloud = shatter(at, [8, 0, 9], 7), bits = cloud.pieces.slice(1), dv = bits.map(b => 1000 * len(sub(b.v, at.v))).sort((a, b) => a - b);
  assert.ok(Math.abs(bits.length - .1 * CRAFT ** .75 * .1 ** -1.71) < 1 && cloud.many > 40 * bits.length, `${bits.length} pieces, ${cloud.many} over 1 cm`);
  assert.ok(dv[dv.length >> 1] > 50 && dv[dv.length >> 1] < 250, `typically ${dv[dv.length >> 1].toFixed(0)} m/s`); // tens to hundreds of m/s
  const mean = bits.reduce((s, b) => s.map((x, i) => x + (b.v[i] - at.v[i]) / bits.length), [0, 0, 0]); assert.ok(1000 * len(mean) < 60, 'they fly off to one side');
  const one = scatter(cloud, 1); assert.ok(one.every((b, i) => Math.abs(1000 * len(sub(b.p, one[0].p)) - 1000 * len(sub(cloud.pieces[i].v, at.v))) < 1), 'after a second each is as far as it is fast');
  const T = 2 * Math.PI * Math.sqrt(len(at.p) ** 3 / 398600.4418), energy = b => dot(b.v, b.v) / 2 - 398600.4418 / len(b.p), was = bits.map(energy), later = scatter(cloud, T), p = later[0].p, spread = later.filter(b => !b.burnt).map(b => len(sub(b.p, p))).sort((a, b) => a - b);
  assert.ok(spread[spread.length >> 1] > 200 && spread.at(-1) > 2000, `after one orbit typically ${spread[spread.length >> 1].toFixed(0)} km apart`); // they string out along the orbit
  later.slice(1).forEach((b, i) => { if (!b.burnt) assert.ok(Math.abs(energy(b) / was[i] - 1) < .003, 'energy drifts'); });
  assert.ok(later.some(b => b.burnt) === later.some(b => len(b.p) < 6471)); assert.ok(v > 7);
});
test('the piece that hits is slowed down enough to see it come, also when the picture stutters', () => {
  const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const clock = new Function(`let now = 0, skew = 0, skipTo = 0, flight = null, plat = 0; const hit = {ms: 3000}, simNow = () => now + skew, nextPass = () => null;
    ${page.match(/function runClock[\s\S]*?\n\}/)[0]} return real => { now += real * 1000; runClock(Math.min(real, .25), real); return (hit.ms - simNow()) / 1000 * 14500; };`)();
  let gap = 43500, seen = {}, t = 0; const at = [10000, 300, 50, 10];
  for (let n = 0; gap > 0 && t < 30; n++) { const real = n % 40 ? 1 / 60 : .3, was = gap; gap = clock(real); t += real; for (const m of at) if (gap < m) seen[m] ??= t; assert.ok(gap > 0 || was < 10, `it jumps the last ${was.toFixed(0)} m`); }
  const [far, near, close, last] = at.map(m => t - seen[m]); assert.ok(t < 12 && far > 4 && near > 2 && close > 1 && last > .4, `the last 10 km, 300, 50 and 10 m take ${[far, near, close, last].map(x => x.toFixed(1))} s`);
});
