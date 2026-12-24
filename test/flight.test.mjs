// Flies hops between real satellites with the game's own physics (flight.js) and checks them against independent facts:
// SGP4, conservation of energy, and arriving where and how it should, on autopilot and by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as SAT from 'satellite.js';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const {simulateHop, hopCost, HOP_TIME, Body, LEAD, RAIL, CRAFT, GATE} = new Function(read('flight.js') + '\nreturn {simulateHop, hopCost, HOP_TIME, Body, LEAD, RAIL, CRAFT, GATE};')();
const TANK = +read('index.html').match(/const TANK = (\d+)/)[1];
const rows = read('data/objects.csv').trim().split('\n').slice(1).map(l => l.split(','));
const when = new Date(rows.map(f => f[3]).sort()[rows.length >> 1].slice(0, 19) + 'Z');
const scene = o => [o.x, o.z, -o.y], sub = (a, b) => a.map((x, i) => x - b[i]), len = a => Math.hypot(...a), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), unit = a => a.map(x => x / len(a));
const turn = ([x, y, z, w], v) => { const c = [y * v[2] - z * v[1], z * v[0] - x * v[2], x * v[1] - y * v[0]].map(k => 2 * k); return [v[0] + w * c[0] + y * c[2] - z * c[1], v[1] + w * c[1] + z * c[0] - x * c[2], v[2] + w * c[2] + x * c[1] - y * c[0]]; };
const sats = rows.map(f => ({name: f[1], cat: f[2], n: +f[4], e: +f[5], rec: SAT.json2satrec({NORAD_CAT_ID: f[0], OBJECT_NAME: f[1], EPOCH: f[3], MEAN_MOTION: f[4], ECCENTRICITY: f[5], INCLINATION: f[6], RA_OF_ASC_NODE: f[7], ARG_OF_PERICENTER: f[8], MEAN_ANOMALY: f[9], BSTAR: f[10], MEAN_MOTION_DOT: f[11], MEAN_MOTION_DDOT: f[12]})}))
  .flatMap(s => { const o = SAT.propagate(s.rec, when); return o && o.position ? [{...s, p: scene(o.position), v: scene(o.velocity)}] : []; });
const upright = p => { const u = unit(p), t = Math.acos(u[1]), s = Math.sin(t); return [u[2] / s * Math.sin(t / 2), 0, -u[0] / s * Math.sin(t / 2), Math.cos(t / 2)]; };
let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

function hops(count, starts, reach) {
  const out = [];
  while (out.length < count) {
    const a = starts[Math.floor(rnd() * starts.length)], near = sats.filter(b => b !== a && b.cat !== 'stations' && Math.abs(b.p[0] - a.p[0]) < reach && len(sub(b.p, a.p)) < reach);
    if (!near.length) continue;
    const b = near[Math.floor(rnd() * near.length)], cost = hopCost(...sub(b.p, a.p), ...sub(b.v, a.v));
    if (cost <= TANK) { const S = simulateHop(a, b, upright(a.p), TANK); assert.ok(S, `${a.name} to ${b.name}: no way there above the atmosphere`); S.body.to(99); out.push({a, b, cost, S}); }
  }
  return out;
}
const low = hops(12, sats.filter(s => s.n > 11.25 && s.cat !== 'junk'), 800), geo = hops(6, sats.filter(s => Math.abs(s.n - 1.0027) < .01 && s.e < .02), 4000);

