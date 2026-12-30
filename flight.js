// The physics of a hop, worked out as you fly it. Nothing here is an animation curve. It has two parts:
// the trip (you and both satellites falling in Earth's gravity while the engine burns, coasts and brakes, as a spacecraft
// does) and the body that makes it (a trunk with 12 driven joints, which steers with its limbs, its nozzles and small jets).
// The engine pushes the way the body points at that moment, so how you turn changes the trip, and the guidance works from there.
// The trip is shown as a time-lapse, but the body always moves at its true speed. Units: km and km/s for orbits, m, kg, N and
// s for the body. Axes are the scene's: +y is Earth's north pole. No three.js here, so the tests run it as it is.
const PACE = .0044;         // km/s of fuel a second of flight is worth: what decides how long a hop takes (timeFor). Lower: slower, cheaper hops
const ENGINE = 100, BURN = 60; // the engine's strength, m/s² (10 g), and the longest a burn lasts if that allows, s
const GATE = 20, CLOSE = 4.5, DRIFT = .55; // the crossing ends this many metres short of where you catch the rail, closing at this many m/s; the autopilot catches it at DRIFT m/s
const GAS = 50; // how much more a m/s costs with their cold gas than with the engine
const APPROACH = 1.05; // km/s of the tank to keep for the last metres and for aiming less than perfectly
const ASIDE = 40, PASS = 8, CLEAR = 150; // m from the rail where braking ends, and the speed you then close at, m/s; the most the engine's exhaust may push on the satellite you leave, N
const RAIL = [.6, .2], CRAFT = 800, DEEP = .9; // the grab rail, a ring: its radius and height over the deck, m; a satellite's mass, kg, and how far its centre is under the deck, m
const {simulateHop, Body, LEAD, HOVER, aboard, findPasses, shatter, scatter, aimFrom, track, pathOf} = (() => {
  const MU = 398600.4418, RE = 6378.137, J2 = 1.08263e-3;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(a[0], a[1], a[2]);
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => mul(a, 1 / (len(a) || 1)), cap = (a, m) => { const l = len(a); return l > m ? mul(a, m / l) : a; };
  const turn = (q, v) => { const u = [q[0], q[1], q[2]], c = mul(cross(u, v), 2); return add(add(v, c, q[3]), cross(u, c)); }; // body to world
  const back = (q, v) => turn([-q[0], -q[1], -q[2], q[3]], v);

  // Gravity: the point mass and the equatorial bulge (J2), km/s².
  function gravity(p) {
    const r2 = dot(p, p), r = Math.sqrt(r2), k = -MU / (r2 * r), j = 1.5 * J2 * RE * RE / r2, s = 5 * p[1] * p[1] / r2;
    return [k * p[0] * (1 + j * (1 - s)), k * p[1] * (1 + j * (3 - s)), k * p[2] * (1 + j * (1 - s))];
  }
  function fall(b, h, push) { // Runge-Kutta 4 step of h seconds for b = {p, v}, with a constant push on top of gravity
    const f = push ? p => add(gravity(p), push) : gravity, {p, v} = b;
    const a1 = f(p), v2 = add(v, a1, h / 2), a2 = f(add(p, v, h / 2)), v3 = add(v, a2, h / 2), a3 = f(add(p, v2, h / 2)), v4 = add(v, a3, h), a4 = f(add(p, v3, h));
    b.p = p.map((x, i) => x + h / 6 * (v[i] + 2 * v2[i] + 2 * v3[i] + v4[i]));
    b.v = v.map((x, i) => x + h / 6 * (a1[i] + 2 * a2[i] + 2 * a3[i] + a4[i]));
  }
  function coast(b, t) { const n = Math.max(1, Math.ceil(t / 40)), c = {p: b.p, v: b.v}; for (let i = 0; i < n; i++) fall(c, t / n); return c; } // where it ends up with the engine off

  // Exhaust pushes whatever it hits. In vacuum a jet spreads as cos^10 of the angle off its axis and thins with the square of the
  // distance. This is the push, N, on a satellite `to` (m) away from a jet that pushes you along `dir` with n newtons. cant: rad that
  // jets are splayed in pairs, as the Space Shuttle's were near a station, so that their gas goes past on both sides.
  // ponytail: a satellite is 20 m² seen from any side, and the gas only pushes it, it does not turn it
  const CANT = Math.PI / 4, splay = gap => CANT * ramp(600, 250, gap); // the front nozzles splay so as you come near the satellite you brake for
  function wash(n, dir, to, cant = 0, side = null) { // side: the direction they are splayed in, a unit vector; without it, the worst it could be
    const r = len(to); if (!n || !r) return [0, 0, 0]; if (side) { const on = -dot(dir, to) / r / (len(dir) || 1) * Math.cos(cant), by = dot(side, to) / r * Math.sin(cant); return mul(to, n / r / 2 / Math.cos(cant) * Math.min(1, 20 * 11 / (2 * Math.PI * r * r)) * (Math.max(0, on + by) ** 10 + Math.max(0, on - by) ** 10)); }
    const off = Math.acos(Math.max(-1, Math.min(1, -dot(dir, to) / r / (len(dir) || 1)))), beam = a => Math.max(0, Math.cos(a)) ** 10;
    return mul(to, n / r / 2 / Math.cos(cant) * Math.min(1, 20 * 11 / (2 * Math.PI * r * r)) * (beam(off - cant) + beam(off + cant)));
  }

  // Guidance: predict, by falling with the engine off, how far you would miss the gate in `go` seconds and by how much
  // speed; thrust to remove both (the ZEM/ZEV law of powered landings, the least-energy way there). m/s².
  function guide(me, gate, go) {
    const e = coast(me, go), miss = add(gate.p, e.p, -1), slip = add(gate.v, e.v, -1);
    return mul(add(mul(miss, 6 / (go * go)), slip, -2 / go), 1000);
  }
  // What the first burn is for: the speed to gain so as to be at the gate `go` seconds from now with the engine off, km/s
  // (Apollo's "velocity to be gained"). Exact without the change of gravity along the way, so repeat it as you burn.
  const gain = (me, gate, go) => mul(add(gate.p, coast(me, go).p, -1), 1 / go);
  const above = (b, m) => ({p: add(b.p, unit(b.p), m / 1000), v: b.v}); // a point m metres over a deck
  // How long to take, now in real gravity: of some times about the best without it, the one worth most whose path stays above LOW, within the engine's strength and the fuel.
  const LOW = 6371 + 110;
  function plan(a, b, fuel) {
    const quick = timeFor(...add(b.p, a.p, -1), ...add(b.v, a.v, -1)); let best = 0, least = Infinity;
    for (const k of [1, .85, 1.2, .7, 1.45, .55, 1.8, 2.5, 4, 7]) {
      const T = quick * k, late = Math.min(BURN, T / 5) / 2, from = coast(a, late), me = {p: from.p, v: from.v}, end = coast(b, T); let low = Infinity; // a burn counts as a kick at its middle
      for (let i = 0; i < 5; i++) me.v = add(me.v, gain(me, end, T - late));
      const first = len(add(me.v, from.v, -1));
      for (let i = 0; i < 40; i++) { fall(me, (T - late) / 40); low = Math.min(low, len(me.p)); }
      const last = len(add(me.v, end.v, -1));
      if (low > LOW && 1000 * (first + last) / ENGINE < T / 2 && first + last + .7 < fuel && first + last + PACE * T < least) { best = T; least = first + last + PACE * T; } // .7: for the last metres
    }
    return best;
  }

  // ---- The body ----
  // On the model in eva.js: y up from the deck, z the way the face looks, x to the left hand. Trunk, life-support pack and
  // helmet are boxes; upper arms, forearms, thighs and shins are rods. Each box is six points and each rod two, placed so that
  // mass, centre and inertia are exact.
  const BOX = [[60, [0, 1.22, 0], [.46, .7, .34]], [75, [0, 1.23, -.27], [.5, .7, .26]], [10, [0, 1.685, .03], [.4, .4, .4]]];
  const LIMB = [[5, .302], [4, .4], [14, .39], [12, .45]], MASS = 215, SHOULDER = [.273, 1.352, 0], HIP = [.128, .9, 0]; // kg, m
  const NOZZLES = [[.13, .8, -.27], [.36, 1.52, -.12]]; // the main nozzles, each at x and -x: a pair at the hips that drives you on, head first, and one at the shoulders, blowing ahead, that brakes: you need not turn round for it
  // Joints, six a side (left first): shoulder x and z, elbow, hip x and z, knee, as three.js Euler angles; z is outward.
  const ROOM = [[-2.7, .8], [0, 2], [-2.2, -.08], [-2, .45], [-.05, .8], [.03, 2.2]]; // how far each bends
  const STIFF = [38, 38, 16, 110, 110, 60]; // N·m/rad, muscles holding a posture
  // Postures a flyer takes; what the body then does depends on the forces.
  const STAND = [-.515, .215, -.36, -.164, .119, .215], STREAM = [.3, .3, -.3, .08, .07, .15], GLIDE = [-.75, .8, -.65, -.1, .22, .45],
    TUCK = [-.95, .2, -1.8, -1.75, .1, 2], OPEN = [-.5, 1.45, -.25, -.25, .4, .35], BRACE = [-.45, .95, -.9, -.35, .25, .5],
    CROUCH = [.6, .3, -1, -1.35, .16, 2], SPRING = [-1.7, .3, -.4, .05, .08, .1], FLOAT = [-.8, .34, -.75, -.5, .13, .75], REACH = [-1, .1, -.25, -1.9, .12, 2.1], BOW = .7; // rad you lean over to reach the rail
  const still = []; for (const [m, p, d] of BOX) for (let a = 0; a < 3; a++) for (const e of [-.5, .5]) { const r = [...p]; r[a] += e * d[a]; still.push([m / 6, r]); }
  const DOF = 15; // three of turning, twelve joints

  class Body {
    constructor(q, joints = [...STAND, ...STAND]) {
      this.q = [...q]; this.j = [...joints]; this.v = new Float64Array(DOF); // v: turning rate (body axes), then joint rates
      this.L = [0, 0, 0]; // angular momentum about the centre of mass, world axes: only outside torque changes it
      this.old = null; this.arms = 1; this.feet = []; this.shape();
    }
    // For this posture: points, how each moves with each joint, centre of mass, and the mass matrix M.
    shape() {
      const pts = still.map(([m, r]) => ({m, r, d: null, o: 0})), feet = [], hands = [];
      for (let side = 0; side < 2; side++) for (let leg = 0; leg < 2; leg++) {
        const s = side ? 1 : -1, o = side * 6 + leg * 3, [x, z, k] = [this.j[o], s * this.j[o + 1], this.j[o + 2]], cx = Math.cos(x), sx = Math.sin(x), cz = Math.cos(z), sz = Math.sin(z);
        const R = v => { const a = cz * v[0] - sz * v[1], b = sz * v[0] + cz * v[1]; return [a, cx * b - sx * v[2], sx * b + cx * v[2]]; };
        const root = leg ? HIP : SHOULDER, top = [s * root[0], root[1], root[2]], [m1, l1] = LIMB[leg * 2], [m2, l2] = LIMB[leg * 2 + 1];
        const up = R([0, -1, 0]), low = R([0, -Math.cos(k), -Math.sin(k)]), bend = add(top, up, l1), ax = [1, 0, 0], az = mul(R([0, 0, 1]), s), ak = R([1, 0, 0]);
        for (const u of [.2113, .7887]) {
          let r = add(top, up, l1 * u); pts.push({m: m1 / 2, r, o, d: [cross(ax, add(r, top, -1)), cross(az, add(r, top, -1)), null]});
          r = add(bend, low, l2 * u); pts.push({m: m2 / 2, r, o, d: [cross(ax, add(r, top, -1)), cross(az, add(r, top, -1)), cross(ak, add(r, bend, -1))]});
        }
        if (!leg) { const r = add(bend, low, l2); hands.push({r, o, d: [cross(ax, add(r, top, -1)), cross(az, add(r, top, -1)), cross(ak, add(r, bend, -1))]}); }
        if (leg) for (const z of [-.1, .21]) { // heel and toe of the boot, under the shin
          const r = add(bend, R([0, -.505 * Math.cos(k) - z * Math.sin(k), z * Math.cos(k) - .505 * Math.sin(k)])); feet.push({r, o, d: [cross(ax, add(r, top, -1)), cross(az, add(r, top, -1)), cross(ak, add(r, bend, -1))]});
        }
      }
      let c = [0, 0, 0]; const C = Array.from({length: 12}, () => [0, 0, 0]), M = Array.from({length: DOF}, () => new Float64Array(DOF));
      for (const {m, r, d, o} of pts) { c = add(c, r, m / MASS); if (d) d.forEach((g, i) => { if (g) C[o + i] = add(C[o + i], g, m / MASS); }); }
      for (const p of pts) {
        const {m, d, o} = p, [x, y, z] = p.a = add(p.r, c, -1);
        M[0][0] += m * (y * y + z * z); M[1][1] += m * (x * x + z * z); M[2][2] += m * (x * x + y * y); M[0][1] -= m * x * y; M[0][2] -= m * x * z; M[1][2] -= m * y * z;
        if (d) for (let i = 0; i < 3; i++) if (d[i]) { const h = cross(p.a, d[i]); for (let n = 0; n < 3; n++) M[n][3 + o + i] += m * h[n]; for (let k = i; k < 3; k++) if (d[k]) M[3 + o + i][3 + o + k] += m * dot(d[i], d[k]); }
      }
      for (let i = 0; i < 12; i++) for (let k = i; k < 12; k++) M[3 + i][3 + k] -= MASS * dot(C[i], C[k]);
      for (let i = 0; i < DOF; i++) for (let k = 0; k < i; k++) M[i][k] = M[k][i];
      Object.assign(this, {pts, feet, hands, tips: [...feet, ...hands], c, C, M});
    }
    spin(n = this.v) { return [0, 1, 2].map(i => { let s = 0; for (let k = 0; k < DOF; k++) s += this.M[i][k] * n[k]; return s; }); } // angular momentum, body axes
    // One step of h s. force: the engine's push, N, body axes, on the trunk; torque: from outside about the centre of mass, N·m,
    // body axes; rest: posture the muscles hold; drive: extra muscle torque, for steering; legs, this.arms: how hard those work, 1 at
    // rest; press: forces on this.tips (four on the soles, two on the hands), N, body axes.
    step(h, force, torque, rest, drive, legs = 1, press = []) {
      press.forEach((f, n) => { force = add(force, f); torque = add(torque, cross(add(this.tips[n].r, this.c, -1), f)); });
      const {pts, c, C, M, v, j} = this, w = [v[0], v[1], v[2]], A = M.map(row => Float64Array.from(row)), b = new Float64Array(DOF);
      // Centrifugal and Coriolis: what each point would do with no acceleration of the angles.
      const acc = pts.map((p, n) => {
        let g = cross(w, cross(w, p.a));
        if (p.d) { let u = [0, 0, 0], du = [0, 0, 0]; for (let i = 0; i < 3; i++) if (p.d[i]) { u = add(u, p.d[i], v[3 + p.o + i]); if (this.old) du = add(du, add(p.d[i], this.old[n].d[i], -1), v[3 + p.o + i] / h); } g = add(add(g, cross(w, u), 2), du); }
        return g;
      });
      let mean = [0, 0, 0]; pts.forEach((p, n) => mean = add(mean, acc[n], p.m / MASS));
      pts.forEach((p, n) => { const g = mul(acc[n], p.m), t = cross(p.a, g); for (let i = 0; i < 3; i++) b[i] -= t[i]; if (p.d) for (let i = 0; i < 3; i++) if (p.d[i]) b[3 + p.o + i] -= dot(p.d[i], g); });
      for (let i = 0; i < 3; i++) b[i] += torque[i];
      for (let i = 0; i < 12; i++) {
        const n = i % 6, k0 = STIFF[n] * (n > 2 ? legs : this.arms), d0 = 1.3 * Math.sqrt(k0 * M[3 + i][3 + i]); let k = k0, d = d0, pull = k0 * (rest[i] - j[i]) + drive[i];
        const over = j[i] < ROOM[n][0] ? ROOM[n][0] - j[i] : j[i] > ROOM[n][1] ? ROOM[n][1] - j[i] : 0; if (over) { k += 2500; d += 60; pull += 2500 * over; } // a joint's end stop
        b[3 + i] += MASS * dot(C[i], mean) - dot(C[i], force) + pull - (d + h * k) * v[3 + i]; A[3 + i][3 + i] += h * d + h * h * k; // implicit, so stiff joints stay stable
      }
      press.forEach((f, n) => { const {d, o} = this.tips[n]; for (let i = 0; i < 3; i++) b[3 + o + i] += dot(d[i], f); });
      // Solve A x = b (symmetric, positive definite: no pivoting needed).
      for (let i = 0; i < DOF; i++) for (let k = i + 1; k < DOF; k++) { const f = A[k][i] / A[i][i]; if (f) { for (let n = i; n < DOF; n++) A[k][n] -= f * A[i][n]; b[k] -= f * b[i]; } }
      for (let i = DOF - 1; i >= 0; i--) { for (let k = i + 1; k < DOF; k++) b[i] -= A[i][k] * b[k]; b[i] /= A[i][i]; v[i] += h * b[i]; }
      this.L = add(this.L, turn(this.q, torque), h);
      for (let i = 0; i < 12; i++) j[i] += h * v[3 + i];
      const ang = mul([v[0], v[1], v[2]], h / 2), k = 1 / Math.sqrt(1 + dot(ang, ang)), [x, y, z, W] = this.q, [X, Y, Z] = ang;
      const q = [x + W * X + y * Z - z * Y, y + W * Y + z * X - x * Z, z + W * Z + x * Y - y * X, W - x * X - y * Y - z * Z], m = Math.hypot(...q); this.q = q.map(e => e / m);
      this.old = pts; this.shape(); this.settle();
    }
    settle() { // the turning rate that gives exactly the angular momentum there is, whatever the limbs are doing
      const have = this.spin(), miss = add(back(this.q, this.L), have, -1), dw = solve3([0, 1, 2].map(i => [this.M[i][0], this.M[i][1], this.M[i][2]]), miss);
      for (let i = 0; i < 3; i++) this.v[i] += dw[i];
    }
  }
  function solve3(m, r) { // m: three rows
    const [a, b, c] = m, det = dot(a, cross(b, c)); if (Math.abs(det) < 1e-9) return [0, 0, 0];
    const p = cross(b, c), q = cross(c, a), s = cross(a, b); return [0, 1, 2].map(i => (p[i] * r[0] + q[i] * r[1] + s[i] * r[2]) / det);
  }

  // ---- On a satellite ----
  // A satellite floats as freely as you do: whatever you push or pull, it takes the opposite, in its motion and its turning.
  // q, w: how far it has turned from level, and its turning rate, world axes. boom: the axis of its wings, about which it turns easily.
  // ponytail: one mass and shape for all, and it levels itself in seconds, as no real one could: a real one has minutes, you do not
  const craft = boom => ({q: [0, 0, 0, 1], w: [0, 0, 0], boom});
  function rock(sat, torque, h) {
    const tilt = mul([sat.q[0], sat.q[1], sat.q[2]], 2 * Math.sign(sat.q[3] || 1)), all = add(add(torque, tilt, -500), sat.w, -800), along = dot(all, sat.boom);
    sat.w = add(sat.w, add(mul(all, 1 / 2600), sat.boom, along * (1 / 420 - 1 / 2600)), h); // kg·m²: 420 about the boom, 2600 across it
    const [X, Y, Z] = mul(sat.w, h / 2), [x, y, z, W] = sat.q, q = [x + X * W + Y * z - Z * y, y + Y * W + Z * x - X * z, z + Z * W + X * y - Y * x, W - X * x - Y * y - Z * z], m = Math.hypot(...q); sat.q = q.map(e => e / m);
  }
  // What keeps you there is a hook on the grab rail, with a short jointed arm from it to your waist, as spacewalkers use (NASA's Body
  // Restraint Tether). It gives like a soft spring, so you float at the end of it, and all it does to you it does to the satellite the other way.
  // arm: {to: where it holds your centre of mass, from the deck's middle, v: how fast that moves, m/s, along: the way your long axis is to point, round: how fast you are
  // to turn about that, rad/s, k: N/m, c: N·s/m, stiff: how hard it turns you, 0 to 1}, all as if the satellite were level. Returns the force and torque on you, world axes.
  function pull(body, up, at) {
    const {sat, arm} = at, root = mul(up, DEEP), vel = add(add(at.u, cross(sat.w, add(at.r, root)), -1), arm.v, -1);
    return [cap(add(mul(add(add(turn(sat.q, add(arm.to, root)), root, -1), at.r, -1), arm.k), vel, -arm.c), 900), turn(body.q, mul(upright(body, turn(sat.q, arm.along), arm.round), arm.stiff))];
  }
  // You at a satellite with its deck facing up, one step of h s. at: {r, u}, your centre of mass from where the deck's middle
  // is when level, m, and its speed relative to the satellite, m/s, world axes; sat: see craft; arm: see pull, if you are hooked on; hold, grab:
  // where each sole and hand is. The soles only press on the deck and rub; hands pull and push on the rail they have caught. Returns whether a sole touches.
  function stand(body, up, at, h, rest, legs, torque = none) {
    let touch = false, twist = [0, 0, 0]; const w = [body.v[0], body.v[1], body.v[2]], {sat} = at, root = mul(up, DEEP);
    const press = body.tips.map((tip, n) => {
      const arm = add(tip.r, body.c, -1); let v = cross(w, arm); // its speed: with the trunk, with the joints, less the centre of mass's own share
      for (let i = 0; i < 3; i++) v = add(v, tip.d[i], body.v[3 + tip.o + i]);
      for (let i = 0; i < 12; i++) v = add(v, body.C[i], -body.v[3 + i]);
      const from = add(add(at.r, turn(body.q, arm)), root), p = add(back(sat.q, from), root, -1), vel = back(sat.q, add(add(at.u, turn(body.q, v)), cross(sat.w, from), -1)); // as the satellite sees it
      const give = f => { const F = turn(sat.q, f); twist = add(twist, cross(from, F), -1); return back(body.q, F); };
      if (n > 3) { // a hand
        // Let the first glove take the impulse. The other only braces when
        // it actually reaches the ring. A slipped grip never blocks a save.
        const other = n === 4 ? 5 : 4;
        if (at.reach && !at.grab[n] && (!at.grab[other] || at.late >= .16)) {
          const flat = flatten(p, up), rail = add(mul(unit(flat), RAIL[0]), up, RAIL[1]);
          if (len(add(rail, p, -1)) < .22) {
            at.grab[n] = rail;
            at.gripTime[n] = at.late;
            at.leadHand ??= n;
          }
        }
        if (at.grab?.[n] && len(add(at.grab[n], p, -1)) > .35) { at.grab[n] = null; at.numb = .6; } // more than the grip holds: it is torn off
        return at.reach && at.grab[n] ? give(cap(add(mul(add(at.grab[n], p, -1), 2600), vel, -260), 420)) : [0, 0, 0];
      }
      const deep = -dot(p, up), push = Math.max(0, Math.min(4000, 12000 * deep - 700 * dot(vel, up))); if (deep <= 0) { at.hold[n] = null; return none; }
      touch = true; if (at.loose) at.hold[n] = p; // soles skim round
      const slide = add(at.hold[n] ||= p, p, -1);
      return give(add(mul(up, push), cap(add(mul(flatten(slide, up), 5000), flatten(vel, up), -400), .8 * push)));
    });
    const sum = turn(body.q, press.reduce((s, f) => add(s, f), [0, 0, 0]));
    const [f, t] = at.arm ? pull(body, up, at) : [none, none]; twist = add(add(twist, cross(add(at.r, root), f), -1), t, -1);
    at.u = add(at.u, add(sum, f), h * (1 / MASS + 1 / CRAFT)); at.r = add(at.r, at.u, h); rock(sat, twist, h);
    body.step(h, back(body.q, f), add(back(body.q, t), torque), rest, still12, legs, press); return touch;
  }
  // The posture that puts the hands on the rail, knees tucked, as nearly as the arms reach. from: your centre of mass from the deck's middle; face: the horizontal way you face, so the far side of the ring; held: what the hands hold already.
  function reach(body, up, from, face, held = []) {
    return [-1, 1].flatMap(s => { // two rods in a plane: the angles of the upper one, forward and out, and of the elbow
      const [, l1] = LIMB[0], [, l2] = LIMB[1], x = turn(body.q, [s, 0, 0]), rail = held[s < 0 ? 4 : 5] || add(mul(unit(add(face, cross(up, face), s * .4)), RAIL[0]), up, RAIL[1]);
      const v = add(add(back(body.q, add(rail, from, -1)), body.c), [s * SHOULDER[0], SHOULDER[1], SHOULDER[2]], -1), d = Math.max(.32, Math.min(l1 + l2 - .01, len(v))), k = Math.acos(Math.max(-1, Math.min(1, (d * d - l1 * l1 - l2 * l2) / (2 * l1 * l2))));
      return [-Math.atan2(v[2], -v[1]) + Math.asin(Math.min(1, l2 * Math.sin(k) / d)), Math.atan2(s * v[0], Math.hypot(v[1], v[2])), -k, ...REACH.slice(3)].map((a, i) => Math.max(ROOM[i][0] + .02, Math.min(ROOM[i][1] - .02, a)));
    });
  }
  const still12 = Array(12).fill(0), pair = p => [...p, ...p];
  // Torque, N·m, body axes, that turns the body until its long axis points along `along`, going round that axis at `round` rad/s.
  function upright(body, along, round = 0) {
    const y = turn(body.q, [0, 1, 0]), tip = back(body.q, cross(y, along)); return [0, 1, 2].map(k => Math.max(-JET, Math.min(JET, 900 * tip[k] - 330 * (body.v[k] - (k === 1 ? round : 0)))));
  }
  const clip = (up, face) => add(mul(unit(add(face, cross(up, face), 1.4)), RAIL[0]), up, RAIL[1]); // where the hook goes on the rail if you face that way: by your left hip
  const offTo = (body, up, out) => { const z = turn(body.q, [0, 0, 1]); return Math.atan2(dot(cross(z, out), up), dot(z, out)); }; // rad still to turn to face `out`
  // Between jumps you float at the end of the hook's arm, or, once it has let go, free. t: s you have been there.
  // ponytail: your own small movements, which the arm answers, are slow waves; nobody steers them
  const HOVER = 1.4, LEAN = .16, wave = (t, w, p = 0) => Math.sin(w * t + p); // m your centre of mass is over the deck, so that your boots clear it; rad you lean toward the rail
  function hover(body, up, at, t) {
    const firm = 1 - ramp(1.5, 3.5, t), side = cross(up, at.face), off = offTo(body, up, unit(add(at.face, side, .2 * wave(t, .31))));
    at.arm = {v: none, to: add(add(mul(up, HOVER + .05 * wave(t, .53, 1)), at.face, .05 * wave(t, .41) - .03), side, .07 * wave(t, .37, 2)), along: unit(add(add(up, at.face, LEAN + .06 * wave(t, .47)), side, .09 * wave(t, .29, 1))), round: Math.max(-1.5, Math.min(1.5, 1.6 * off)), k: 190 + 600 * firm, c: 190 + 450 * firm, stiff: .16 + .84 * firm}; // firm at first, to bring you there; then it lets you sway
    const at1 = pair(FLOAT); for (const [i, a, w] of [[0, .09, .9], [6, .09, 1.1], [1, .03, 1.64], [7, .03, 1.64], [2, .1, .7], [8, .1, .8], [3, .08, .6], [9, .08, .5], [5, .12, .43], [11, .12, .57]]) at1[i] += a * wave(t, w, i); return at1; // breathing and shifting
  }
  // b: {p, v} of the satellite you are on, km and km/s. from: where a jump left you, {body, at, rest}, or your attitude to start with.
  function aboard(b, from) {
    let up = unit(b.p); const P = Array.isArray(from) ? {body: new Body(from, pair(FLOAT)), at: {r: mul(up, HOVER), u: none, sat: craft(none), face: unit(flatten(turn(from, [0, 0, 1]), up)), arm: {}}, rest: pair(FLOAT)} : from, {body, at} = P;
    Object.assign(at, {hold: [], grab: [], reach: false, bump: 0}); let t = at.t || 0; P.look = [0, 0]; P.jet = P.trim = P.push = none; P.left = Infinity; P.gas = at.numb = 0; P.back = at.held = false;
    P.hook = () => at.arm && add(turn(at.sat.q, add(clip(up, at.face), up, DEEP)), up, -DEEP); // where it is on the rail, from the deck's middle
    P.letGo = (v = .7) => { if (at.arm) at.u = add(at.u, unit(add(up, cross(up, at.face), .5)), v); at.arm = null; at.held = P.back = false; at.numb = .6; }; // the hook springs open and shoves you off, m/s
    // Off the hook you have your small jets. P.push: which way to push, world axes, m/s²; P.ahead: the way to face then; P.back: fly to the rail and hook on again; P.left: what the tank still allows, P.gas: what you have used, m/s.
    P.to = (dt, b, sun) => { // dt s further, with the satellite now at b
      const next = unit(b.p); at.sat.boom = boomOf(b);
      if (at.arm || between(up, next) > 1e-3) { // you go round the Earth as it does, also while the clock skips ahead
        const x = cross(up, next), k = [...mul(unit(x), Math.sin(between(up, next) / 2)), Math.cos(between(up, next) / 2)], go = v => turn(k, v), {q} = at.sat;
        at.r = go(at.r); at.u = go(at.u); at.face = unit(flatten(go(at.face), next)); body.L = go(body.L); at.sat.w = go(at.sat.w); at.sat.q = [...go([q[0], q[1], q[2]]), q[3]];
        const [a, c] = [k, body.q]; body.q = [...add(add(mul([c[0], c[1], c[2]], a[3]), a, c[3]), cross(a, c)), a[3] * c[3] - dot(a, c)];
      }
      up = next;
      for (let left = dt; left > 1e-6;) {
        const h = Math.min(1 / HZ, left); left -= h; at.t = t += h; P.look = [-.05 + .05 * wave(t, .76), .24 * wave(t, .52)];
        if (at.held) { P.trim = P.jet = none; P.rest = hang(body, up, at, h, P.rest); if (at.arm && at.late >= SETTLE) { t = at.t = at.late; at.held = P.back = false; } }
        else if (at.arm) { P.rest = blend(P.rest, hover(body, up, at, t), 1 - Math.exp(-3 * h)); body.arms = 1; stand(body, up, at, h, P.rest, 1); }
        else {
          at.b = b; if (P.back) toRail(up, at); else if (len(P.push)) at.face = unit(flatten(P.ahead, up));
          const push = P.gas >= P.left ? none : P.back ? autopilot(up, at) : cap(P.push, TRIM), busy = P.back || len(push) > 0, near = P.back ? 1 - ramp(2, 5, len(add(at.goal, at.r, -1))) : 0, lean = busy ? .2 + (BOW - .2) * near : 0;
          P.jet = P.gas >= P.left ? none : mul(upright(body, add(mul(up, Math.cos(lean)), at.face, Math.sin(lean)), busy ? Math.max(-1.5, Math.min(1.5, 1.6 * offTo(body, up, at.face))) : 0), busy ? 1 : .1); // left alone, they only keep you from tumbling
          P.trim = back(body.q, push); P.gas += len(push) * h; at.numb -= h; if (P.back) P.look = gaze(body, at.r);
          P.rest = blend(P.rest, near ? blend(pair(GLIDE), reach(body, up, at.r, at.face), near) : pair(GLIDE), 1 - Math.exp(-(near ? 9 : 2) * h)); body.arms = 1 + 3 * near;
          if (glide(body, up, at, h, push, P.jet, P.rest, still12, sun) && P.back) caught(at);
        }
      }
      return P;
    };
    return P;
  }
  // The take-off, LEAD s long. The arm pulls you down until your boots are on the deck, its hook sliding round the rail as you turn to face the way
  // you will go; you crouch and lean that way, unhook, and straighten the legs hard. How fast you leave, which way, and tumbling how, is what comes of it.
  // Adrift there is nothing to push off from: there the small jets only turn you. P: see aboard; it stays as it is.
  const LEAD = 1.8, DOWN = 1.1, BEND = 1.4, SQUAT = .73; // s in all, s until you are down, s until the push; m your centre of mass is over the deck then, boots on it
  function takeOff(P, up, sight) {
    const body = Object.assign(new Body(P.body.q, P.body.j), {v: Float64Array.from(P.body.v), L: P.body.L}), hooked = !!P.at.arm, at = {...P.at, sat: {...P.at.sat}, hold: [], grab: [], reach: false}, {sat} = at, h = 1 / HZ, F = blank(), flat = add(sight, up, -dot(sight, up)), out = unit(flat);
    const trail = (p, by) => pair(p.map((x, i) => i === 3 ? x + by * len(flat) : x)), crouch = trail(CROUCH, .9), spring = trail(SPRING, .4); // legs behind you, so that they push you that way
    let rest = [...P.rest], gone = 0;
    for (let n = 0; n * h < 2.4 && !gone; n++) {
      const t = n * h, off = len(flat) > .1 ? offTo(body, up, out) : 0, push = hooked && t > BEND, k = 1 - Math.exp(-9 * h), z = unit(flatten(turn(body.q, [0, 0, 1]), up)); let touch;
      if (hooked && !push) at.face = z;
      record(F, body, at.r, [P.look[0] * (1 - ramp(0, .5, t)), P.look[1] * (1 - ramp(0, .5, t)) + Math.max(-.9, Math.min(.9, off)) * ramp(0, .5, t)], none, [none, none], sat); F.hook[n] = hooked && !push ? clip(up, z) : null;
      const along = unit(add(up, flat, (hooked && !push ? .15 : 1) * ramp(0, BEND, t))), to = t => add(mul(up, HOVER + (SQUAT - HOVER) * ramp(0, DOWN, t)), flat, .42 * ramp(.4 * DOWN, BEND, t)), round = Math.sign(off) * Math.min(7, 9 * Math.abs(off), Math.sqrt(16 * Math.abs(off)));
      if (!hooked) { // P.at.r is all it knows of where you are
        rest = blend(rest, pair(STREAM), k); const hit = bounce(body, up, at, h, null); at.r = add(at.r, at.u, h); body.step(h, hit.force, add(hit.torque, upright(body, along, round)), rest, still12, 1, hit.press); if (t > LEAD - 1.5 * h) gone = n + 1; continue;
      }
      at.loose = !push && Math.abs(off) > .12; const down = ramp(0, DOWN, t); rest = blend(rest, push ? spring : blend(pair(FLOAT), crouch, ramp(0, .8 * DOWN, t)), 1 - Math.exp(-(push ? 40 : 14) * h));
      at.arm = push ? null : {to: to(t), v: mul(add(to(t + h), to(t), -1), 1 / h), along, round, k: 190 + 7000 * down, c: 190 + 1800 * down, stiff: .3 + .7 * down};
      for (let i = 0; i < 2; i++) touch = stand(body, up, at, h / 2, rest, push ? 9 : 4, push ? upright(body, along) : none);
      if (push && !touch) gone = n + 1;
    }
    const all = Math.round(LEAD * HZ), wait = Math.max(0, all - F.n); for (const k in F) if (Array.isArray(F[k])) F[k] = [...Array(wait).fill(F[k][0]), ...F[k]].slice(-all); // stay a moment first, to fill LEAD
    F.n = F.q.length; F.left = F.n - 1; F.r[F.left] = at.r; return {body, F, r: at.r, u: at.u, sat}; // left: the last sample on the deck
  }
  const blank = () => ({rate: HZ, n: 0, q: [], j: [], c: [], r: [], look: [], jet: [], noz: [], tilt: [], trim: [], hook: []}), none = [0, 0, 0];
  function record(F, body, r = none, look = [0, 0], jet = none, noz = [none, none], sat = null, trim = none) { F.n++; F.q.push(body.q); F.j.push([...body.j]); F.c.push(turn(body.q, body.c)); F.r.push(r); F.look.push(look); F.jet.push(jet); F.noz.push(noz); F.tilt.push(sat ? sat.q : [0, 0, 0, 1]); F.trim.push(trim); F.hook.push(null); }

  // ---- The last metres ----
  // What you can bump into: the satellite's body and its two wings, as boxes [middle along the boom, middle over the deck, half its size
  // along the boom, across, and through], m, as eva.js draws them. The wings turn about the boom to face the Sun.
  const HULL = [[0, -.49, 1.145, .87, .49], [5.66, -.285, 4.03, .93, .05], [-5.66, -.285, 4.03, .93, .05]], BALLS = [[[0, 1.22, -.12], .36], [[0, 1.685, .03], .25]]; // you: trunk with its pack, and helmet; then the soles and hands
  // One step's forces, as you bounce off it: {force, torque (about your centre of mass)} on the trunk, press on the tips, body axes.
  function bounce(body, up, at, h, sun) {
    let sum = none, torque = none, twist = none; const {sat} = at, root = mul(up, DEEP), w = [body.v[0], body.v[1], body.v[2]], press = body.tips.map(() => none);
    if (len(at.r) < 13) [...BALLS.map(([p, size]) => ({r: p, size, k: 6e4, c: 2000})), ...body.tips.map((t, n) => ({r: t.r, size: .05, k: 12e3, c: 300, n}))].forEach(b => {
      const arm = add(b.r, body.c, -1), from = add(add(at.r, turn(body.q, arm)), root), p = add(back(sat.q, from), root, -1), v = add(add(at.u, turn(body.q, cross(w, arm))), cross(sat.w, from), -1);
      HULL.forEach(([x, y, ...half], wing) => {
        const face = wing && sun ? unit(flatten(sun, sat.boom)) : up, axes = [sat.boom, cross(sat.boom, face), face], d = add(add(p, sat.boom, -x), up, -y), at3 = axes.map(a => dot(d, a)), gap = at3.map((q, i) => Math.abs(q) - half[i]);
        let deep, out = axes.reduce((o, a, i) => add(o, a, gap[i] > 0 ? Math.sign(at3[i]) * gap[i] : 0), none); const far = len(out);
        if (far > 0) { if (far >= b.size) return; deep = b.size - far; out = mul(out, 1 / far); } else { const i = gap.indexOf(Math.max(...gap)); deep = b.size - gap[i]; out = mul(axes[i], Math.sign(at3[i]) || 1); }
        out = turn(sat.q, out); const speed = dot(v, out), push = Math.max(0, b.k * deep - b.c * speed), f = add(mul(out, push), cap(mul(add(v, out, -speed), -b.c / 4), .3 * push));
        sum = add(sum, f); twist = add(twist, cross(from, f), -1); at.bump = Math.max(at.bump, -speed);
        if (b.n === undefined) torque = add(torque, cross(arm, back(body.q, f))); else press[b.n] = add(press[b.n], back(body.q, f));
      });
    });
    at.u = add(at.u, sum, h * (1 / MASS + 1 / CRAFT)); rock(sat, twist, h);
    return {force: add(back(body.q, sum), press.reduce((s, f) => add(s, f), none), -1), torque, press};
  }
  // Beside a satellite, off its hook: toRail says where its rail is, glide is one step on the small jets, and once your hands are at the rail, hang holds on, and hooks on.
  // at: as in stand, and b: the satellite's orbit, goal: where to be to catch the rail, numb: s until the hands work again, held: they have it, late: since when, s.
  function toRail(up, at) { // returns what turns a point beside a level satellite into where it is now, as it may have been knocked askew
    const flat = flatten(at.r, up), now = p => add(turn(at.sat.q, add(p, up, DEEP)), up, -DEEP); at.face = unit(len(flat) > 1.6 && !at.held ? mul(flat, -1) : flatten(at.face, up)); at.goal = now(catchFrom(up, at.face)); at.rail = now(add(mul(at.face, RAIL[0]), up, RAIL[1])); return now;
  }
  const gaze = (body, r) => { const eye = back(body.q, unit(mul(r, -1))); return [Math.max(-.85, Math.min(.6, -Math.atan2(eye[1], Math.hypot(eye[0], eye[2])))), Math.max(-.9, Math.min(.9, Math.atan2(eye[0], Math.abs(eye[2]))))]; }; // the head turns to the satellite
  function glide(body, up, at, h, push, jet, rest, drive, sun) { // returns whether a hand is at the rail
    const hit = bounce(body, up, at, h, sun), tide = mul(add(gravity(add(at.b.p, at.r, 1e-3)), gravity(at.b.p), -1), 1000);
    const gas = wash(MASS * len(push), push, add(mul(at.r, -1), up, -DEEP), CANT); // it drifts off, if you blow at it
    at.u = add(add(at.u, add(push, tide), h), gas, -h / CRAFT); at.r = add(at.r, at.u, h);
    body.step(h, add(mul(back(body.q, push), MASS), hit.force), add(jet, hit.torque), rest, drive, 1, hit.press);
    const root = mul(up, DEEP); return at.numb <= 0 && body.hands.some(t => { const p = add(back(at.sat.q, add(add(at.r, turn(body.q, add(t.r, body.c, -1))), root)), root, -1); return len(add(add(mul(unit(flatten(p, up)), RAIL[0]), up, RAIL[1]), p, -1)) < .22; });
  }
  const caught = at => Object.assign(at, {held: true, hold: [], grab: [], gripTime: [], leadHand: null, reach: true, arm: null, late: 0, wait: 0, impact: [...at.u]});
  // Hands on the rail: the arms take up the speed that is left. Once they have, the hook goes on, its arm swings you upright, and you let go and float. Returns the posture.
  function hang(body, up, at, h, rest) {
    const {late} = at;
    at.hookTarget = clip(up, at.face);
    at.extension = ramp(.34, CLIP, late);
    at.release = ramp(CLIP + .08, RISE, late);
    at.recovery = ramp(RISE, SETTLE, late);
    if (!at.arm && late >= CLIP && len(at.u) < .6 && (at.grab[4] || at.grab[5])) at.arm = {};
    if (at.arm || late < CLIP) at.late += h; else at.wait += h;
    if (late > RISE) { at.reach = false; body.arms = 1; }
    const pose = hover(body, up, at, late);
    if (late < CLIP || at.wait && late < CLIP + h) at.arm = null;
    else {
      // Load the tether progressively. Resist residual drift before
      // applying its full righting torque around the waist.
      const taut = ramp(CLIP, RISE + .18, late);
      at.arm.k *= taut;
      at.arm.stiff *= .12 + .88 * taut;
      at.arm.c *= .38 + .62 * taut;
    }
    rest = blend(rest, at.reach ? reach(body, up, at.r, at.face, at.grab) : pose, 1 - Math.exp(-(at.reach ? 12 : 5) * h));
    for (let k = 0; k < 2; k++) stand(body, up, at, h / 2, rest, 1.6);
    if (!at.arm && !at.grab[4] && !at.grab[5] && (at.numb > 0 || at.wait > 1)) { at.held = false; at.numb = Math.max(at.numb, .6); } // you came in too fast to hold on: off again, with a moment before the hands try once more
    return rest;
  }
  // Where your centre of mass is, from the deck's middle, when your hands reach the far side of the ring as you come in facing `face`.
  function catchFrom(up, face) {
    const y = add(mul(up, Math.cos(BOW)), face, Math.sin(BOW)), z = cross(cross(up, face), y); return add(add(mul(face, RAIL[0]), up, RAIL[1] + .08), add(mul(y, HANDS[1]), z, HANDS[2]), -1);
  }
  // The autopilot, from wherever you are: out from under the satellite, up, then down a slope to the rail, ever slower.
  function autopilot(up, at) { return cap(mul(add(route(up, at), at.u, -1), 4), TRIM); }
  function route(up, at) { // how fast to go which way, m/s
    const miss = add(at.goal, at.r, -1), flat = flatten(miss, up), far = len(flat), rise = -dot(miss, up), lane = cross(up, at.sat.boom), aside = dot(at.r, lane), high = .6 * Math.min(far, 16) - rise; let want; // high: how far under the slope you are; it starts 16 m out
    if (rise < -.7 && far < 13) want = Math.abs(aside) < 3.5 ? mul(lane, 2.5 * (Math.sign(aside) || 1)) : mul(up, 2.5); // clear of the wings before you climb
    else {
      const speed = Math.min(len(miss) > GATE + 5 ? 12 : CLOSE, Math.sqrt(DRIFT * DRIFT + 3.2 * Math.max(0, len(miss) - .5))), ready = Math.max(0, 1 - Math.max(0, high - 1) / (far > 20 ? 20 : 2)); // not ahead while well under the slope
      want = add(mul(unit(flat), Math.min(4 * far, .857 * speed) * ready), up, Math.max(-speed, Math.min(far > 20 ? 8 : 3, (far > .3 && far < 16 ? -.514 * speed * ready : 0) + 2 * high)));
    }
    return want;
  }

  // ---- The flyer: steers that body through the trip S, in shown time ----
  // Worked out as it is shown, a few steps a frame: to(t) brings the samples up to t seconds after leaving the deck.
  // What the jetpack can do is invented; how the body answers is not.
  const JET = 150, SWIVEL = .22, TURN_MAX = 4.5, HZ = 120; // N·m a small jet pair gives, rad a nozzle swivels, rad/s you are turned at, steps/s
  const swing = (v, from, to) => { const x = cross(from, to), a = Math.atan2(len(x), dot(from, to)); return a < 1e-6 ? v : turn([...mul(unit(x), Math.sin(a / 2)), Math.cos(a / 2)], v); }; // v, turned as from is to come to
  const blend = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k), ramp = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const flatten = (a, u) => add(a, u, -dot(a, u));
  function fly(S, {body, F, sat}, seed) { // F: the samples so far, from LEAD s before
    const h = 1 / HZ, q = body.q;
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
    const from = NOZZLES.map(([, y, z]) => [0, y, z]), mounts = [STREAM, BRACE].map((p, k) => unit(add(new Body(q, [...p, ...p]).c, from[k], -1))); // the way each pair pushes at rest: through the centre of mass
    let rev = 0, mount = mounts[0], NOZZLE = NOZZLES[0]; const line = k => unit(add(body.c, from[k], -1)); // rev: the pair in use, 1 if the front one
    let i = 0, aim = [0, 0], twist = 0, rough = [0, 0, 0], way = S.way[0], swerve = [0, 0, 0], look = [0, 0], rest = [...body.j], drive = Array(12).fill(0), jet = [0, 0, 0], at = null;
    let push = 0, force = none, tail = null, off0 = 0, swung = null, pointing = true; // push: the engine's, m/s²; tail: how fast each nozzle dies away once it is cut, s; off0: when that was; swung: the way they push you, body axes, while they swivel freely; pointing: you point head first, whichever way they push
    S.nose = () => turn(body.q, pointing ? [0, 1, 0] : unit(push > .5 && len(force) > 1 ? force : line(rev))); // the way you point the engine
    // The torque, body axes, that turns you until ub (body axes) points along goal and your left side along side, and how far off you are, rad.
    const turnTo = (ub, goal, side) => {
      const x = turn(body.q, [1, 0, 0]), y = turn(body.q, ub), now = [x, y, cross(x, y)], want = [side, goal, cross(side, goal)], sin = want.reduce((s, g, k) => add(s, cross(now[k], g), .5), [0, 0, 0]);
      const off = Math.atan2(len(sin), (want.reduce((s, g, k) => s + dot(now[k], g), 0) - 1) / 2), axis = back(body.q, len(sin) > 1e-3 ? unit(sin) : off > 1 ? x : [0, 0, 0]);
      const M = body.M, w = [body.v[0], body.v[1], body.v[2]], I = u => [0, 1, 2].map(k => M[k][0] * u[0] + M[k][1] * u[1] + M[k][2] * u[2]);
      const about = Math.max(8, dot(axis, I(axis))), rate = Math.min(TURN_MAX, Math.sqrt(1.5 * JET / about * off), 5 * off);
      return {off, w, need: I(cap(mul(add(mul(axis, rate), w, -1), 9), 14))};
    };
    const flex = (need, k) => { const M = body.M; for (let i = 0; i < 12; i++) { const H = [M[0][3 + i], M[1][3 + i], M[2][3 + i]]; drive[i] = Math.max(-1, Math.min(1, -.16 * dot(H, need) / (.4 + len(H)))) * STIFF[i % 6] * k; } }; // the limbs swing the other way to throw the body round
    // The last metres, from GATE to standing on the deck: not worked out ahead, as you may be aiming.
    const pilot = F.pilot = {x: 0, y: 0, dx: 0, dy: 0, right: null, top: null, sun: null}; // your aim: see track; sun: which way it is, world axes
    function arrive(t) {
      if (!at) at = F.at = {r: mul(S.b.at(-1), -1), u: S.slip, b: {...S.end.b}, sat: craft(boomOf(S.end.b)), hold: [], grab: [], reach: true, arm: null, held: false, late: 0, wait: 0, numb: 0, gas: 0, bump: 0, face: S.in, ahead: unit(S.slip), goal: none};
      fall(at.b, h); const up = unit(at.b.p); at.sat.boom = boomOf(at.b); const now = toRail(up, at);
      const gap = len(add(at.goal, at.r, -1)); at.numb -= h;
      if (!at.held) {
        const lead = S.C && gap > 2.5, want = lead ? route(up, at) : none; if (lead) { S.goal = unit(add(at.goal, at.r, -1)); track(S.C, S.goal, h, pilot, gap, .4, rnd); }
        // Station keeping uses the same limited, metered jets as normal final approach.
        const stopRelative = S.match || (lead && !S.C.inside);
        let push = S.out ? none : stopRelative ? cap(mul(at.u, -2), TRIM) : lead ? cap(mul(add(want, at.u, -1), 4), TRIM) : autopilot(up, at); const near = 1 - ramp(2, 5, gap), pitch = .2 + (BOW - .2) * near, left = (S.fuel - S.dv.at(-1)) * 1000 / GAS - at.gas, use = len(push) * h;
        if (use > 0 && use >= left) { push = mul(push, Math.max(0, left) / use); at.gas += Math.max(0, left); S.out = true; } else at.gas += use; // the last of it: from here you only drift, and can still catch the rail if you come by it
        const {need, off, w} = turnTo([0, 1, 0], add(mul(up, Math.cos(pitch)), at.face, Math.sin(pitch)), cross(up, at.face)), stop = ramp(1.2, 3, len(w)), ease = 1 - Math.exp(-9 * h);
        jet = S.out ? none : need.map(a => Math.max(-JET, Math.min(JET, a))); look = blend(look, gaze(body, at.r), 1 - Math.exp(-7 * h));
        record(F, body, at.r, look, jet, [none, none], at.sat, back(body.q, push));
        rest = blend(rest, blend(pair(blend(GLIDE, OPEN, stop)), reach(body, up, at.r, at.face), near), ease); body.arms = 1 + 3 * near; flex(need, .5 * (1 - near) * ramp(.1, .5, off));
        if (glide(body, up, at, h, push, jet, rest, drive, pilot.sun)) Object.assign(caught(at), {caught: t, speed: len(at.u)});
        else if (S.out && gap > 80 || S.C && gap > 200) { S.adrift = {dv: S.out ? S.fuel : S.dv.at(-1) + at.gas * GAS / 1000, me: {p: add(at.b.p, at.r, 1e-3), v: add(at.b.v, at.u, 1e-3)}, b: {p: at.b.p, v: at.b.v}, s: t + h - S.wall.at(-1)}; at = F.at = null; S.step(); } // out of its reach: back to the trip, which has no end now
        return;
      }
      look = blend(look, none, 1 - Math.exp(-4 * h)); const {late} = at;
      record(F, body, at.r, look, none, [none, none], at.sat); rest = hang(body, up, at, h, rest); if (at.arm) F.hook[F.n - 1] = now(clip(up, at.face));
      if (at.arm && late >= SETTLE) { S.over = t + h; at.t = late; S.aboard = () => aboard(at.b, {body, at, rest}); } // you hang on the hook: the jump is over
    }
    let n = 0; F.to = until => { for (; n * h <= until + 2 * h && !S.over && !S.fell; n++) {
      const t = n * h; if (S.C && !S.landed && !S.out && S.goal) track(S.C, S.goal, h, pilot, 1000 * len(add(S.now.b.p, S.now.me.p, -1)), push > .5 ? 1 : .3, rnd);
      while (!S.landed && !S.fell && S.wall.at(-1) <= t + h) S.step();
      if (S.landed && t >= S.wall.at(-1)) { arrive(t); continue; }
      while (i < S.n - 2 && S.wall[i + 1] < t) i++;
      const phase = S.phase[i + 1], here = unit(S.p[i]), was = push, x = turn(body.q, [1, 0, 0]);
      const wide = Math.acos(Math.max(-1, Math.min(1, dot(way, S.way[i])))), pivot = cross(way, S.way[i]), hinge = unit(len(pivot) > .05 ? pivot : flatten(x, way)), part = wide * (1 - Math.exp(-7 * h)), to = unit(add(mul(way, Math.cos(part)), cross(hinge, way), Math.sin(part))); swerve = blend(swerve, mul(add(to, way, -1), 1 / h), 1 - Math.exp(-6 * h)); way = to;
      // Where to point: the line from the nozzles through the centre of mass along the push that is needed. You fly head first all the way, and lean
      // back to brake with the front pair. If you aim, you point the way you aim, also with the engine off. Banked into turns, as a bird or an aircraft is.
      const brake = phase === 3 || phase === 4, beside = phase === 5; pointing = phase < 2; const mine = S.C && S.C.hold;
      let goal = beside ? add(mul(here, Math.cos(.2)), S.in, Math.sin(.2)) : brake ? (phase === 4 && S.aim || mul(mine || way, -1)) : phase === 1 && mine && S.aim || phase === 2 && mine || way; // phase 3, 4: the push, so away from where you go
      push = len(S.push[i + 1]);
      if (push < .5 && !tail) { const lead = k => dot(turn(body.q, line(k)), goal); rev = brake && lead(1) > lead(0) + (rev ? -.4 : .4) ? 1 : 0; mount = mounts[rev]; NOZZLE = NOZZLES[rev]; } // the pair that needs the least turning
      const ub = phase < 3 ? [0, 1, 0] : line(rev), y = turn(body.q, ub), head = brake && rev ? mul(goal, -1) : goal;
      const far = Math.acos(Math.max(-1, Math.min(1, dot(y, goal)))), above = add(here, cap(swerve, 2.2), brake ? .4 : .8);
      if (far > 2.2) { let k = flatten(here, goal); if (len(k) < .15) k = flatten(turn(body.q, [0, 0, 1]), goal); goal = unit(k); } // the long way round goes by way of upright
      let side = flatten(beside ? cross(head, S.in) : cross(above, head), goal); if (len(side) < .1) side = flatten(x, goal);
      let {need, off, w} = turnTo(ub, goal, unit(side)); // torque wanted, N·m
      const free = phase === 6; if (free) need = none;

      // The engine. Its push misses the centre of mass whenever a limb moves, and never burns quite evenly: the nozzles swivel to make up for both.
      force = [0, 0, 0]; let got = [0, 0, 0]; const noz = [[0, 0, 0], [0, 0, 0]];
      if (push > .5 && pointing) { // speeding up: both pairs swivel to push the way the trip needs, through the centre of mass, while you point at the satellite; pushing unevenly they help to turn you
        const N = MASS * push; swung = back(body.q, unit(S.push[i + 1])); rough = rough.map(r => r * Math.exp(-3 * h) + rnd() * .055 * Math.sqrt(6 * h));
        got = add(need.map(a => Math.max(-.06 * N, Math.min(.06 * N, a))), rough, .1 * N);
        for (const s of [0, 1]) { const f = mul(unit(add(swung, rough)), N / 2 * (1 + (s ? 1 : -1) * rough[2])); force = add(force, f); noz[s] = mul(f, 2 / MASS); }
      } else if (push > .5) {
        swung = null; const N = MASS * push, arm = add([0, NOZZLE[1], NOZZLE[2]], body.c, -1), e2 = cross([1, 0, 0], mount), T = [cross(arm, [1, 0, 0]), cross(arm, e2), mul(mount, -NOZZLE[0])], miss = add(mul(need, 1 / N), cross(arm, mount), -1);
        const set = solve3([0, 1, 2].map(k => T.map(col => col[k])), miss).map(a => Math.max(-SWIVEL, Math.min(SWIVEL, a))), lag = 1 - Math.exp(-h / .04);
        aim = [aim[0] + (set[0] - aim[0]) * lag, aim[1] + (set[1] - aim[1]) * lag]; twist += (set[2] - twist) * lag;
        rough = rough.map(r => r * Math.exp(-3 * h) + rnd() * .055 * Math.sqrt(6 * h)); // uneven burning, a few per cent
        for (const s of [0, 1]) {
          const sg = s ? 1 : -1, d = unit(add(add(mount, [1, 0, 0], aim[0] + rough[0]), e2, aim[1] + rough[1] + sg * twist)), f = mul(d, N / 2 * (1 + sg * rough[2]));
          force = add(force, f); got = add(got, cross(add([sg * NOZZLE[0], NOZZLE[1], NOZZLE[2]], body.c, -1), f)); noz[s] = mul(rev ? add(d, [-sg * Math.tan(splay(len(S.b[i]))), 0, 0]) : d, push); // splayed, what each pushes sideways the other takes back
        }
      } else { // cut: the two nozzles never die away quite alike, and the last gasp of one of them sets you turning
        if (was > .5) { tail = [.06 + .08 * rnd(), .06 + .08 * rnd()].map(T => [T, was]); off0 = t; }
        if (tail) for (const s of [0, 1]) { const sg = s ? 1 : -1, f = mul(swung || mount, MASS / 2 * tail[s][1] * Math.exp((off0 - t) / tail[s][0])); force = add(force, f); if (!swung) got = add(got, cross(add([sg * NOZZLE[0], NOZZLE[1], NOZZLE[2]], body.c, -1), f)); noz[s] = mul(f, 2 / MASS); }
        if (tail && t - off0 > .5) tail = null; aim = aim.map(a => a * Math.exp(-h / .1)); twist *= Math.exp(-h / .1);
      }
      // Small jets give what they can of the rest.
      jet = (free ? need : tail ? need : add(need, got, -1)).map(a => phase === 6 ? 0 : Math.max(-JET, Math.min(JET, a))); // with an empty tank only your limbs can turn you
      flex(need, .7 * ramp(.1, .5, off)); // but not for the last few degrees, or the legs swing on and on
      // Posture: tuck to turn far and fast, open out to stop the turn, stream under power, brace to brake.
      const fast = ramp(.9, 1.7, off), stop = ramp(1.2, 3, len(w)) * (1 - fast), base = phase === 0 ? STREAM : phase === 1 ? STREAM : phase === 2 || phase === 6 || beside ? GLIDE : BRACE;
      const pose = free ? GLIDE : blend(blend(base, OPEN, stop * (phase === 1 ? .4 : 1)), TUCK, fast * (phase < 2 ? .45 : 1)), both = [...pose, ...pose];
      rest = blend(rest, both, 1 - Math.exp(-9 * h));
      // The head looks where you are going, and at the satellite once you are getting there.
      const eye = back(body.q, brake || beside ? unit(S.b[i]) : way), k = 1 - Math.exp(-7 * h), lift = -Math.atan2(eye[1], Math.hypot(eye[0], eye[2])), yaw = Math.abs(eye[0]) + Math.abs(eye[2]) > .3 ? Math.atan2(eye[0], Math.abs(eye[2])) : 0;
      look = [look[0] + (Math.max(-.85, Math.min(.6, lift)) - look[0]) * k, look[1] + (Math.max(-.9, Math.min(.9, yaw)) - look[1]) * k];
      if (phase === 6) for (const o of [F, S]) for (const k in o) if (Array.isArray(o[k]) && o[k].length > 1500 + F.left) o[k][o[k].length - 1500] = null; // it may go on for hours
      rock(sat, none, h); record(F, body, none, look, jet, noz, sat, phase > 0 && phase < 4 ? none : back(body.q, S.trim[i + 1]));
      const firm = brake && push > .5, load = pointing ? push / 3 : 0; body.arms = firm ? 3 : 1 + load; body.step(h, force, add(got, jet), rest, drive, firm ? 6 : 1 + load); // braced, or the braking would fold your legs up past your head, and a push from the side fling them out
    } return F; };
    return F.to(0);
  }

  // ---- The trip ----
  // a, b: {p, v} of the satellite you leave and the one you jump to, at the push; P: how you float there (aboard), or your attitude, body to world; fuel:
  // km/s in the tank. Once that is used up nothing pushes you any more (S.out). S.need: what this very flight takes; S.short: the tank will not do, even with a perfect aim. hold: which way you aim, world axes, if you are to aim, all the way (track); without it the autopilot flies. Returns null if gravity leaves no way.
  const HANDS = (b => add(mul(add(b.hands[0].r, b.hands[1].r), .5), b.c, -1))(new Body([0, 0, 0, 1], [...REACH, ...REACH])); // from the centre of mass, reaching
  // Let the loaded arms arrest the drift before the waist restraint takes over.
  const TRIM = 3, CM = new Body([0, 0, 0, 1]).c, SETTLE = 3.15, CLIP = .77, RISE = 1.35;
  const boomOf = b => { const up = unit(b.p), x = unit(cross(up, b.v)); return add(mul(x, Math.cos(.29)), cross(up, x), Math.sin(.29)); }; // eva.js draws every satellite .29 rad round from the way it flies
  function simulateHop(a, b, P, fuel, hold = null, loose = false) { // loose: you leap the way you hold, not toward b
    const T = plan(a, b, fuel) || plan(a, b, Infinity); if (!T) return null;
    const up0 = unit(a.p), see = add(b.p, a.p, -1), off = takeOff(Array.isArray(P) ? aboard(a, P).to(1e-3, a) : P, up0, loose ? unit(hold) : unit(see)), me = {p: add(a.p, off.r, 1e-3), v: add(a.v, off.u, 1e-3 * CRAFT / (MASS + CRAFT))}; // me: your centre of mass
    a = {p: a.p, v: add(a.v, off.u, -1e-3 * MASS / (MASS + CRAFT))}; // it goes the other way
    // First with a perfect aim, to know that you get there and how long that is to be shown; then as you fly it, a step at a time.
    // The crossing is shown in 8.5 to 15 s, by how long it takes, if nothing holds you up: what does not fit comes off the time-lapse, never off what is shown in real time.
    const dry = {}, all = trip(dry, a, b, me, T, 1); while (!all.next().done); const from = dry.wall[dry.phase.indexOf(1)], till = dry.wall[dry.phase.indexOf(5)];
    const squeeze = 1 - Math.max(0, Math.min(.8, (dry.wall.at(-1) - Math.min(15, 8 + T / 100)) / (till - from))), S = {fuel, out: false, loose, C: hold && aimFrom(unit(see), hold, 1000 * len(see))}, live = trip(S, a, b, me, T, hold ? 1 : squeeze); dry.wall = dry.wall.map(x => x - (1 - squeeze) * Math.max(0, Math.min(x, till) - from));
    S.plan = dry; S.need = dry.dv.at(-1) + APPROACH; S.short = S.need > fuel; S.path = n => path(S, n); S.leave = len(off.u); S.step = () => live.next(); S.step(); S.body = fly(S, off, 1 + Math.floor(Math.abs(S.b[0][0]) + Math.abs(S.b[0][1])) % 1e6);
    return S;
  }
  // ---- Aiming ----
  // C: {ring, hold: where the satellite is and the way you aim, tol: the circle's radius, off: how far off you are, rad, inside, kept, asked: s inside, of s in all}.
  // Inside the circle you are locked on: the suit works out the way there, how far to lead it and when to brake. Outside you are free: the engine
  // pushes the way you point while you hold it down (S.burn), else you coast. Lock on again and it finds a new way from wherever you are.
  const between = (a, b) => Math.atan2(len(cross(a, b)), dot(a, b)), about = (v, axis, a) => turn([...mul(axis, Math.sin(a / 2)), Math.cos(a / 2)], v);
  const circleAt = gap => Math.max(.06, Math.min(.18, .06 * (8e5 / gap) ** .1)); // rad, the circle's radius `gap` m away: it opens as you come closer, as being off by an angle matters less there
  const aimFrom = (ring, hold, gap) => ({ring, hold: unit(hold), rate: [0, 0], tol: circleAt(gap), off: between(ring, hold), inside: false, kept: 0, asked: 0});
  // h: s; x, y: which way you push, -1 to 1; dx, dy: how far you dragged, rad; down: you hold; right, top: of your screen, world axes; shove: how hard the engine shakes you, 0 to 1.
  function track(C, goal, h, pilot, gap, shove, rnd) {
    const k = between(C.ring, goal); // the satellite moves across your view: the circle goes with it, however far round, and takes your aim along if you are locked on
    if (k > 1e-5) { let axis = cross(C.ring, goal); if (len(axis) < 1e-3) axis = cross(C.ring, Math.abs(C.ring[1]) < .9 ? [0, 1, 0] : [1, 0, 0]); const by = Math.min(k, Math.min(1.2, 3 * k) * h); axis = unit(axis); C.ring = unit(about(C.ring, axis, by)); if (C.inside) C.hold = unit(about(C.hold, axis, by)); }
    const side = unit(cross(C.ring, Math.abs(C.ring[1]) < .9 ? [0, 1, 0] : [1, 0, 0])), up = cross(side, C.ring), {right, top} = pilot;
    C.rate = C.rate.map(v => v * Math.exp(-1.3 * h) + rnd() * (C.inside ? 0 : 2.9) * C.tol * shove * Math.sqrt(h)); // the engine burns unevenly and the jets are never quite even; the suit makes up for it while you are locked on
    const far = ramp(.15, .7, C.off), key = Math.max(3.2 * C.tol, Math.min(1.8, 1.8 * C.off)) * h, pull = 1 + 2.4 * far; let go = add(mul(side, C.rate[0] * h), up, C.rate[1] * h); if (right && top) go = add(add(go, right, pilot.x * key + pull * pilot.dx), top, pilot.y * key + pull * pilot.dy); C.rest = pilot.x || pilot.y || pilot.dx || pilot.dy ? 0 : (C.rest || 0) + h; 
    if (C.rest === 0) pilot.spot = null; else if (pilot.spot) { const k = between(C.hold, pilot.spot), axis = cross(C.hold, pilot.spot); if (k < .01 || len(axis) < 1e-6) pilot.spot = null; else C.hold = unit(about(C.hold, unit(axis), Math.min(k, 2.5 * h))); } // you pressed on a spot: turn there
    pilot.dx = pilot.dy = 0; // rest: s since you last steered
    C.hold = unit(add(C.hold, go));
    // The suit trims small pointing errors, and brings you back on the circle from close by (C.grip, rad). Not while you steer, so that you can always drag off it, nor while you hold once you are off: then you mean to go there.
    if (C.rest > .2 && !pilot.spot && (C.inside || !pilot.down)) {
      const delta = between(C.hold, C.ring);
      if (delta < (C.grip ?? .42)) C.hold = unit(add(C.hold, add(C.ring,C.hold,-1), 1-Math.exp(-9*h)));
    }
    C.off = between(C.ring, C.hold);
    C.tol = circleAt(Math.max(1, gap)); C.inside = C.off < C.tol * (C.inside ? 1.2 : 1); /* touching the rim does not cut the engine */ C.asked += h; if (C.inside) C.kept += h;
  }
  // Where the target will be, as you see it, if nothing pushes you from now on: n points from now until you were to meet, km. The last is where to go: it comes to you as you gain the speed.
  const path = (S, n) => pathOf(S.now.me, S.now.b, S.now.T - S.now.t, n);
  function pathOf(a, b, T, n = 32) { // a: you, b: it, {p, v}; T: s until then
    const go = Math.max(1, T), m = {...a}, c = {...b}, out = [add(c.p, m.p, -1)];
    for (let i = 1; i < n; i++) { fall(m, go / (n - 1)); fall(c, go / (n - 1)); out.push(add(c.p, m.p, -1)); }
    return out;
  }
  // One flight, a sample at a time. S.nose, if there is one: the way the engine pushes; without it, always the way it should.
  const FREE = 30; // m/s² the engine pushes when you fly it yourself
  const LIT = [.9, .75]; // cos of how far off the engine may point to light, and to stay lit
  function* trip(S, a, b, me, T, squeeze) {
    a = {...a}; b = {p: b.p, v: b.v}; me = {...me}; const up0 = unit(a.p), T0 = T, burn = Math.min(BURN, T / 5);
    let gate = above(coast(b, T), 2 + CM[1]);
    // Samples. push is what acted over the step that ends at the sample; way: where you are headed, a direction;
    // phase: 0 pushing off, 1 speeding up, 2 coasting, 3 turning round, 4 braking, 5 closing in beside it on the small jets, 6 out of fuel, adrift. Its last sample is GATE from the rail; the rest is arrive's. aim: the way the engine should push now, or soon; wait: it cannot, as you do not point that way.
    Object.assign(S, {T, n: 0, way: [], phase: [], t: [], wall: [], p: [], a: [], b: [], push: [], trim: [], dv: [], peak: 0, low: Infinity, blown: [0, 0], wait: false}); // blown: m/s your exhaust gives the satellite you leave and the one you reach
    const face = () => S.C && (S.loose || S.nose) ? S.C.hold : unit(add(b.p, me.p, -1)); // the way you leap and point until the coast: at the satellite, or where you aim
    let vg = mul(gain(me, gate, T), 1000), way = face(), lead = unit(vg), all = len(vg), phase = 0, level = 0; // vg: m/s still to gain; lead: the way to push for that, ahead of the satellite if it moves across your path; level: throttle, m/s²
    const lapse = Math.max(40, T / 3.3), RAMP = .25, ARRIVE = 0.42, CLOSING = 2 * (ASIDE - GATE) / (PASS + CLOSE); let t = 0, dv = 0, cmd = [0, 0, 0], next = 1, wall = 0, accel = [0, 0, 0], trim = [0, 0, 0], end = Infinity, left = 0, speed = 1, ran = 1; // ran: s of the trip per s shown
    level = Math.min(ENGINE, Math.max(3, len(vg) / burn));
    let aside = [0, 0, 0]; const beside = (s, far, v) => { const e = coast(b, s), up = unit(e.p), to = far > GATE ? S.to : unit(add(S.in, up, -.6)); return {p: add(add(e.p, add(catchFrom(up, S.in), aside), 1e-3), to, -1e-3 * far), v: add(e.v, to, 1e-3 * v)}; }; // in s seconds, `far` metres short of the rail and closing: straight in while you are fast, and at the gate on the slope the last metres take, over the wings
    const blast = (n, a) => { const to = mul(add(b.p, me.p, -1), 1000); return len(wash(MASS * a, n, to, phase === 4 ? splay(len(to)) : 0, unit(cross(unit(me.p), n)))); };
    let aim = 1 - 1e-9, strayed = false, free = false; const aimed = (want, to = null) => { // what the engine gives. to: the way to point meanwhile, as the nozzles swivel to push another way than you point; without it you must point where you push. Either way, pointing wrong turns the push as much. free: you fly it yourself now; strayed: you did, so the plan no longer holds
      const n = S.nose?.(), mine = S.C && n; S.aim = len(want) > .5 ? to || unit(want) : null; const u = !n || !S.aim ? n : to ? swing(unit(want), to, n) : n; aim = n && S.aim ? dot(n, S.aim) : 1 - 1e-9; S.wait = !!S.aim && !!n && (mine && !S.C.inside && !free || aim < LIT[len(last) > .5 ? 1 : 0] || phase === 1 && len(wash(MASS * len(want), u, mul(add(a.p, me.p, -1), 1000))) > CLEAR || (phase === 4 || strayed) && blast(u, len(want)) > CLEAR); // nor while it would blow at the satellite you leave, or at the one you reach
      if (mine && !S.burn && S.aim) S.wait = true; // your engine burns only while you hold
      return !n || len(want) < 1e-9 ? want : S.wait ? none : mul(u, len(want));
    };
    S.chase = (to, from = 0) => { // make for another satellite, {p, v} now: you fly on as you do, and its circle is the one to lock on to. from: the first sample still to be shown
      b = {p: to.p, v: to.v}; S.now.b = {...b}; strayed = S.strayed = true; phase = 1; S.C.inside = false;
      for (let k = from; k < S.n; k++) S.b[k] = mul(add(add(b.p, b.v, S.t[k] - t), S.p[k], -1), 1000);
      S.goal = S.C.ring = unit(S.b.at(-1));
    };
    // The shortest time, from `go` s up, in which the push guide asks for stays under `most` from start to end; so also the way back if you are past it.
    const soonest = (far, v, most, go) => { for (let k = 0; k < 150; k++, go *= 1.05) { const g = beside(go, far, v), e = coast(me, go), miss = mul(add(g.p, e.p, -1), 6000 / (go * go)), slip = mul(add(g.v, e.v, -1), 1000 / go); if (Math.max(len(add(miss, slip, -2)), len(add(mul(miss, -1), slip, 4))) < most) break; } return go; };
    let since = 0, shown = 0, last = none, late = false; // since: when you began to drift, in shown s; aim: cos of how far off the engine pushes: the further, the slower the time-lapse; shown: wall, squeezed; last: the push before this step; late: the engine had to wait
    for (;;) {
      if (S.out && phase !== 6) { phase = 6; end = Infinity; since = shown; S.aim = null; S.wait = false; S.fate = {...fate(me), t}; }
      const toA = mul(add(a.p, me.p, -1), 1000), toB = mul(add(b.p, me.p, -1), 1000), here = unit(me.p);
      const near = Math.min(len(toA), len(toB)), go = phase < 2 ? T - t : phase < 4 ? left / speed + speed / level / 2 : T - t;
      // Playback: real time beside a satellite, speeding up to a time-lapse once the engine is lit and slowing again, longer, so that you see the next one come.
      const quick = phase === 6 ? Math.max(1, Math.min(60, near / 40, 1 + 6 * (shown - since))) : phase === 0 ? Math.max(1, Math.min(4, near / 3)) : S.wait ? phase === 4 ? 1 : strayed ? Math.max(5, Math.min(40, near / 2000)) : 5 : Math.max(1, Math.min(free ? 20 : lapse, ran, .15 / (1 - aim), 1 + Math.max(0, go) / (phase < 4 ? RAMP : ARRIVE) + (phase < 4 ? 0 : Math.min(CLOSING, end - t) / 1.2)));
      const rate = S.C && phase > 0 && phase < 6 ? phase === 5 ? 1 : 1 + (quick - 1) / 2.2 : quick; // slower for you to aim, and in real time once you go round to its rail
      const step = phase === 0 || near < 60 ? .02 : Math.max(.02, Math.min(phase === 1 || phase === 4 ? .25 : 1, rate / 50, near < 2e3 ? .1 : 1));
      const h = phase === 4 ? Math.max(1e-6, Math.min(step, T - t)) : step; // braking ends on time
      if (S.n) { const dw = (t - S.t.at(-1)) / rate; wall += dw; shown += dw * (phase > 0 && phase < 5 ? squeeze : 1); }
      ran = S.wait ? 1 : quick + h / RAMP; // and in real time again as it lights
      S.n++; S.t.push(t); S.wall.push(shown); S.p.push(me.p); S.a.push(toA); S.b.push(toB); S.push.push(accel); S.trim.push(trim); S.dv.push(dv); S.way.push(way); S.phase.push(phase);
      S.now = {me: {p: me.p, v: me.v}, b: {p: b.p, v: b.v}, t, T}; S.peak = Math.max(S.peak, len(accel)); S.low = Math.min(S.low, len(me.p));
      if (t >= end || phase === 6 && len(toB) < GATE && len(add(me.v, b.v, -1)) < .03) { // or you happen to drift by it
        S.slip = mul(add(me.v, b.v, -1), 1000); S.end = {a, b}; S.landed = true; if (!S.body) return; yield;
        ({me, b} = S.adrift); a = coast(a, S.adrift.s); t += S.adrift.s; dv = S.adrift.dv; phase = 4; T = next = t; end = Infinity; late = true; cmd = none; S.landed = false; continue; // stepped again: you drifted off, dry or aiming badly
      }
      if (phase === 6 && len(me.p) < AIR) { S.fell = true; return; }
      yield;

      trim = [0, 0, 0]; last = accel; accel = [0, 0, 0]; let want = none;
      free = !!S.C && !!S.nose && !S.C.inside && !!S.burn && phase > 0 && phase < 5;
      if (free) { phase = 1; strayed = true; }
      else if (strayed && S.C.inside) { // locked on again: a new way from here, or if it is close, straight to it
        strayed = false; T = 1000 * len(add(b.p, me.p, -1)) > 3000 ? t + (plan(me, b, S.fuel - dv) || plan(me, b, Infinity) || timeFor(...add(b.p, me.p, -1), ...add(b.v, me.v, -1))) : t; next = t; end = Infinity;
        if (T > t) { gate = above(coast(b, T - t), 2 + CM[1]); vg = mul(gain(me, gate, T - t), 1000); lead = unit(vg); all = len(vg); level = Math.min(ENGINE, Math.max(3, all / Math.min(BURN, (T - t) / 5))); }
        else { phase = 4; late = true; cmd = none; const up = unit(b.p), flat = flatten(add(b.p, me.p, -1), up); S.to = unit(add(b.p, me.p, -1)); S.in = unit(len(flat) < 1e-4 ? flatten(b.v, up) : flat); }
      }
      S.strayed = strayed;
      if (phase === 0) { // jets help a weak push-off, then take you out of line, to where the exhaust will miss the satellite you leave
        way = face(); lead = S.loose ? way : unit(vg); const high = -dot(toA, up0) - CM[1]; let out = add(unit(mul(toA, -1)), way, .5 * ramp(1.5, 3.5, len(toA)) * ramp(-.4, 0, dot(way, up0)) * (1 - ramp(.5, 1, dot(way, up0)))); /* a little toward the one you jump to, once you are over the deck: more would blow at the one you leave */ if (len(flatten(out, lead)) < .5 * len(out)) out = flatten(cross(up0, boomOf(a)), lead); // straight away from it, so that the splayed jets blow past it, or to one side
        trim = high < 1.3 && len(toA) < 6 ? mul(up0, Math.max(0, Math.min(TRIM, 3 * (1.4 - 1000 * dot(add(me.v, a.v, -1), up0))))) : mul(unit(out), TRIM);
      }
      if (phase < 4) {
        if (t >= next || (phase === 1 && len(vg) < 3 * level)) { if (phase === 1 && T > T0) gate = above(coast(b, T - t), 2 + CM[1]); vg = mul(gain(me, gate, T - t), 1000); next = t + (phase < 2 ? .5 : len(vg) > .05 ? 1 : 5); }
        const slip = add(me.v, b.v, -1); speed = 1000 * len(slip); left = 1000 * len(add(above(b, 2 + CM[1]).p, me.p, -1));
        // Off the deck, clear of it (longer if the way out leads down past it), and it is clear of the exhaust.
        if (phase === 0 && t > .9 && (len(toA) > 12 || -dot(toA, up0) - CM[1] > 1.3 + 3 * Math.max(0, -dot(lead, up0))) && len(wash(MASS * level, lead, add(flatten(toA, lead), lead, -Math.sqrt(5) * len(flatten(toA, lead))))) < CLEAR) { phase = 1; ran = 1; } // clear at the worst moment, when it is √5 times as far behind you as off to the side; ran: you see the engine light in real time
        if (strayed) { way = S.C.hold; want = free ? mul(way, FREE) : none; }
        else if (phase === 1) { way = face(); // one burn, for all the speed there is to gain: toward where you will meet it, which is not where you see it now unless it keeps pace with you
          if (len(vg) > (S.C ? Math.max(level, .08 * all) : level)) lead = unit(vg); // near the end that swings about, and the small jets can do the rest
          const need = dot(vg, lead); if (need < .5) phase = 2; else want = mul(lead, Math.min(level, need / h));
        }
        if (phase >= 2) { // coast; small jets take out what the burn left; turn round in time to brake
          trim = cap(vg, TRIM); way = unit(slip); level = Math.min(.85 * ENGINE, Math.max(3, speed / burn));
          const ahead = left / speed - speed / level / 2; // s until the burn that stops you there
          if (ahead < 1.6 * lapse) phase = 3;
          if (phase === 3) { const flat = flatten(way, here); S.in = unit(len(flat) < .2 ? flatten(b.v, here) : flat); S.to = way; } // facing it as you come in: the way you are going
          if (ahead < h || t > T) { phase = 4; /* or you have missed it: stop, and back */ late = true; aside = add(mul(cross(here, S.in), 2.5 * Math.sin(toB[0])), here, Math.sin(toB[1])); } // navigation is only good to a few metres
        }
        accel = aimed(want, phase < 2 ? way : null); if (phase === 0 || phase === 3) S.aim = phase ? mul(way, -1) : way; if (strayed && !free) S.wait = true; if (S.wait || strayed) T += h; // get there later, rather than faster
        vg = add(vg, add(accel, trim), -h);
      }
      if (phase === 4) {
        const done = T - t < 1e-6, go = done || S.wait && left < 500 ? soonest(GATE, CLOSE, .8 * TRIM, CLOSING) : Infinity; // s the small jets need from here
        if (go < 20) { phase = 5; end = t + go; gate = beside(go, GATE, CLOSE); S.wait = false; }
        else if (late && !S.wait || done) { left = 1000 * len(add(b.p, me.p, -1)); if (left > 2 * ASIDE) S.to = unit(toB); /* straight at it, so that it stays where you look until you stop short of it */ speed = 1000 * len(add(me.v, b.v, -1)); const go = soonest(ASIDE, PASS, !Number.isFinite(end) ? 1.06 * level : left < 1e3 ? Math.max(6, speed / 3) : .97 * ENGINE, left > 1e3 ? 1.6 * left / speed : 2); late = false; T = t + go; end = T + CLOSING; gate = beside(go, ASIDE, PASS); next = t; } // on the way in, or back if you came past it
      }
      const togo = T - t;
      if (phase === 5) trim = cap(guide(me, gate, Math.max(.2, end - t)), TRIM); // the engine is off: small jets from here
      if (phase === 4) { // brake: the engine fires the way you are going
        if (t >= next && togo > .3) { if (late) gate = beside(togo, ASIDE, PASS); cmd = guide(me, gate, togo); next = t + Math.min(1, togo / 40); }
        accel = aimed(len(cmd) > TRIM ? cap(cmd, ENGINE) : none); if (S.wait) { late = true; T += h; end += h; left = 1000 * len(add(b.p, me.p, -1)); }
        else trim = cap(add(cmd, accel, -1), TRIM); // small jets make up for what it is off by
      }
      if (phase === 6) way = unit(toB);
      if (S.C) { S.goal = unit(toB); S.C.grip = strayed ? .15 : .42; if (S.nose && phase && !S.C.inside) trim = phase === 5 ? cap(mul(add(me.v, b.v, -1), -2000), TRIM) : none; } // the circle is on the satellite, all the way. Outside it the jets are off; right beside the satellite the small jets hold you still instead
      const cant = phase === 4 ? splay(len(toB)) : 0; let lost = len(accel) * (1 / Math.cos(cant) - 1); const use = (len(add(accel, trim)) + lost) * h / 1000; // lost: what splayed nozzles push against each other
      if (use > 0 && dv + use >= S.fuel) { const k = (S.fuel - dv) / use; accel = mul(accel, k); trim = mul(trim, k); lost *= k; S.out = true; } // the last of it
      const thrust = add(accel, trim); dv += (len(thrust) + lost) * h / 1000;
      const blow = to => mul(add(wash(MASS * len(accel), accel, to, cant, cant ? unit(cross(here, accel)) : null), wash(MASS * len(trim), trim, to, CANT)), 1e-3 / CRAFT), da = blow(toA), db = blow(toB); // your exhaust pushes them
      S.blown[0] += 1000 * len(da) * h; S.blown[1] += 1000 * len(db) * h;
      fall(me, h, mul(thrust, 1e-3)); fall(a, h, da); fall(b, h, db); t += h;
    }
  }

  // Where an orbit takes you if nothing ever pushes you again: its lowest and highest point in the next three hours, km up, and in how many s you are in the air, if you get there.
  const AIR = 6371 + 100;
  function fate(me) {
    const b = {p: me.p, v: me.v}; let low = Infinity, high = 0;
    for (let t = 0; t < 10800; t += 20) { const r = len(b.p); low = Math.min(low, r - 6371); high = Math.max(high, r - 6371); if (r < AIR) return {low, high, fall: t}; fall(b, 20); }
    return {low, high, fall: 0};
  }

  // ---- Debris ----
  // Close passes: when does a piece of junk come within `within` km of one of the targets? state(i, ms): {p, v} of object i then, or null.
  // At each minute a pair is taken to move in a straight line for 45 s either way, which close to each other they do within 1 km; the few that then come
  // near are worked out exactly. Yields often, so that a frame can stop there; seen: junk's states by minute, kept for the next search.
  function* findPasses(targets, junk, state, from, minutes, within, out, seen = new Map()) {
    const M = 6e4, first = Math.floor(from / M), near = (within + 3) ** 2, far = (within + 45 * 16) ** 2; for (const k of seen.keys()) if (k < first) seen.delete(k);
    for (let m = first; m <= first + minutes; m++) {
      let J = seen.get(m);
      if (!J) { J = new Float32Array(junk.length * 6).fill(NaN); for (let n = 0; n < junk.length; n++) { const s = state(junk[n], m * M); if (s) { J.set(s.p, n * 6); J.set(s.v, n * 6 + 3); } if (n % 100 === 99) yield; } seen.set(m, J); }
      for (const target of targets) {
        const s = state(target, m * M); if (!s) continue; const [x, y, z] = s.p, [u, v, w] = s.v;
        for (let n = 0, k = 0; n < junk.length; n++, k += 6) {
          const a = J[k] - x, b = J[k + 1] - y, c = J[k + 2] - z; if (!(a * a + b * b + c * c < far)) continue;
          const d = J[k + 3] - u, e = J[k + 4] - v, f = J[k + 5] - w, uu = d * d + e * e + f * f, t = -(a * d + b * e + c * f) / uu;
          if (uu < .25 || Math.abs(t) > 45 || (a + d * t) ** 2 + (b + e * t) ** 2 + (c + f * t) ** 2 > near || junk[n] === target) continue; // slower than 0.5 km/s: they fly together
          let ms = m * M + t * 1000, gap, rel; for (let i = 0; i < 4; i++) { const p = state(junk[n], ms), q = state(target, ms); if (!p || !q) { gap = null; break; } gap = add(p.p, q.p, -1); rel = add(p.v, q.v, -1); ms -= 1000 * dot(gap, rel) / dot(rel, rel); }
          if (gap && len(gap) < within && ms > from && !out.some(o => o.target === target && o.junk === junk[n] && Math.abs(o.ms - ms) < M)) out.push({target, junk: junk[n], ms, km: len(gap), v: len(rel)});
        }
        yield;
      }
    }
  }
  // A hit that breaks a satellite up: NASA's standard breakup model (Johnson and others, 2001). It gives how many pieces of what size fly
  // off how fast, whatever way. at: {p, v} then; hit: velocity of what hit it, relative, km/s, of 1 kg. Piece 0 is where it would have been.
  // ponytail: how pieces catch the air (a) as the model has it for 10 cm ones, for all sizes; drag left out
  const PIECES = size => Math.round(.1 * CRAFT ** .75 * size ** -1.71); // of at least `size` m
  function shatter(at, hit, seed = 1) {
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, bell = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()), shove = mul(hit, 1 / (CRAFT + 1)), pieces = [{p: at.p, v: at.v, size: 0}];
    for (let i = PIECES(.1); i > 0; i--) {
      const a = rnd() < .38 ? -.63 + .16 * bell() : -1.2 + .5 * bell(), speed = Math.min(1.3 * len(hit), 10 ** (.9 * a + 2.9 + .4 * bell()) / 1000), z = 2 * rnd() - 1, th = 2 * Math.PI * rnd(), k = Math.sqrt(1 - z * z);
      pieces.push({p: at.p, v: add(add(at.v, shove), [k * Math.cos(th), k * Math.sin(th), z], speed), size: Math.min(3, .1 * rnd() ** (-1 / 1.71))});
    }
    return {t: 0, pieces, now: pieces, many: PIECES(.01)}; // many: of at least 1 cm
  }
  // Where the pieces are t s after the hit: each falls on its own orbit. One that dips under 100 km burns up.
  function scatter(cloud, t) {
    for (; t - cloud.t >= 60; cloud.t += 60) for (const b of cloud.pieces) if (!b.burnt) { fall(b, 30); fall(b, 30); b.burnt = len(b.p) < 6471; }
    return cloud.now = cloud.pieces.map(b => { if (b.burnt) return b; const c = {p: b.p, v: b.v, size: b.size}; fall(c, t - cloud.t); return c; });
  }
  return {simulateHop, Body, LEAD, HOVER, aboard, findPasses, shatter, scatter, aimFrom, track, pathOf};
})();
// How long a hop should take, s, gravity left out, since you and the target fall alike. r: gap, km, u: the target's relative velocity, km/s.
// To meet it in T you gain r / T + u, and take off r / T again there. Fast costs fuel and slow costs time; the least of both together
// depends on how far it is and which way it moves: a near one takes a minute or two, one coming your way is met about where it passes.
const fuelFor = (T, rx, ry, rz, ux, uy, uz) => [Math.hypot(rx / T + ux, ry / T + uy, rz / T + uz), Math.hypot(rx, ry, rz) / T];
function timeFor(...ru) {
  const worth = T => { const [g, s] = fuelFor(T, ...ru); return g + s + PACE * T + 100 * Math.max(0, (g + s) * 2000 / ENGINE / T - 1); }; // the burns must fit in half of it
  let T = 60; for (let t = 60, w = Infinity; t < 4000; t *= 1.25) { const x = worth(t); if (x < w) { w = x; T = t; } }
  let lo = T / 1.25, hi = T * 1.25; for (let i = 0; i < 7; i++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (worth(a) < worth(b)) hi = b; else lo = a; }
  return (lo + hi) / 2;
}
function hopCost(...ru) { // the fuel for that, km/s
  const T = timeFor(...ru), [g, s] = fuelFor(T, ...ru), burn = Math.max(Math.min(BURN, T / 5), g * 1000 / ENGINE);
  return (g + s) * T / (T - burn / 2 - 5); // burns take time, so go a little faster
}
// What a hop takes from the tank in all: the burns, dearer in practice, and the last metres.
const tripCost = (...ru) => 1.06 * hopCost(...ru) + APPROACH;
