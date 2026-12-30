// Flies hops between real satellites with the game's own physics (flight.js) and checks them against independent facts:
// SGP4, conservation of energy, and arriving where and how it should, on autopilot and by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as SAT from 'satellite.js';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const {simulateHop, aboard, HOVER, hopCost, Body, LEAD, RAIL, CRAFT, GATE, tripCost, GAS} = new Function(read('flight.js') + '\nreturn {simulateHop, aboard, HOVER, hopCost, Body, LEAD, RAIL, CRAFT, GATE, tripCost, GAS};')();
const TANK = +read('index.html').match(/const TANK = (\d+)/)[1];
const rows = read('data/objects.csv').trim().split('\n').slice(1).map(l => l.split(','));
const when = new Date(rows.map(f => f[3]).sort()[rows.length >> 1].slice(0, 19) + 'Z');
const scene = o => [o.x, o.z, -o.y], sub = (a, b) => a.map((x, i) => x - b[i]), len = a => Math.hypot(...a), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), unit = a => a.map(x => x / len(a));
const turn = ([x, y, z, w], v) => { const c = [y * v[2] - z * v[1], z * v[0] - x * v[2], x * v[1] - y * v[0]].map(k => 2 * k); return [v[0] + w * c[0] + y * c[2] - z * c[1], v[1] + w * c[1] + z * c[0] - x * c[2], v[2] + w * c[2] + x * c[1] - y * c[0]]; };
const sats = rows.map(f => ({name: f[1], cat: f[2], n: +f[4], e: +f[5], rec: SAT.json2satrec({NORAD_CAT_ID: f[0], OBJECT_NAME: f[1], EPOCH: f[3], MEAN_MOTION: f[4], ECCENTRICITY: f[5], INCLINATION: f[6], RA_OF_ASC_NODE: f[7], ARG_OF_PERICENTER: f[8], MEAN_ANOMALY: f[9], BSTAR: f[10], MEAN_MOTION_DOT: f[11], MEAN_MOTION_DDOT: f[12]})}))
  .flatMap(s => { const o = SAT.propagate(s.rec, when); return o && o.position ? [{...s, p: scene(o.position), v: scene(o.velocity)}] : []; });
const upright = p => { const u = unit(p), t = Math.acos(u[1]), s = Math.sin(t); return [u[2] / s * Math.sin(t / 2), 0, -u[0] / s * Math.sin(t / 2), Math.cos(t / 2)]; };
let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

let tight = 0; // within a tank by its price, but not when flown: the game warns you
function hops(count, starts, reach) {
  const out = [];
  while (out.length < count) {
    const a = starts[Math.floor(rnd() * starts.length)], near = sats.filter(b => b !== a && b.cat !== 'stations' && Math.abs(b.p[0] - a.p[0]) < reach && len(sub(b.p, a.p)) < reach);
    if (!near.length) continue;
    const b = near[Math.floor(rnd() * near.length)], cost = hopCost(...sub(b.p, a.p), ...sub(b.v, a.v));
    if (tripCost(...sub(b.p, a.p), ...sub(b.v, a.v)) <= TANK) { const S = simulateHop(a, b, upright(a.p), TANK); assert.ok(S, `${a.name} to ${b.name}: no way there above the atmosphere`); if (S.short) { tight++; continue; } S.body.to(99); out.push({a, b, cost, S}); }
  }
  return out;
}
const low = hops(12, sats.filter(s => s.n > 11.25 && s.cat !== 'junk'), 800), geo = hops(6, sats.filter(s => Math.abs(s.n - 1.0027) < .01 && s.e < .02), 4000);

test('matching velocity spends gas, holds off the rail, then allows capture', () => {
  const {a,b}=geo[0], S=simulateHop(a,b,upright(a.p),TANK);
  let t=0;
  while(!S.body.at && t<32) S.body.to(t+=.02);
  const at=S.body.at;
  assert.ok(at && !at.held);
  const gas=at.gas;
  S.match=true;
  S.body.to(t+=4);
  assert.ok(at.gas>gas && len(at.u)<.1 && !at.held);
  S.match=false;
  S.body.to(t+20);
  assert.ok(S.over && at.held);
});

test('the main engine waits until you hold, and cuts off when you let go', () => {
  const {a,b,S:plan}=geo[0], S=simulateHop(a,b,upright(a.p),TANK,unit(plan.b[0]));
  S.body.to(5);
  assert.equal(S.phase.at(-1),1);
  assert.ok(S.push.every(p=>!len(p)));
  S.burn=true;
  S.body.to(5.4);
  assert.ok(S.push.some(p=>len(p)>1));
  S.burn=false;
  S.body.to(6);
  assert.equal(len(S.push.at(-1)),0);
});