test('every crossing ends by the rail, closing slowly, and on autopilot you stand upright on the deck, for about the fuel it was priced at', () => {
  for (const {a, b, cost, S} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`;
    const off = Math.acos(Math.min(1, dot(turn(S.body.q.at(-1), [0, 1, 0]), unit(S.body.at.b.p))));
    const gap = len(S.b.at(-1)), wait = S.over - S.wall.at(-1); assert.ok(S.landed && Math.abs(gap - GATE) < 4 && len(S.slip) < 5.5, `${name}: left ${gap.toFixed(1)} m off at ${len(S.slip).toFixed(1)} m/s`);
    assert.ok(off < .25 && wait < 9 && S.body.at.speed < .8 && S.body.at.gas < 12, `${name}: ${off.toFixed(2)} rad, ${wait.toFixed(1)} s, caught at ${S.body.at.speed.toFixed(2)} m/s, ${S.body.at.gas.toFixed(1)} m/s of gas`);
    assert.ok(S.low > 6371 + 90, `${name}: dips to ${(S.low - 6371).toFixed(0)} km`);
    if (S.T === HOP_TIME) assert.ok(Math.abs(S.dv.at(-1) - cost) < .12 * cost + .1, `${name}: priced ${cost.toFixed(2)}, took ${S.dv.at(-1).toFixed(2)} km/s`);
    assert.ok(S.peak < 11 * 9.81 && S.wall.at(-1) < 9.01, `${name}: ${(S.peak / 9.81).toFixed(1)} g, shown in ${S.wall.at(-1).toFixed(1)} s`);
    assert.ok(len(S.a[0]) < 1.5, 'it does not start on the deck');
  }
  assert.ok(hopCost(4000, 0, 0, .35, 0, 0) <= TANK, 'a tank does not cover the geostationary belt');
});

test('a satellite far beyond the usual reach is flown to in a longer crossing, on one tank', () => {
  const belt = sats.filter(s => Math.abs(s.n - 1.0027) < .01 && s.e < .02), a = belt[0], b = belt.find(s => Math.abs(len(sub(s.p, a.p)) - 13000) < 1500);
  const S = simulateHop(a, b, upright(a.p), TANK);
  assert.ok(S && S.landed && S.T > HOP_TIME && S.dv.at(-1) < TANK && S.wall.at(-1) < 9.01, S && `${S.T} s, ${S.dv.at(-1).toFixed(1)} km/s`);
});

test('the target falls as SGP4 says it does, and its energy changes by no more than your exhaust gives it', () => {
  const miss = low.map(({b, S}) => len(sub(S.end.b.p, scene(SAT.propagate(b.rec, new Date(+when + 1000 * S.t.at(-1))).position)))).sort((x, y) => x - y);
  assert.ok(miss[miss.length >> 1] < .1, `typically ${miss[miss.length >> 1].toFixed(3)} km off after ten minutes`);
  const energy = ({p, v}) => { const r = len(p); return dot(v, v) / 2 - 398600.4418 / r * (1 - 1.08263e-3 * (6378.137 / r) ** 2 * (1.5 * (p[1] / r) ** 2 - .5)); };
  for (const {b, S} of low) assert.ok(Math.abs(energy(S.end.b) - energy(b)) < 1e-7 + len(b.v) * S.blown[1] / 1000, `${b.name}: energy drifts by ${energy(S.end.b) / energy(b) - 1}`);
});

// The moment of the trip the body is at, sample k: S's step under way.
const steps = S => { let i = 0; return S.body.q.map((q, k) => { while (i < S.n - 2 && S.wall[i + 1] < k / S.body.rate - LEAD) i++; return i + 1; }); };

test('swinging a limb turns the trunk the other way, and no limb motion changes the angular momentum', () => {
  const zero = [0, 0, 0], none = Array(12).fill(0), rest = [-.5, .2, -.4, -.2, .1, .2], b = new Body([0, 0, 0, 1]), kick = [...rest, ...rest]; kick[3] = kick[9] = -1.6; // both thighs forward
  for (let i = 0; i < 60; i++) b.step(1 / 120, zero, zero, kick, none);
  const pitch = 2 * Math.atan2(b.q[0], b.q[3]); assert.ok(pitch > .1, `legs swung forward (up in front) pitch the trunk ${pitch.toFixed(2)} rad`);
  const c = new Body([0, 0, 0, 1]); c.L = [20, 35, -15]; c.settle(); const before = [...c.v].slice(0, 3);
  for (let i = 0; i < 240; i++) c.step(1 / 120, zero, zero, i < 90 ? [-1, .2, -1.8, -1.7, .1, 2, -1, 1.2, -1.8, -1.7, .1, 2] : [-.5, 1.4, -.3, -.2, .4, .3, -.5, 1.4, -.3, -.2, .4, .3], none);
  const now = turn(c.q, c.spin()); assert.ok(len(sub(now, [20, 35, -15])) < 1e-9, `angular momentum went to ${now}`); assert.ok(len(sub([...c.v].slice(0, 3), before)) > .05);
  const spin = pose => { const d = new Body([0, 0, 0, 1], [...pose, ...pose]); d.L = [40, 0, 0]; d.settle(); return d.v[0]; };
  assert.ok(spin([-.9, .2, -1.8, -1.7, .1, 2]) > 1.25 * spin([-2.6, .2, -.1, 0, .1, .1]), 'tucked up does not somersault faster than stretched out');
});

test('you leave as fast as your legs push you, and the satellite goes the other way', () => {
  for (const {a, b, S} of low) {
    const name = `${a.name} to ${b.name}`, B = S.body;
    assert.ok(S.leave > 1 && S.leave < 2.2, `${name}: leaves at ${S.leave.toFixed(2)} m/s`);
    const knees = B.j.slice(0, B.left).map(j => j[5]); assert.ok(Math.max(...knees) > 1.2, `${name}: does not crouch`);
    const h = S.t[1], g = 398600.4418 / dot(a.p, a.p), mine = sub(sub(S.p[1], S.p[0]).map(x => x / h), a.v), rise = sub(mine, unit(a.p).map(x => -x * g * h / 2)); // your own speed, the fall in that step aside, km/s
    const share = 1000 * len(rise) / S.leave; assert.ok(share > .72 && share < .85, `${name}: you take ${share.toFixed(2)} of the speed, ${CRAFT / (CRAFT + 215)} by their masses`);
    const turned = Math.max(...B.tilt.slice(0, B.left + 200).map(q => 2 * Math.acos(Math.min(1, Math.abs(q[3]))))); assert.ok(turned > .01 && turned < .6, `${name}: it turns ${turned.toFixed(2)} rad`);
  }
});

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Where your soles or hands are, sample k, from the middle of the deck.
const tips = (B, k, what) => { const c = new Body(B.q[k], B.j[k]); return c[what].map(t => sub(turn(B.q[k], sub(t.r, c.c)), B.r[k].map(x => -x))); };

test('the autopilot drifts in, both hands catch the rail, and you stand up in the middle of the deck', () => {
  for (const {a, b, S} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`, B = S.body, up = unit(B.at.b.p), first = Math.round((B.at.caught + LEAD) * B.rate) + 1;
    const miss = tips(B, first + 12, 'hands').map(p => { const h = dot(p, up); return Math.hypot(h - RAIL[1], Math.sqrt(dot(p, p) - h * h) - RAIL[0]); });
    assert.ok(Math.max(...miss) < .25, `${name}: hands ${miss.map(x => x.toFixed(2))} m from the rail`);
    for (const p of tips(B, B.n - 1, 'feet')) assert.ok(len(p) < .6 && Math.abs(dot(p, up)) < .2, `${name}: a sole ends ${len(p).toFixed(2)} m from the middle, ${dot(p, up).toFixed(2)} m up`);
    const moved = len(sub(B.r.at(-1), B.r.at(-6))) * B.rate / 5; assert.ok(moved < .35, `${name}: still moving at ${moved.toFixed(2)} m/s`);
    const rocked = Math.max(...B.tilt.slice(first).map(q => 2 * Math.acos(Math.min(1, Math.abs(q[3]))))); assert.ok(rocked > .005 && rocked < .4, `${name}: rocks it ${rocked.toFixed(2)} rad`);
  }
});

// The last metres with somebody at the controls, who looks ten times a second: pilot(state) says what to hold.
function fly({S}, pilot, limit = 60) {
  const end = S.wall.at(-1), P = S.body.pilot; S.body.to(end + .02);
  for (let k = 0, t = end; t < end + limit && !S.over; k++, t += .1) {
    const A = S.body.at, to = sub(A.goal, A.r), side = unit(cross(A.ahead, unit(A.b.p)));
    Object.assign(P, {x: 0, y: 0, go: false, brake: false}, pilot({t: t - end, A, gap: len(to), closing: dot(A.u, A.ahead), to: [dot(to, side), dot(to, cross(side, A.ahead))], u: [dot(A.u, side), dot(A.u, cross(side, A.ahead))]}, P)); S.body.to(t);
  }
  return S.body.at;
}
const byHand = top => (s, P) => { // steers the drift onto the rail, and brakes in time to arrive at `top` m/s
  P.hand = true; const T = Math.max(1.2, s.gap / Math.max(.5, s.closing)), [x, y] = s.to.map((d, i) => { const e = d / T - s.u[i]; return Math.abs(e) > .12 ? Math.sign(e) : 0; }), v = top + Math.sqrt(1.4 * Math.max(0, s.gap - 1));
  return {x, y, brake: s.closing > v + .2, go: s.closing < v - .3};
};
const redo = ({a, b}) => ({a, b, S: simulateHop(a, b, upright(a.p), TANK)});