test('relative speed separates lateral drift from signed closure in simulation seconds', () => {
  const motion=new Function(read('index.html').match(/function relativeMotion[\s\S]*?\n\}/)[0]+';return relativeMotion')();
  const f={i:0,sim:{b:[[10,0,0],[16,8,0]],t:[1,3]}};
  assert.deepEqual(motion(f,[10,0,0]),{v:[-3,-4,0],closing:-3,lateral:4});
  f.near={u:[.5,0,0]};
  assert.equal(motion(f,[3,0,0]).closing,.5);
});

test('every crossing ends by the rail, closing slowly, and on autopilot you end upright on the hook, for about the fuel it was priced at', () => {
  for (const {a, b, cost, S} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`;
    const off = Math.acos(Math.min(1, dot(turn(S.body.q.at(-1), [0, 1, 0]), unit(S.body.at.b.p))));
    const gap = len(S.b.at(-1)), wait = S.over - S.wall.at(-1); assert.ok(S.landed && Math.abs(gap - GATE) < 4 && len(S.slip) < 5.5, `${name}: left ${gap.toFixed(1)} m off at ${len(S.slip).toFixed(1)} m/s`);
    assert.ok(off < .45 && wait < 9.5 && S.body.at.speed < .8 && S.body.at.gas < 12, `${name}: ${off.toFixed(2)} rad, ${wait.toFixed(1)} s, caught at ${S.body.at.speed.toFixed(2)} m/s, ${S.body.at.gas.toFixed(1)} m/s of gas`);
    assert.ok(S.low > 6371 + 90, `${name}: dips to ${(S.low - 6371).toFixed(0)} km`);
    assert.ok(Math.abs(S.dv.at(-1) - cost) < .15 * cost + .4, `${name}: priced ${cost.toFixed(2)}, took ${S.dv.at(-1).toFixed(2)} km/s`);
    assert.ok(S.peak < 11 * 9.81 && S.plan.wall.at(-1) < 15.01 && S.wall.at(-1) < 26, `${name}: ${(S.peak / 9.81).toFixed(1)} g, planned to show in ${S.plan.wall.at(-1).toFixed(1)} s, took ${S.wall.at(-1).toFixed(1)}`);
    for (const f of ['server.mjs', 'worker.js']) assert.ok(1000 * (LEAD + S.plan.wall.at(-1)) < +read(f).match(/end - start <= (\d+)/)[1], `${name}: ${f} would throw you out of the room`);
    assert.ok(len(S.a[0]) < 1.5, 'it does not start on the deck');
  }
  assert.ok(tripCost(4000, 0, 0, .35, 0, 0) <= TANK, 'a tank does not cover the geostationary belt');
});

test('a satellite far beyond the usual reach is flown to in a longer crossing, on one tank', () => {
  const belt = sats.filter(s => Math.abs(s.n - 1.0027) < .01 && s.e < .02), a = belt[0], b = belt.find(s => Math.abs(len(sub(s.p, a.p)) - 13000) < 1500);
  const S = simulateHop(a, b, upright(a.p), TANK); S?.body.to(99);
  assert.ok(S && S.landed && S.T > 1200 && S.dv.at(-1) < TANK && S.plan.wall.at(-1) < 15.01, S && `${S.T} s, ${S.dv.at(-1).toFixed(1)} km/s`);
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

test('a lead grip takes the load before the second hand, latch and release', () => {
  const {a,b}=geo[0], S=simulateHop(a,b,upright(a.p),TANK);
  let first, second, latched, released;
  for(let frame=0;frame<60*45 && !S.over;frame++){
    S.body.to(frame/60);
    const at=S.body.at;
    if(!at?.held) continue;
    if(at.grab.filter(Boolean).length===1) first ??= frame;
    if(at.grab.filter(Boolean).length===2) second ??= frame;
    if(at.arm) latched ??= frame;
    if(!at.reach) released ??= frame;
  }
  assert.ok(second-first>=7 && second<latched && latched<released);
  assert.ok(S.over && S.body.at.recovery>.99);
});

test('the autopilot drifts in, both hands catch the rail, the hook goes on, and you float over the deck', () => {
  for (const {a, b, S} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`, B = S.body, up = unit(B.at.b.p), first = Math.round((B.at.caught + LEAD) * B.rate) + 1;
    const miss = tips(B, first + 12, 'hands').map(p => { const h = dot(p, up); return Math.hypot(h - RAIL[1], Math.sqrt(dot(p, p) - h * h) - RAIL[0]); });
    assert.ok(Math.max(...miss) < .25, `${name}: hands ${miss.map(x => x.toFixed(2))} m from the rail`);
    for (const p of tips(B, B.n - 1, 'feet')) assert.ok(len(p) < 1 && dot(p, up) > .05 && dot(p, up) < .8, `${name}: a sole ends ${len(p).toFixed(2)} m from the middle, ${dot(p, up).toFixed(2)} m up`);
    assert.ok(B.hook[first] === null && len(sub(B.hook.at(-1) || [9, 9, 9], up.map(x => x * RAIL[1]))) < RAIL[0] + .25, `${name}: hook ${B.hook[first]}, ${len(sub(B.hook.at(-1) || [9, 9, 9], up.map(x => x * RAIL[1]))).toFixed(2)} m from the middle`);
    const moved = len(sub(B.r.at(-1), B.r.at(-6))) * B.rate / 5; assert.ok(moved < .35, `${name}: still moving at ${moved.toFixed(2)} m/s`);
    const rocked = Math.max(...B.tilt.slice(first).map(q => 2 * Math.acos(Math.min(1, Math.abs(q[3]))))); assert.ok(rocked > .005 && rocked < .4, `${name}: rocks it ${rocked.toFixed(2)} rad`);
  }
});