test('by hand: steer and brake and you catch it; let it drift and nothing stops you; come in too fast and you are thrown off', () => {
  for (const hop of [low[0], low[3], geo[0]]) {
    const name = `${hop.a.name} to ${hop.b.name}`, good = redo(hop), A = fly(good, byHand(.5));
    assert.ok(good.S.over && good.S.body.pilot.hand && A.speed < 1.2 && A.gas < 10, `${name}: ${good.S.over ? 'caught' : 'missed'} at ${A.speed?.toFixed(2)} m/s, ${A.gas.toFixed(1)} m/s of gas`);
    const loose = redo(hop); let speed = []; fly(loose, ({t, A}, P) => { P.hand = true; speed.push(len(A.u)); return {go: t < .05}; }, 2); // one tap, then hands off
    assert.ok(Math.abs(speed.at(-1) - speed[2]) < .01, `${name}: slows from ${speed[2]} to ${speed.at(-1)} m/s by itself`);
    const ram = redo(hop); let near = 99; fly(ram, ({t, gap, A}, P) => { P.hand = t < 6; near = Math.min(near, gap); const up = unit(A.b.p), h = dot(A.r, up), x = Math.abs(dot(A.r, A.sat.boom)), z = Math.abs(dot(A.r, cross(A.sat.boom, up)));
      if (2 * Math.acos(Math.min(1, Math.abs(A.sat.q[3]))) < .1) assert.ok(!(x < 1 && z < .75 && h < -.1 && h > -.85), `${name}: inside the satellite`); return {go: t < 4}; }, 60);
    assert.ok(near < 4 && ram.S.over && ram.S.over - ram.S.wall.at(-1) > 9, `${name}: rammed at full push, ${ram.S.over ? `aboard after ${(ram.S.over - ram.S.wall.at(-1)).toFixed(1)} s` : 'never aboard'}`); // and the autopilot brings you back
  }
});

test('the autopilot brings you in from under the satellite, from being stuck against it, from adrift, and when nobody is at the controls', () => {
  const under = redo(low[1]); fly(under, ({t}, P) => { P.hand = t < 5; return {y: t < 5 ? -1 : 0}; }); assert.ok(under.S.over, 'left under the satellite');
  const wedged = redo(low[1]), low2 = byHand(1.5); let why = '', near = false; fly(wedged, (s, P) => { why ||= P.why || ''; near ||= s.gap < 3; if (near && !P.hand) return {}; s.to[1] -= 1.6; return near ? {go: true} : low2(s, P); }); // too low, then holding Closer
  assert.ok(wedged.S.over && why === 'stuck', `left pushing against the satellite: ${why || 'nobody helps'}`);
  const idle = redo(low[2]); fly(idle, ({t}, P) => { if (t < 2) P.hand = true; return {y: t < 2 ? 1 : 0}; }, 70); assert.ok(idle.S.over && idle.S.body.pilot.why === 'idle', 'left adrift');
  const dry = redo(low[1]); dry.S.body.pilot.gas = 1; fly(dry, (s, P) => { P.hand ||= s.t < .15; return {go: P.hand}; }); assert.ok(dry.S.over && dry.S.body.pilot.why === 'dry', 'left out of fuel');
});

test('you turn, leap and fly toward the satellite you chose, wherever it is', () => {
  const sides = new Set();
  for (const {a, b, S} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`, up = unit(a.p), see = sub(b.p, a.p), flat = v => sub(v, up.map(x => x * dot(v, up))), toward = (v, w) => dot(unit(v), unit(w)), B = S.body;
    const ahead = flat([a.v[0], a.v[1], a.v[2]]), k = toward(flat(see), ahead); sides.add(k > .5 ? 'ahead' : k < -.5 ? 'behind' : 'aside');
    if (len(flat(see)) > .5 * len(see)) {
      assert.ok(toward(flat(turn(B.q[B.left], [0, 0, 1])), flat(see)) > .9, `${name}: does not face it`);
      const leap = flat(sub(B.r[B.left], B.r[B.left - 6]).map(x => x * B.rate / 6)); assert.ok(toward(leap, flat(see)) > .85 && len(leap) > .3, `${name}: leaps at ${len(leap).toFixed(2)} m/s, ${toward(leap, flat(see)).toFixed(2)} toward it`);
    }
    const i = S.phase.indexOf(1); for (let n = i; S.wall[n] < S.wall[i] + .35; n++) assert.ok(toward(S.way[n], S.b[n]) > .99, `${name}: the engine starts off ${toward(S.way[n], S.b[n]).toFixed(2)} toward it`); // where it is by then: it moves on while you get clear
  }
  assert.equal(sides.size, 3, 'the sample has no hop to one side');
});

test('off the centre of mass the engine would spin you; the flyer keeps the exhaust behind the way it must push', () => {
  const b = new Body([0, 0, 0, 1]), f = [0, 215 * 30, 0], arm = sub([0, .8, -.27], b.c), t = [arm[1] * f[2] - arm[2] * f[1], arm[2] * f[0] - arm[0] * f[2], arm[0] * f[1] - arm[1] * f[0]]; // 3 g straight up from the nozzles
  for (let i = 0; i < 36; i++) b.step(1 / 120, f, t, [...b.j], Array(12).fill(0));
  assert.ok(len([...b.v].slice(0, 3)) > 3, 'an unsteered engine does not tumble you');
  for (const {a, b, S} of [...low, ...geo]) {
    const at = steps(S), B = S.body; let on = 0, ok = 0;
    B.noz.forEach(([l, r], k) => { const push = l.map((x, n) => x + r[n]); if (len(push) > 1) { on++; if (dot(unit(turn(B.q[k], push)), unit(S.push[at[k]])) > .9) ok++; } });
    assert.ok(ok > .65 * on, `${a.name} to ${b.name}: lined up ${(100 * ok / on).toFixed(0)}% of the burn`);
  }
});

test('you speed up and coast head first and brake feet first, never still, and no two hops alike', () => {
  const paths = [...low, ...geo].map(({a, b, S}) => {
    const name = `${a.name} to ${b.name}`, at = steps(S), B = S.body, lead = B.q.slice(0, Math.floor((S.wall.at(-1) + LEAD) * B.rate)).map((q, k) => dot(turn(q, [0, 1, 0]), S.way[at[k]])), mean = f => { const x = lead.filter((_, k) => f(S.phase[at[k]]) && len(S.push[at[k]]) > 1); return x.reduce((s, v) => s + v, 0) / x.length; };
    assert.deepEqual([...new Set(S.phase)], [0, 1, 2, 3, 4, 5], name);
    for (let i = 1; i < S.n; i++) { const p = S.phase[i], g = len(S.push[i]); if (g > 1) assert.ok(p === 1 || p === 2 ? dot(S.push[i], S.way[i]) > 0 : p === 4, `${name}: the engine runs in phase ${p}`); }
    const settled = lead[at.findLastIndex(i => S.phase[i] === 2)]; // head first again before turning round to brake; after matching a fast crossing there may be no time for that
    assert.ok(mean(p => p === 1) > .7 && (S.swing || settled > .7) && mean(p => p === 4) < -.5, `${name}: head leads by ${mean(p => p === 1).toFixed(2)}, ${settled.toFixed(2)}, ${mean(p => p === 4).toFixed(2)}`);
    let limb = 0; for (let k = 1; k < B.n; k++) limb += B.j[k].reduce((s, x, n) => s + Math.abs(x - B.j[k - 1][n]), 0) / 12;
    assert.ok(limb > 6, `${name}: a joint moves only ${limb.toFixed(1)} rad in all`); assert.ok(B.j.every(j => j.every(x => Math.abs(x) < 3)), `${name}: a joint breaks`);
    return [.2, .3, .4, .5, .6, .7].map(f => B.q[Math.floor(f * B.n)]);
  });
  for (let i = 0; i < paths.length; i++) for (let k = 0; k < i; k++) { const apart = Math.max(...paths[i].map((q, n) => 2 * Math.acos(Math.min(1, Math.abs(q.reduce((s, x, m) => s + x * paths[k][n][m], 0)))))); assert.ok(apart > .3, `hops ${k} and ${i} turn alike`); }
});

test('the exhaust goes past both satellites, not at them', () => {
  // The gas that hits one, worked out here from the engine's push alone: cos^10 of the angle off its axis, thinning with distance squared, on 20 m².
  const hit = (push, to) => { const r = len(to), n = 215 * len(push); return n ? n * Math.min(1, 35 / (r * r)) * Math.max(0, -dot(push, to) / len(push) / r) ** 10 : 0; };
  for (const {a, b, S} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`, kick = [0, 0];
    for (let i = 1; i < S.n; i++) [S.a[i], S.b[i]].forEach((to, k) => { const n = hit(S.push[i], to); assert.ok(n < 200, `${name}: ${n.toFixed(0)} N on the one you ${k ? 'reach' : 'leave'}`); kick[k] += n / CRAFT * (S.t[i] - S.t[i - 1]); });
    assert.ok(kick[0] < .25 && kick[1] < .06, `${name}: the engine blows them off at ${kick.map(x => x.toFixed(2))} m/s`);
    assert.ok(S.blown[0] < .6 && S.blown[1] < .1, `${name}: with the small jets, at ${S.blown.map(x => x.toFixed(2))} m/s`);
    const off = S.push.findLastIndex(p => len(p) > .5); assert.ok(len(S.b[off]) > 35, `${name}: the engine burns until ${len(S.b[off]).toFixed(0)} m from it`);
    const at = steps(S), B = S.body; B.noz.forEach(([l, r], k) => { const to = S.b[at[k]], push = l.map((x, n) => x + r[n]); if (len(push) > 1 && len(to) < 60) assert.ok(dot(unit(turn(B.q[k], push)), unit(to)) > -.7, `${name}: you point the engine at it from ${len(to).toFixed(0)} m`); });
  }
});

test('nobody flies through the body of the satellite they leave or land on', () => {
  for (const {a, b, S} of [...low, ...geo]) for (let i = 0; i < S.n; i++) for (const [rel, u] of [[S.a[i], unit(a.p)], [S.b[i], unit(S.p[i])]]) {
    const up = -dot(rel, u), out = Math.sqrt(Math.max(0, dot(rel, rel) - up * up));
    assert.ok(!(out < 1.1 && up < .5 && up > -1), `${a.name} to ${b.name}, ${S.t[i].toFixed(1)} s: ${up.toFixed(2)} m above the deck, ${out.toFixed(2)} m from its middle`);
  }
});