test('between jumps you float on the hook, never still and never standing; it lets go and you drift off, and can jump from there', () => {
  const {a, b} = low[0]; let look, sole = 9, far = 0, path = 0, was = null, turned = 0; const P = aboard(a, upright(a.p));
  const fly = s => { const at = {p: a.p, v: a.v}, w = cross(unit(a.p), a.v).map(x => x / len(a.p)); for (let i = 0; i < s * 60; i++) { at.p = at.p.map((x, k) => x + at.v[k] / 60); at.v = cross(w, at.p); P.to(1 / 60, at); look?.(unit(at.p)); } };
  look = up => { const {r, sat} = P.at, c = new Body(P.body.q, P.body.j); for (const t of c.feet) sole = Math.min(sole, dot(turn(P.body.q, sub(t.r, c.c)), up) + dot(r, up)); far = Math.max(far, len(sub(r, up.map(x => x * HOVER)))); if (was) path += len(sub(r, was)); was = r; turned = Math.max(turned, 2 * Math.acos(Math.min(1, Math.abs(sat.q[3])))); };
  fly(40); assert.ok(sole > .1 && far < .3 && path > .4, `boots ${sole.toFixed(2)} m off the deck, up to ${far.toFixed(2)} m from where the arm holds you, ${path.toFixed(2)} m moved`);
  assert.ok(turned > .002 && turned < .1, `your weight on the arm turns the satellite ${turned.toFixed(3)} rad`);
  const now = () => JSON.stringify([P.at.r, P.body.q, P.body.j]), before = now(), S = simulateHop(a, b, P, TANK); S.body.to(5); assert.equal(now(), before, 'planning a jump moves you'); assert.ok(S.body.hook[0] && !S.body.hook[S.body.left], 'you do not unhook to jump');
  look = null; P.letGo(); fly(30); const off = len(P.at.r); assert.ok(!P.hook() && off > 10 && off < 40, `adrift ${off.toFixed(1)} m off after 30 s`);
  const T = simulateHop(a, b, P, TANK); T.body.to(60); assert.ok(T.over && Math.abs(len(T.a[0]) - off) < 3, 'no way there from adrift');
});

test('unhook when you like: you float off slowly, go where you push, keep going when you stop, and can hook on again from any side', () => {
  const {a} = low[0], sides = [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7]];
  for (const [i, [x, z]] of sides.entries()) {
    const P = aboard(a, upright(a.p)), at = {p: a.p, v: a.v}, w = cross(unit(a.p), a.v).map(x => x / len(a.p)); let sun = unit([1, .3, -.5]);
    const fly = (s, done) => { for (let t = 0; t < s; t += 1 / 60) { at.p = at.p.map((x, k) => x + at.v[k] / 60); at.v = cross(w, at.p); P.to(1 / 60, at, sun); if (done?.()) return t; } return s; };
    fly(3); P.letGo(.12); fly(2); assert.ok(!P.hook() && len(P.at.u) < .3, `${len(P.at.u).toFixed(2)} m/s off the hook`);
    const up = unit(at.p), e = unit(a.v), n = cross(up, e), dir = unit(up.map((u, k) => .6 * u + x * e[k] + z * n[k])); let was = P.at.u;
    P.push = dir; P.ahead = dir; fly(2); P.push = [0, 0, 0]; const got = sub(P.at.u, was); assert.ok(dot(unit(got), dir) > .97 && Math.abs(len(got) - 2) < .3, `side ${i}: pushed 2 s at 1 m/s², gained ${len(got).toFixed(2)} m/s, ${dot(unit(got), dir).toFixed(2)} that way`);
    was = P.at.u; fly(8); assert.ok(len(sub(P.at.u, was)) < .1 && len(P.at.r) > 12, `side ${i}: ${len(P.at.r).toFixed(0)} m off`); assert.ok(P.gas > 1.9 && P.gas < 2.2);
    P.back = true; const far = len(P.at.r), took = fly(60, () => P.hook() && !P.at.held); assert.ok(took < 45, `side ${i}: not hooked on again from ${far.toFixed(0)} m, ${len(P.at.r).toFixed(1)} m off`);
    fly(4); assert.ok(P.hook() && !P.back && len(sub(P.at.r, unit(at.p).map(x => x * HOVER))) < .4, `side ${i}: you do not hang as before`);
  }
  const P = aboard(a, upright(a.p)); P.to(1 / 60, a); P.letGo(.12); P.left = .5; P.push = P.ahead = unit(a.v); for (let t = 0; t < 3; t += 1 / 60) P.to(1 / 60, a); assert.ok(len(P.at.u) < .75, 'it pushes on with an empty tank');
});

// You aim: somebody who sees only the dot and the circle, a quarter of a second late, and pushes the dot back toward the middle.
const redo = ({a, b}, fuel = TANK, hold = null) => ({a, b, S: simulateHop(a, b, upright(a.p), fuel, hold)});
const ahead = ({S}) => unit(S.b[0]); // where the circle is as you leave
function aim(S, {limit = 90, late = 8, still = () => false} = {}) {
  const P = S.body.pilot, seen = []; let t = 0, burnt = 0;
  for (; t < limit && !S.over && !S.fell && !S.out; t += 1 / 30) {
    S.body.to(t); S.burn = S.C.inside; const {ring, hold, tol} = S.C, side = unit(cross(ring, Math.abs(ring[1]) < .9 ? [0, 1, 0] : [1, 0, 0])), top = cross(side, ring), e = sub(ring, hold); P.right = side; P.top = top;
    seen.push([dot(e, side) / tol, dot(e, top) / tol]); const [x, y] = seen.at(-late) || [0, 0], far = Math.hypot(x, y); const on = far > .35 && !still(t); P.x = on ? x / Math.max(1, far) : 0; P.y = on ? y / Math.max(1, far) : 0;
  }
  return t;
}
const eyes = S => k => { // the player's screen, and a drag that takes the dot k of the way to the circle; they hold while they are in it
  S.burn = S.C.inside;
  const {ring, hold, off} = S.C, P = S.body.pilot, side = unit(cross(hold, Math.abs(hold[1]) < .9 ? [0, 1, 0] : [1, 0, 0])), top = cross(side, hold), e = sub(ring, hold.map(x => x * dot(ring, hold))), l = len(e) || 1, d = k * Math.min(.45, off / (off < .15 ? 1 : 3.4)) / l;
  P.right = side; P.top = top; P.dx += dot(e, side) * d; P.dy += dot(e, top) * d;
};
test('you aim: keep the dot in the circle and you get aboard; the circle opens as you come closer', () => {
  let made = 0; const all = [...low, ...geo].filter((_, k) => k % 2), kept = [];
  for (const hop of all) {
    const {S} = redo(hop, 40, ahead(hop)), first = S.C.tol; S.path(4); aim(S); made += !!S.over; kept.push(S.C.kept / S.C.asked);
    assert.ok(S.C.tol > 1.8 * first, `the circle goes from ${first.toFixed(3)} to ${S.C.tol.toFixed(3)} rad`);
    assert.ok(S.p.at(-1).every(Number.isFinite) && S.C.hold.every(Number.isFinite));
    if (S.over) assert.ok(S.dv.at(-1) < 1.35 * S.plan.dv.at(-1) + .6, `${S.dv.at(-1).toFixed(1)} km/s where ${S.plan.dv.at(-1).toFixed(1)} would do`);
  }
  assert.ok(made >= all.length - 1, `${made} of ${all.length} aboard`); assert.ok(Math.min(...kept) > .5, `in the circle ${kept.map(x => x.toFixed(2))} of the time`);
});
const line = (q, j) => { const {feet} = new Body(q, j); return turn(q, sub([0, 1.685, .03], [0, 1, 2].map(k => feet.reduce((s, t) => s + t.r[k] / feet.length, 0)))); }; // from your feet to your helmet
const burnt = S => unit([0, 1, 2].map(k => S.push.reduce((s, p, n) => s + (S.phase[n] === 1 ? p[k] * (S.t[n] - S.t[n - 1]) : 0), 0))); // the way the first burn pushes, in all
test('the circle is on the satellite, whichever way you must burn to meet it', () => {
  let wide = 0; for (const hop of low) { const {S} = redo(hop, 40, ahead(hop)); aim(S, {limit: 9}); const to = unit(S.b.at(-1)); wide += dot(unit(S.b[0]), burnt(hop.S)) < .8; assert.ok(dot(S.C.ring, to) > .99, `${hop.b.name}: the circle is ${(Math.acos(dot(S.C.ring, to)) * 57.3).toFixed(0)}° off it`); }
  assert.ok(wide, 'no hop here burns well to the side of it');
});
test('off the circle you fly where you point, for as long as you hold; lock on again, from anywhere, and you get aboard', () => {
  for (const hop of [...low.slice(0, 5), geo[0]]) {
    const {S} = redo(hop, 40, ahead(hop)), P = S.body.pilot, look = eyes(S); let t = 0; const until = (to, f) => { for (; t < to && !S.over; t += 1 / 30) { S.body.to(t); f(); } };
    until(6, () => look(.5)); const v = () => sub(S.now.me.v, S.now.b.v); // then off to the side of it, for 3 s with the engine and 1 s without
    const side = unit(cross(S.C.ring, hop.a.p)); let at = v(), n = 0; S.burn = true;
    until(9, () => { P.dx = P.dy = 0; S.C.hold = side; if (S.C.inside) S.C.inside = false; if (!n && len(S.push.at(-1)) > 1) { n = S.push.length; } });
    assert.ok(n && S.push.slice(n).filter(p => len(p) > 1).every(p => dot(unit(p), side) > .85), `${hop.b.name}: it does not push the way you point`); assert.ok(dot(sub(v(), at), side) > .02, `${hop.b.name}: ${dot(sub(v(), at), side)} km/s gained that way`);
    S.burn = false; until(10, () => { S.C.hold = side; }); assert.ok(!len(S.push.at(-1)), `${hop.b.name}: it burns on once you let go`);
    until(100, () => look(.5)); assert.ok(S.over, `${hop.b.name}: no way back, ${(len(S.b.at(-1)) / 1000).toFixed(1)} km off, phase ${S.phase.at(-1)}`);
  }
});
test('fly free: you burn the way you hold, also down past the satellite you leave, with nothing chosen, and get aboard a satellite you first point at on the way', () => {
  const at = (s, t) => { const o = SAT.propagate(s.rec, new Date(+when + 1000 * t)); return {p: scene(o.position), v: scene(o.velocity)}; };
  for (const [k, {a, b}] of low.slice(0, 4).entries()) {
    const dir = k % 2 ? unit(a.p).map(x => -x) : unit(cross(a.p, sub(b.p, a.p))), S = simulateHop(a, b, upright(a.p), 40, dir, true); S.burn = S.body.pilot.down = true;
    for (let t = 0; t < 9; t += 1 / 30) S.body.to(t); const lit = S.push.filter(p => len(p) > 1); assert.ok(lit.length && lit.every(p => dot(unit(p), dir) > .85), `${b.name}: not the way you hold`); assert.ok(Math.min(...S.a.map(len)) > .9, `${a.name}: you fly through it`);
    const {me, t} = S.now, c = sats.filter(s => s !== a && s !== b && s.cat !== 'stations' && len(sub(s.p, me.p)) < 1200).map(s => ({s, x: at(s, t)})).filter(({x}) => len(sub(x.p, me.p)) > 30 && len(sub(x.p, me.p)) < 800 && tripCost(...sub(x.p, me.p), ...sub(x.v, me.v)) < 15).at(-1); if (!c) continue;
    S.chase(c.x); S.body.pilot.down = false; const look = eyes(S); for (let t = 9; t < 90 && !S.over; t += 1 / 30) { S.body.to(t); look(.5); } assert.ok(S.over, `${c.s.name}: not aboard, ${(len(S.b.at(-1)) / 1000).toFixed(1)} km off`); const off = len(sub(S.end.b.p, at(c.s, S.t.at(-1)).p)); assert.ok(off < 2, `${c.s.name}: caught ${off.toFixed(1)} km from where it is`);
  }
});
test('while you hold, a shaky finger stays on the circle, and a slow drag gets you off it', () => {
  const {S} = redo(low[0], 40, ahead(low[0])), P = S.body.pilot, C = S.C; let t = 4; S.body.to(t); S.burn = P.down = true; P.right = unit(cross(C.ring, low[0].a.p)); P.top = cross(P.right, C.ring);
  P.dx = C.tol / 2; S.body.to(t += 1); assert.ok(C.inside && C.off < C.tol / 10, 'one twitch and you are off the middle for good');
  for (let i = 0; i < 90; i++) { P.dx = .2 / 30; S.body.to(t += 1 / 30); } assert.ok(!C.inside, `dragged for 3 s and still on it, ${C.off.toFixed(2)} rad off`);
});
test('nobody aims for you: hands off and you go astray, off the circle nothing burns by itself, and you can come back from it', () => {
  let astray = 0; for (const hop of low.slice(0, 6)) { const {S} = redo(hop, 40, ahead(hop)); S.body.to(45); astray += !S.over; }
  assert.ok(astray >= 5, `left alone, only ${astray} of 6 go astray`);
  const hop = low[0], w = ahead(hop), wrong = unit(cross(w, Math.abs(w[1]) < .9 ? [0, 1, 0] : [1, 0, 0])), {S} = redo(hop, 40, wrong); let burnt = 0;
  S.body.pilot.right = wrong; S.body.pilot.top = unit(cross(wrong, w)); S.body.pilot.x = 1; S.body.to(10); // held off it
  assert.ok(!S.C.inside && S.push.every(p => !len(p)) && S.trim.every((p, i) => S.phase[i] === 0 || !len(p) || S.phase[i - 1] === 0), 'the engine burns outside the circle');
  const back = redo(low[1], 40, ahead(low[1])); aim(back.S, {limit: 120, still: t => t > 5 && t < 9}); assert.ok(back.S.over, 'four seconds without aiming and there is no way back');
});
test('a person who looks, drags, and looks again gets aboard, as the circle does not run off while they brake', () => {
  for (const hop of low) {
    const {S} = redo(hop, 40, ahead(hop)), look = eyes(S); let next = 0, lost = 0;
    for (let t = 0; t < 90 && !S.over; t += 1 / 30) { S.body.to(t); if (S.phase.at(-1) === 4 && len(S.b.at(-1)) < 2000 && !S.C.inside) lost++; if (t >= next) { next = t + .8; look(1); } }
    assert.ok(S.over && lost < 45, `${hop.b.name}: ${S.over ? 'aboard' : 'not aboard'}, out of the circle for ${(lost / 30).toFixed(1)} s in the last 2 km`);
  }
});
test('turn away late in the burn, for good, and you do not coast on past the satellite: braking waits for you', () => {
  const [a, b] = ['STARLINK-31153', 'STARLINK-5617'].map(n => sats.find(s => s.name === n)), way = unit(simulateHop(a, b, upright(a.p), TANK).b[0]);
  for (const part of [.7, .72, .73, .74, .76]) {
    const S = simulateHop(a, b, upright(a.p), 40, way), look = eyes(S), P = S.body.pilot, all = S.plan.dv[S.plan.phase.indexOf(2)]; let gone = null;
    for (let t = 0; t < 40; t += 1 / 30) {
      S.body.to(t); if (gone === null && S.dv.at(-1) >= part * all) gone = t; if (gone !== null && S.phase.at(-1) < 2 && t > gone + 6) gone = null;
      P.x = 0; look(gone === null ? .5 : 0); if (gone !== null) P.x = S.C.off < 1 ? 1 : 0;
      assert.ok(S.phase.at(-1) === 4 || S.now.t < S.now.T + 20, `${(len(S.b.at(-1)) / 1000).toFixed(0)} km off and coasting on, ${(S.now.t - S.now.T).toFixed(0)} s after you were to meet`);
    }
  }
});

test('a jump the game does not warn you of gets you there; with less the engine and the jets go dead, and you drift on for good on an orbit of your own', () => {
  const energy = p => dot(p.v, p.v) / 2 - 398600.4418 / len(p.p), used = S => S.dv.at(-1) + (S.body.at?.gas || 0) * GAS / 1000;
  assert.ok(tight <= 2, `${tight} hops priced too low`);
  for (const {a, b, S: {need}} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`, cost = tripCost(...sub(b.p, a.p), ...sub(b.v, a.v)), S = simulateHop(a, b, upright(a.p), need + 1e-6); S.body.to(60);
    assert.ok(!S.short && S.over && !S.out && Math.abs(need / cost - 1) < .15, `${name}: priced ${cost.toFixed(2)}, needs ${need.toFixed(2)}, used ${used(S).toFixed(2)} km/s`);
  }
  let fell = 0;
  for (const {a, b} of low) {
    const name = `${a.name} to ${b.name}`, cost = hopCost(...sub(b.p, a.p), ...sub(b.v, a.v)), S = simulateHop(a, b, upright(a.p), cost * .5); assert.ok(S.short, `${name}: no warning`);
    let t = 0; while (!S.out && t < 40) S.body.to(t += .05); const k = S.dv.length - 1, v = S.dv[k]; assert.ok(S.out && Math.abs(used(S) - cost * .5) < 1e-9, `${name}: ${used(S)} of ${cost * .5} km/s used`); if (S.landed) continue; S.body.to(t + 1); const from = S.p.length - 1, n = S.body.noz.length; S.body.to(t + 12);
    assert.ok(S.out && !S.over && S.dv.at(-1) === v, `${name}: burns on`);
    assert.ok(S.push.slice(from).every(p => !len(p)) && S.trim.slice(from).every(p => !len(p)) && S.body.jet.slice(n).every(j => !len(j)), `${name}: something still pushes`);
    const at = i => ({p: S.p[i], v: sub(S.p[i + 1], S.p[i - 1]).map(x => x / (S.t[i + 1] - S.t[i - 1]))}), [e, f] = [at(from + 1), at(S.n - 3)].map(energy); assert.ok(Math.abs(f / e - 1) < .004, `${name}: your orbit's energy goes from ${e.toFixed(3)} to ${f.toFixed(3)}`);
    if (S.fate.fall) S.body.to(t + 16); fell += !!S.fell; // the same flight, a little further
    if (S.fell) assert.ok(S.fate.fall && len(S.p.at(-1)) < 6472, `${name}: it did not see that coming`);
  }
  assert.ok(fell && fell < low.length, `${fell} of ${low.length} fall into the air`);
  const near = redo(low[1]).S; near.fuel = Infinity; let t = 0; for (; !near.body.at; t += .02) near.body.to(t); near.fuel = near.dv.at(-1) + .02; // runs dry beside it
  while (!near.out && t < 60) near.body.to(t += .02); const gas = near.body.at.gas; near.body.to(t + 3); assert.ok(near.out && (!near.body.at || near.body.at.gas === gas), 'the jets work on with no fuel beside a satellite');
});

test('you turn to the satellite, leap that way and point at it, while the engine burns toward where you will meet it, and how far and which way it moves decide the direction and the time', () => {
  const sides = new Set(), times = [];
  for (const {a, b, S} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`, up = unit(a.p), see = sub(b.p, a.p), u = sub(b.v, a.v), flat = v => sub(v, up.map(x => x * dot(v, up))), toward = (v, w) => dot(unit(v), unit(w)), B = S.body;
    const meet = see.map((x, k) => x / S.T + u[k]), k = toward(flat(meet), a.v); sides.add(k > .5 ? 'ahead' : k < -.5 ? 'behind' : 'aside'); times.push(S.T); // which way to gain speed so as to be where it is in S.T, both falling alike
    if (len(flat(see)) > .5 * len(see)) {
      assert.ok(toward(flat(turn(B.q[B.left], [0, 0, 1])), flat(see)) > .85, `${name}: does not face it`);
      const leap = flat(sub(B.r[B.left], B.r[B.left - 6]).map(x => x * B.rate / 6)); assert.ok(toward(leap, flat(see)) > .95 && len(leap) > .3, `${name}: leaps at ${len(leap).toFixed(2)} m/s, ${toward(leap, flat(see)).toFixed(2)} its way`);
    }
    const at = steps(S), off = B.q.map((q, k) => [S.phase[at[k]], S.phase[at[k]] === 1 && toward(line(q, B.j[k]), S.b[at[k]])]).filter(([p]) => p === 1).map(([, x]) => x).sort((x, y) => x - y); // one far below: you must clear the satellite before you can turn down to it
    assert.ok(off[off.length >> 1] > .98 && (off[Math.floor(off.length * .1)] > .9 || toward(see, up) < -.7), `${name}: speeds up pointing ${(Math.acos(off[off.length >> 1]) * 57.3).toFixed(0)}° off it`);
    const i = S.phase.indexOf(1), sum = [0, 1, 2].map(k => S.push.reduce((s, p, n) => s + (S.phase[n] === 1 ? p[k] * (S.t[n] - S.t[n - 1]) : 0), 0)); assert.ok(i > 0 && toward(sum, meet) > .97, `${name}: burns ${toward(sum, meet).toFixed(2)} that way`);
  }
  assert.equal(sides.size, 3, 'the sample has no hop to one side');
  times.sort((x, y) => x - y); assert.ok(times.at(-1) > 4 * times[0], `crossings take ${times[0].toFixed(0)} to ${times.at(-1).toFixed(0)} s, however far it is`);
});

test('off the centre of mass the engine would spin you; the flyer keeps the exhaust behind the way it must push', () => {
  const b = new Body([0, 0, 0, 1]), f = [0, 215 * 30, 0], arm = sub([0, .8, -.27], b.c), t = [arm[1] * f[2] - arm[2] * f[1], arm[2] * f[0] - arm[0] * f[2], arm[0] * f[1] - arm[1] * f[0]]; // 3 g straight up from the nozzles
  for (let i = 0; i < 36; i++) b.step(1 / 120, f, t, [...b.j], Array(12).fill(0));
  assert.ok(len([...b.v].slice(0, 3)) > 3, 'an unsteered engine does not tumble you');
  for (const {a, b, S} of [...low, ...geo]) {
    const at = steps(S), B = S.body; let on = 0, ok = 0;
    B.noz.forEach(([l, r], k) => { const push = l.map((x, n) => x + r[n]); if (len(push) > 1 && len(S.push[at[k]]) > 1) { on++; if (dot(unit(turn(B.q[k], push)), unit(S.push[at[k]])) > .97) ok++; } });
    assert.ok(ok > .85 * on, `${a.name} to ${b.name}: lined up ${(100 * ok / on).toFixed(0)}% of the burn`);
  }
});

test('you fly head first all the way, also while the front nozzles brake, never still, and no two hops alike', () => {
  const paths = [...low, ...geo].map(({a, b, S}) => {
    const name = `${a.name} to ${b.name}`, at = steps(S), B = S.body, lead = B.q.slice(0, Math.floor((S.wall.at(-1) + LEAD) * B.rate)).map((q, k) => dot(turn(q, [0, 1, 0]), S.way[at[k]])), mean = f => { const x = lead.filter((_, k) => f(S.phase[at[k]]) && len(S.push[at[k]]) > 1); return x.reduce((s, v) => s + v, 0) / x.length; };
    assert.deepEqual([...new Set(S.phase)].filter(p => p !== 2), [0, 1, 3, 4, 5], name); // a short one has no time to coast
    for (let i = 1; i < S.n; i++) { const p = S.phase[i], g = len(S.push[i]); if (g > 1) assert.ok(p === 1 || p === 4 || p === 2 && dot(S.push[i], S.way[i]) > 0, `${name}: the engine runs in phase ${p}`); }
    assert.ok(mean(p => p === 1) > .7 && mean(p => p === 4) > .5, `${name}: head leads by ${mean(p => p === 1).toFixed(2)}, ${mean(p => p === 4).toFixed(2)}`);
    lead.forEach((v, k) => { if (S.phase[at[k]] === 4 && len(S.b[at[k]]) > 200) assert.ok(v > .3, `${name}: you turn round to brake (${v.toFixed(2)})`); });
    let limb = 0; for (let k = 1; k < B.n; k++) limb += B.j[k].reduce((s, x, n) => s + Math.abs(x - B.j[k - 1][n]), 0) / 12;
    assert.ok(limb > 6, `${name}: a joint moves only ${limb.toFixed(1)} rad in all`); assert.ok(B.j.every(j => j.every(x => Math.abs(x) < 3)), `${name}: a joint breaks`);
    return [.2, .3, .4, .5, .6, .7].map(f => B.q[Math.floor(f * B.n)]);
  });
  for (let i = 0; i < paths.length; i++) for (let k = 0; k < i; k++) { const apart = Math.max(...paths[i].map((q, n) => 2 * Math.acos(Math.min(1, Math.abs(q.reduce((s, x, m) => s + x * paths[k][n][m], 0)))))); assert.ok(apart > .3, `hops ${k} and ${i} turn alike`); }
});

test('the exhaust goes past both satellites, not at them', () => {
  let worst = 0;
  // The gas that hits one, worked out here from the engine's push alone: cos^10 of the angle off its axis, thinning with distance squared, on 20 m².
  // Near the satellite you reach the front nozzles are splayed, 45° from 250 m on.
  const hit = (push, to, up) => { const r = len(to), n = 215 * len(push); if (!n) return 0; const back = unit(push).map(x => -x), side = up ? unit(cross(up, push)) : [0, 0, 0]; return [-1, 1].reduce((s, k) => s + n / 2 * Math.min(1, 35 / (r * r)) * Math.max(0, dot(unit(back.map((x, i) => x + k * side[i])), to) / r) ** 10, 0); };
  for (const {a, b, S} of [...low, ...geo]) {
    const name = `${a.name} to ${b.name}`, kick = [0, 0];
    for (let i = 1; i < S.n; i++) [S.a[i], S.b[i]].forEach((to, k) => { const n = hit(S.push[i], to, S.phase[i] === 4 && len(S.b[i]) < 250 ? unit(S.p[i]) : null); assert.ok(n < 200, `${name}: ${n.toFixed(0)} N on the one you ${k ? 'reach' : 'leave'}`); kick[k] += n / CRAFT * (S.t[i] - S.t[i - 1]); });
    assert.ok(kick[0] < .25 && kick[1] < .06, `${name}: the engine blows them off at ${kick.map(x => x.toFixed(2))} m/s`);
    assert.ok(S.blown[0] < .6 && S.blown[1] < .1, `${name}: with the small jets, at ${S.blown.map(x => x.toFixed(2))} m/s`);
    const off = S.push.findLastIndex(p => len(p) > .5); assert.ok(len(S.b[off]) > 35, `${name}: the engine burns until ${len(S.b[off]).toFixed(0)} m from it`);
    const at = steps(S), B = S.body; let real = 0; B.noz.forEach((pair, k) => { const n = at[k], to = S.b[n], pace = Math.min(60, (S.t[n] - S.t[n - 1]) / (S.wall[n] - S.wall[n - 1] || 1)); if (S.phase[n] === 4) for (const jet of pair) if (len(jet) > 1) real += hit(turn(B.q[k], jet).map(x => x / 2), to) / CRAFT * pace / B.rate; });
    assert.ok(real < .1, `${name}: the nozzles, as they really point, blow the one you reach off at ${real.toFixed(2)} m/s`); worst = Math.max(worst, real);
  }
  assert.ok(worst > 0, 'nothing was measured');
});

test('nobody flies through the body of the satellite they leave or land on', () => {
  for (const {a, b, S} of [...low, ...geo]) for (let i = 0; i < S.n; i++) for (const [rel, u] of [[S.a[i], unit(a.p)], [S.b[i], unit(S.p[i])]]) {
    const up = -dot(rel, u), out = Math.sqrt(Math.max(0, dot(rel, rel) - up * up));
    assert.ok(!(out < 1.1 && up < .5 && up > -1), `${a.name} to ${b.name}, ${S.t[i].toFixed(1)} s: ${up.toFixed(2)} m above the deck, ${out.toFixed(2)} m from its middle`);
  }
});
