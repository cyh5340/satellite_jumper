// The physics of a hop, worked out when you jump and then played back. Nothing here is an animation curve. It has two parts:
// the trip (you and both satellites falling in Earth's gravity while the engine burns, coasts and brakes, as a spacecraft
// does) and the body that makes it (a trunk with 12 driven joints, which steers with its limbs, its nozzles and small jets).
// The trip is shown as a time-lapse, but the body always moves at its true speed. Units: km and km/s for orbits, m, kg, N and
// s for the body. Axes are the scene's: +y is Earth's north pole. No three.js here, so the tests run it as it is.
const HOP_TIME = 600;       // s, from the push to the target if you never braked, unless that cannot be flown (see plan)
const ENGINE = 100, BURN = 60; // the engine's strength, m/s² (10 g), and how long a burn lasts if that allows, s
const LEAP = .5; // how much of the closing speed is gained straight toward the target before turning to match its orbit
const GATE = 20, CLOSE = 4.5, DRIFT = .55; // the crossing ends this many metres short of where you catch the rail, closing at this many m/s; the autopilot catches it at DRIFT m/s
const NUDGE = 1.5, GAS = 100; // m/s² the small jets push when you steer; how much more a m/s costs with their cold gas than with the engine
const ASIDE = 40, PASS = 8, CLEAR = 150; // m from the rail where braking ends, off to one side so that the exhaust goes past the satellite, and the speed you then close at, m/s; the most the engine's exhaust may push on the satellite you leave, N
const RAIL = [.6, .2], CRAFT = 800, DEEP = .9; // the grab rail, a ring: its radius and height over the deck, m; a satellite's mass, kg, and how far its centre is under the deck, m
const {simulateHop, Body, LEAD} = (() => {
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
  const CANT = Math.PI / 4;
  function wash(n, dir, to, cant = 0) {
    const r = len(to); if (!n || !r) return [0, 0, 0]; const off = Math.acos(Math.max(-1, Math.min(1, -dot(dir, to) / r / (len(dir) || 1)))), beam = a => Math.max(0, Math.cos(a)) ** 10;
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
  // How long to take: the first time whose path stays above LOW, within the engine's strength and the fuel.
  const LOW = 6371 + 110;
  function plan(a, b, fuel) {
    for (const T of [HOP_TIME, 480, 390, 320, 260, 1200, 2400, 4800]) {
      const late = BURN / 2, from = coast(a, late), me = {p: from.p, v: from.v}, end = coast(b, T); let low = Infinity; // a burn counts as a kick at its middle
      for (let i = 0; i < 5; i++) me.v = add(me.v, gain(me, end, T - late));
      const g = add(me.v, from.v, -1), sight = add(b.p, a.p, -1), c = LEAP * len(sight) / T, first = c + len(add(g, unit(sight), -c));
      for (let i = 0; i < 40; i++) { fall(me, (T - late) / 40); low = Math.min(low, len(me.p)); }
      const last = len(add(me.v, end.v, -1));
      if (low > LOW && 1000 * (first + last) / ENGINE < T / 2 && first + last < 1.05 * fuel + .2) return T; // the margin: burns take time, and hopCost is rough
    }
    return 0;
  }

  // ---- The body ----
  // On the model in eva.js: y up from the deck, z the way the face looks, x to the left hand. Trunk, life-support pack and
  // helmet are boxes; upper arms, forearms, thighs and shins are rods. Each box is six points and each rod two, placed so that
  // mass, centre and inertia are exact.
  const BOX = [[60, [0, 1.22, 0], [.46, .7, .34]], [75, [0, 1.23, -.27], [.5, .7, .26]], [10, [0, 1.685, .03], [.4, .4, .4]]];
  const LIMB = [[5, .302], [4, .4], [14, .39], [12, .45]], MASS = 215, SHOULDER = [.273, 1.352, 0], HIP = [.128, .9, 0]; // kg, m
  const NOZZLE = [.13, .8, -.27]; // the two main nozzles, at x and -x
  // Joints, six a side (left first): shoulder x and z, elbow, hip x and z, knee, as three.js Euler angles; z is outward.
  const ROOM = [[-2.7, .8], [0, 2], [-2.2, -.08], [-2, .45], [-.05, .8], [.03, 2.2]]; // how far each bends
  const STIFF = [38, 38, 16, 110, 110, 60]; // N·m/rad, muscles holding a posture
  // Postures a flyer takes; what the body then does depends on the forces.
  const STAND = [-.515, .215, -.36, -.164, .119, .215], STREAM = [.3, .3, -.3, .08, .07, .15], GLIDE = [-.75, .8, -.65, -.1, .22, .45],
    TUCK = [-.95, .2, -1.8, -1.75, .1, 2], OPEN = [-.5, 1.45, -.25, -.25, .4, .35], BRACE = [-.45, .95, -.9, -.6, .3, .8],
    CROUCH = [.6, .3, -1, -1.35, .16, 2], SPRING = [-1.7, .3, -.4, .05, .08, .1], REACH = [-1, .1, -.25, -1.9, .12, 2.1], BOW = .7; // rad you lean over to reach the rail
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
  // You at a satellite with its deck facing up, one step of h s. at: {r, u}, your centre of mass from where the deck's middle
  // is when level, m, and its speed relative to the satellite, m/s, world axes; sat: see craft; hold, grab: where each sole and
  // hand holds on. The soles press back when pushed in, hold on like the grips on a station's foot restraints until grip is
  // false, and do not slide. Hands pull and push on the rail they have caught. Returns whether a sole touches.
  function stand(body, up, at, h, rest, legs, grip, torque) {
    let touch = false, twist = [0, 0, 0]; const w = [body.v[0], body.v[1], body.v[2]], {sat} = at, root = mul(up, DEEP);
    const press = body.tips.map((tip, n) => {
      const arm = add(tip.r, body.c, -1); let v = cross(w, arm); // its speed: with the trunk, with the joints, less the centre of mass's own share
      for (let i = 0; i < 3; i++) v = add(v, tip.d[i], body.v[3 + tip.o + i]);
      for (let i = 0; i < 12; i++) v = add(v, body.C[i], -body.v[3 + i]);
      const from = add(add(at.r, turn(body.q, arm)), root), p = add(back(sat.q, from), root, -1), vel = back(sat.q, add(add(at.u, turn(body.q, v)), cross(sat.w, from), -1)); // as the satellite sees it
      const give = f => { const F = turn(sat.q, f); twist = add(twist, cross(from, F), -1); return back(body.q, F); };
      if (n > 3) { // a hand
        if (at.reach && !at.grab[n]) { const flat = flatten(p, up), rail = add(mul(unit(flat), RAIL[0]), up, RAIL[1]); if (len(add(rail, p, -1)) < .22) at.grab[n] = rail; }
        if (at.grab?.[n] && len(add(at.grab[n], p, -1)) > .35) { at.grab[n] = null; at.numb = .6; } // more than the grip holds: it is torn off
        return at.reach && at.grab[n] ? give(cap(add(mul(add(at.grab[n], p, -1), 2600), vel, -260), 420)) : [0, 0, 0];
      }
      const deep = -dot(p, up), sink = -dot(vel, up);
      if (deep < (grip ? at.hold[n] ? -.2 : -.01 : 0)) { at.hold[n] = null; return [0, 0, 0]; }
      if (at.reach && !at.hold[n] && (len(flatten(p, up)) > .4 || len(vel) > 1.2)) return give(mul(up, Math.max(0, Math.min(2000, 6000 * deep + 300 * sink)))); // not yet where you want to stand, or too fast: the sole slides
      touch = true; if (at.loose) { at.hold[n] = p; return give(mul(up, Math.max(-HOLD, Math.min(4000, 12000 * deep + 700 * sink)))); } // soles skim round
      at.hold[n] ||= p; const slide = add(at.hold[n], p, -1);
      const push = Math.max(grip ? -(at.pull || 500) : 0, Math.min(4000, 12000 * deep + 700 * sink)), side = add(mul(add(slide, up, -dot(slide, up)), 5000), add(vel, up, sink), -400);
      return give(add(mul(up, push), cap(side, grip ? 500 : .8 * push)));
    });
    const sum = turn(body.q, press.reduce((s, f) => add(s, f), [0, 0, 0]));
    at.u = add(at.u, sum, h * (1 / MASS + 1 / CRAFT)); at.r = add(at.r, at.u, h); rock(sat, twist, h);
    body.step(h, [0, 0, 0], torque, rest, still12, legs, press); return touch;
  }
  // The posture that puts the hands on the rail and the soles over the middle of the deck, lift metres up (null: knees tucked), as nearly as the
  // limbs reach. from: your centre of mass from the deck's middle; face: the horizontal way you face, so the far side of the ring; held: what the hands hold already.
  function reach(body, up, from, lift, face, held = []) {
    return [-1, 1].flatMap(s => {
      const limb = (root, l1, l2, to, bend) => { // two rods in a plane: the angles of the upper one, forward and out, and of the joint between
        const v = add(to, [s * root[0], root[1], root[2]], -1), d = Math.max(.32, Math.min(l1 + l2 - .01, len(v))), k = Math.acos(Math.max(-1, Math.min(1, (d * d - l1 * l1 - l2 * l2) / (2 * l1 * l2))));
        return [-Math.atan2(v[2], -v[1]) + bend * -Math.asin(Math.min(1, l2 * Math.sin(k) / d)), Math.atan2(s * v[0], Math.hypot(v[1], v[2])), bend * k];
      }, mine = w => add(back(body.q, add(w, from, -1)), body.c), x = turn(body.q, [s, 0, 0]);
      const rail = held[s < 0 ? 4 : 5] || add(mul(unit(add(face, cross(up, face), s * .4)), RAIL[0]), up, RAIL[1]), leg = lift === null ? REACH.slice(3) : limb(HIP, LIMB[2][1], .5, mine(add(mul(flatten(x, up), .13), up, lift)), 1);
      const fit = [...limb(SHOULDER, LIMB[0][1], LIMB[1][1], mine(rail), -1), ...leg];
      return fit.map((a, i) => Math.max(ROOM[i][0] + .02, Math.min(ROOM[i][1] - .02, a)));
    });
  }
  const still12 = Array(12).fill(0), pair = p => [...p, ...p];
  // Torque, N·m, body axes, that turns the body until its long axis points along `along`, going round that axis at `round` rad/s.
  function upright(body, along, round = 0) {
    const y = turn(body.q, [0, 1, 0]), tip = back(body.q, cross(y, along)); return [0, 1, 2].map(k => Math.max(-JET, Math.min(JET, 900 * tip[k] - 330 * (body.v[k] - (k === 1 ? round : 0)))));
  }
  // The take-off, LEAD s long: the small jets turn you on the deck to face the way you will go while you crouch, you lean
  // that way, then straighten the legs hard. How fast you leave, which way, and tumbling how, is what comes of it.
  const LEAD = 1.25, BEND = .95, HOLD = 150; // s in all, s until the push, N a boot holds on with meanwhile
  function takeOff(q, up, sight, sat) {
    const body = new Body(q), at = {r: turn(q, body.c), u: [0, 0, 0], sat, hold: [], pull: HOLD}, h = 1 / HZ, F = blank(), flat = add(sight, up, -dot(sight, up)), out = unit(flat);
    const trail = (p, by) => pair(p.map((x, i) => i === 3 ? x + by * len(flat) : x)), crouch = trail(CROUCH, .9), spring = trail(SPRING, .4); // legs behind you, so that they push you that way
    let rest = pair(STAND), gone = 0;
    for (let n = 0; n * h < 1.6 && !gone; n++) {
      const z = turn(body.q, [0, 0, 1]), off = len(flat) > .1 ? Math.atan2(dot(cross(z, out), up), dot(z, out)) : 0; // rad still to turn
      record(F, body, at.r, [0, Math.max(-.9, Math.min(.9, off))], none, [none, none], sat); const push = n * h > BEND; at.loose = !push && Math.abs(off) > .12;
      rest = blend(rest, push ? spring : crouch, 1 - Math.exp(-(push ? 40 : 9) * h)); let touch;
      const along = unit(add(up, flat, ramp(0, BEND, n * h))), round = Math.sign(off) * Math.min(7, 9 * Math.abs(off), Math.sqrt(16 * Math.abs(off)));
      for (let k = 0; k < 2; k++) touch = stand(body, up, at, h / 2, rest, push ? 9 : 4, !push, upright(body, along, round));
      if (push && !touch) gone = n + 1;
    }
    const wait = Math.max(0, Math.round(LEAD * HZ) - F.n); for (const k in F) if (Array.isArray(F[k])) F[k] = [...Array(wait).fill(F[k][0]), ...F[k]].slice(-Math.round(LEAD * HZ)); // stand a moment first, to fill LEAD
    F.n = F.q.length; F.left = F.n - 1; F.r[F.left] = at.r; return {body, F, r: at.r, u: at.u, sat}; // left: the last sample on the deck
  }
  const blank = () => ({rate: HZ, n: 0, q: [], j: [], c: [], r: [], look: [], jet: [], noz: [], tilt: [], trim: []}), none = [0, 0, 0];
  function record(F, body, r = none, look = [0, 0], jet = none, noz = [none, none], sat = null, trim = none) { F.n++; F.q.push(body.q); F.j.push([...body.j]); F.c.push(turn(body.q, body.c)); F.r.push(r); F.look.push(look); F.jet.push(jet); F.noz.push(noz); F.tilt.push(sat ? sat.q : [0, 0, 0, 1]); F.trim.push(trim); }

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
  // Where your centre of mass is, from the deck's middle, when your hands reach the far side of the ring as you come in facing `face`.
  function catchFrom(up, face) {
    const y = add(mul(up, Math.cos(BOW)), face, Math.sin(BOW)), z = cross(cross(up, face), y); return add(add(mul(face, RAIL[0]), up, RAIL[1] + .08), add(mul(y, HANDS[1]), z, HANDS[2]), -1);
  }
  // The push of the small jets, m/s², world axes. By hand: x, y: across and up, -1 to 1; go: straight at the rail; brake: against
  // whatever way you drift. There is nothing else to stop you.
  function byHand({x, y, go, brake, right}, up, at) {
    const line = add(at.goal, at.r, -1); if (len(line) > 2) at.ahead = unit(line);
    const side = unit(flatten(right || cross(at.ahead, up), at.ahead)), top = cross(side, at.ahead), a = add(add(mul(side, x), top, y * Math.sign(dot(top, up) || 1)), at.ahead, go ? 1 : 0);
    return brake ? cap(mul(at.u, -8), NUDGE) : mul(cap(a, 1), NUDGE);
  }
  // The autopilot, from wherever you are: out from under the satellite, up, then down a slope to the rail, ever slower.
  function autopilot(up, at) {
    const miss = add(at.goal, at.r, -1), flat = flatten(miss, up), far = len(flat), rise = -dot(miss, up), lane = cross(up, at.sat.boom), aside = dot(at.r, lane), high = .6 * Math.min(far, 16) - rise; let want; // high: how far under the slope you are; it starts 16 m out
    if (rise < -.7 && far < 13) want = Math.abs(aside) < 3.5 ? mul(lane, 2.5 * (Math.sign(aside) || 1)) : mul(up, 2.5); // clear of the wings before you climb
    else {
      const speed = Math.min(len(miss) > GATE + 5 ? 12 : CLOSE, Math.sqrt(DRIFT * DRIFT + 3.2 * Math.max(0, len(miss) - .5))), ready = Math.max(0, 1 - Math.max(0, high - 1) / (far > 20 ? 20 : 2)); // not ahead while well under the slope
      want = add(mul(unit(flat), Math.min(4 * far, .857 * speed) * ready), up, Math.max(-speed, Math.min(far > 20 ? 8 : 3, (far > .3 && far < 16 ? -.514 * speed * ready : 0) + 2 * high)));
    }
    return cap(mul(add(want, at.u, -1), 4), TRIM);
  }

  // ---- The flyer: steers that body through the trip S, in shown time ----
  // Worked out as it is shown, a few steps a frame: to(t) brings the samples up to t seconds after leaving the deck.
  // What the jetpack can do is invented; how the body answers is not.
  const JET = 150, SWIVEL = .22, TURN_MAX = 4.5, HZ = 120; // N·m a small jet pair gives, rad a nozzle swivels, rad/s, steps/s
  const blend = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k), ramp = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const flatten = (a, u) => add(a, u, -dot(a, u));
  function fly(S, {body, F, sat}, seed) { // F: the samples so far, from LEAD s before
    const h = 1 / HZ, end = S.wall.at(-1), q = body.q;
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
    const mount = unit(add(new Body(q, [...STREAM, ...STREAM]).c, [0, NOZZLE[1], NOZZLE[2]], -1)); // where the nozzles point at rest: through the centre of mass
    let i = 0, aim = [0, 0], twist = 0, rough = [0, 0, 0], way = S.way[0], swerve = [0, 0, 0], look = [0, 0], rest = [...body.j], drive = Array(12).fill(0), jet = [0, 0, 0], at = null;
    // The torque, body axes, that turns you until ub (body axes) points along goal and your left side along side, and how far off you are, rad.
    const turnTo = (ub, goal, side) => {
      const x = turn(body.q, [1, 0, 0]), y = turn(body.q, ub), now = [x, y, cross(x, y)], want = [side, goal, cross(side, goal)], sin = want.reduce((s, g, k) => add(s, cross(now[k], g), .5), [0, 0, 0]);
      const off = Math.atan2(len(sin), (want.reduce((s, g, k) => s + dot(now[k], g), 0) - 1) / 2), axis = back(body.q, len(sin) > 1e-3 ? unit(sin) : off > 1 ? x : [0, 0, 0]);
      const M = body.M, w = [body.v[0], body.v[1], body.v[2]], I = u => [0, 1, 2].map(k => M[k][0] * u[0] + M[k][1] * u[1] + M[k][2] * u[2]);
      const about = Math.max(8, dot(axis, I(axis))), rate = Math.min(TURN_MAX, Math.sqrt(1.5 * JET / about * off), 5 * off);
      return {off, w, need: I(cap(mul(add(mul(axis, rate), w, -1), 9), 14))};
    };
    const flex = (need, k) => { const M = body.M; for (let i = 0; i < 12; i++) { const H = [M[0][3 + i], M[1][3 + i], M[2][3 + i]]; drive[i] = Math.max(-1, Math.min(1, -.16 * dot(H, need) / (.4 + len(H)))) * STIFF[i % 6] * k; } }; // the limbs swing the other way to throw the body round
    // The last metres, from GATE to standing on the deck: not worked out ahead, as F.pilot may steer at any moment.
    const pilot = F.pilot = {hand: false, x: 0, y: 0, go: false, brake: false, right: null, sun: null, gas: Infinity}; // hand: you steer, not the autopilot; right: to the right on your screen, sun: directions, world axes; gas: m/s left
    function arrive(t) {
      if (!at) at = F.at = {r: mul(S.b.at(-1), -1), u: S.slip, b: {...S.end.b}, sat: craft(boomOf(S.end.b)), hold: [], grab: [], reach: true, held: false, late: 0, wait: 0, numb: 0, idle: 0, stuck: 0, best: Infinity, gas: 0, bump: 0, face: S.in, ahead: unit(S.slip), goal: none};
      fall(at.b, h); const up = unit(at.b.p), flat = flatten(at.r, up); at.sat.boom = boomOf(at.b); at.face = unit(len(flat) > 1.6 && !at.held ? mul(flat, -1) : flatten(at.face, up)); const now = p => add(turn(at.sat.q, add(p, up, DEEP)), up, -DEEP); at.goal = now(catchFrom(up, at.face)); at.rail = now(add(mul(at.face, RAIL[0]), up, RAIL[1])); // where a satellite that has been knocked askew has them
      const gap = len(add(at.goal, at.r, -1)); at.numb -= h;
      if (!at.held) {
        at.idle = pilot.x || pilot.y || pilot.go || pilot.brake ? 0 : at.idle + h; if (pilot.go && gap < 6 && gap > at.best - .3) at.stuck += h; else { at.stuck = 0; at.best = pilot.go ? gap : Infinity; } // pushing closer from close by, yet getting no closer: something is in the way
        const why = at.stuck > 3 ? 'stuck' : at.gas > pilot.gas ? 'dry' : gap > 80 ? 'far' : at.idle > 12 ? 'idle' : '';
        if (pilot.hand && why) { pilot.hand = false; pilot.why = why; } // the autopilot has a reserve, and never lets you drift off for good
        const push = pilot.hand ? byHand(pilot, up, at) : autopilot(up, at), near = 1 - ramp(2, 5, gap), pitch = .2 + (BOW - .2) * near; at.gas += len(push) * h;
        const {need, off, w} = turnTo([0, 1, 0], add(mul(up, Math.cos(pitch)), at.face, Math.sin(pitch)), cross(up, at.face)), stop = ramp(1.2, 3, len(w)), ease = 1 - Math.exp(-9 * h);
        jet = need.map(a => Math.max(-JET, Math.min(JET, a))); const eye = back(body.q, unit(mul(at.r, -1)));
        look = blend(look, [Math.max(-.85, Math.min(.6, -Math.atan2(eye[1], Math.hypot(eye[0], eye[2])))), Math.max(-.9, Math.min(.9, Math.atan2(eye[0], Math.abs(eye[2]))))], 1 - Math.exp(-7 * h));
        record(F, body, at.r, look, jet, [none, none], at.sat, back(body.q, push));
        rest = blend(rest, blend(pair(blend(GLIDE, OPEN, stop)), reach(body, up, at.r, null, at.face), near), ease); body.arms = 1 + 3 * near; flex(need, .5 * (1 - near) * ramp(.1, .5, off));
        const hit = bounce(body, up, at, h, pilot.sun), tide = mul(add(gravity(add(at.b.p, at.r, 1e-3)), gravity(at.b.p), -1), 1000);
        const gas = wash(MASS * len(push), push, add(mul(at.r, -1), up, -DEEP), CANT); // it drifts off, if you blow at it
        at.u = add(add(at.u, add(push, tide), h), gas, -h / CRAFT); at.r = add(at.r, at.u, h);
        body.step(h, add(mul(back(body.q, push), MASS), hit.force), add(jet, hit.torque), rest, drive, 1, hit.press);
        const root = mul(up, DEEP); if (at.numb <= 0 && body.hands.some(t => { const p = add(back(at.sat.q, add(add(at.r, turn(body.q, add(t.r, body.c, -1))), root)), root, -1); return len(add(add(mul(unit(flatten(p, up)), RAIL[0]), up, RAIL[1]), p, -1)) < .22; }))
          Object.assign(at, {held: true, hold: [], grab: [], reach: true, late: 0, wait: 0, caught: t, speed: len(at.u)});
        return;
      }
      // Hands on the rail: the arms take up the speed that is left, the feet come under you, and once you are over the middle you let go and stand up.
      const mid = add(mul(up, CM[1]), at.face, CM[2]), off = add(mid, at.r, -1); look = blend(look, none, 1 - Math.exp(-4 * h));
      if (at.late <= RISE && at.late + h > RISE && at.wait < 2.5 && (len(flatten(off, up)) > .3 || len(at.u) > .5)) at.wait += h; else at.late += h;
      const {late} = at; if (late > RISE) { at.reach = false; body.arms = 1; }
      const over = cap(add(mul(off, 9), at.u, -5), TRIM * ramp(.3, RISE, late)); // small jets bring you over the middle of the deck
      record(F, body, at.r, look, none, [none, none], at.sat, back(body.q, over)); rest = blend(rest, late > RISE ? pair(STAND) : reach(body, up, at.r, LIFT * (1 - ramp(0, .35, late)), at.face, at.grab), 1 - Math.exp(-(late > RISE ? 6 : 12) * h));
      const pitch = BOW * (1 - ramp(RISE - .35, RISE + .35, late)), along = add(mul(up, Math.cos(pitch)), at.face, Math.sin(pitch)); at.u = add(at.u, over, h);
      for (let k = 0; k < 2; k++) stand(body, up, at, h / 2, rest, 1.6, true, upright(body, along));
      // You came in too fast to hold on, or it went wrong after that: off again, with a moment before the hands try once more.
      const lost = late <= RISE ? !at.grab[4] && !at.grab[5] && (at.numb > 0 || at.wait > 1) : late >= SETTLE && (!at.hold.some(Boolean) || dot(turn(body.q, [0, 1, 0]), up) < .93 || len(flatten(at.r, up)) > .6);
      if (lost) { at.held = false; at.numb = Math.max(at.numb, .6); } else if (late >= SETTLE) S.over = t + h; // you stand: the jump is over
    }
    let n = 0; F.to = until => { for (; n * h <= until + 2 * h && !S.over; n++) {
      const t = n * h; if (t >= end) { arrive(t); continue; }
      while (i < S.n - 2 && S.wall[i + 1] < t) i++;
      const phase = S.phase[i + 1], here = unit(S.p[i]), push = len(S.push[i + 1]), x = turn(body.q, [1, 0, 0]), line = unit(add(body.c, [0, NOZZLE[1], NOZZLE[2]], -1));
      const wide = Math.acos(Math.max(-1, Math.min(1, dot(way, S.way[i])))), pivot = cross(way, S.way[i]), hinge = unit(len(pivot) > .05 ? pivot : flatten(x, way)), part = wide * (1 - Math.exp(-7 * h)), to = unit(add(mul(way, Math.cos(part)), cross(hinge, way), Math.sin(part))); swerve = blend(swerve, mul(add(to, way, -1), 1 / h), 1 - Math.exp(-6 * h)); way = to;
      // Where to point: the line from the nozzles through the centre of mass along the push that is needed; so feet first to brake.
      // Banked into turns, as a bird or an aircraft is.
      const brake = phase === 3 || phase === 4, beside = phase === 5, ub = unit([0, line[1], line[2]]), y = turn(body.q, ub);
      let goal = beside ? add(mul(here, Math.cos(.2)), S.in, Math.sin(.2)) : brake ? (phase === 4 && push > 3 ? unit(S.push[i + 1]) : mul(way, -1)) : way;
      const far = Math.acos(Math.max(-1, Math.min(1, dot(y, goal)))), above = add(here, cap(swerve, 2.2), brake ? 0 : .8);
      if (far > 2.2) { let k = flatten(here, goal); if (len(k) < .15) k = flatten(turn(body.q, [0, 0, 1]), goal); goal = unit(k); } // the long way round goes by way of upright
      let side = flatten(brake || beside ? cross(goal, S.in) : cross(above, way), goal); if (len(side) < .1) side = flatten(x, goal); // when you brake, facing the side it will be on
      const {need, off, w} = turnTo(ub, goal, unit(side)); // torque wanted, N·m

      // The engine. Its push misses the centre of mass whenever a limb moves, and never burns quite evenly: the nozzles swivel to make up for both.
      let force = [0, 0, 0], got = [0, 0, 0]; const noz = [[0, 0, 0], [0, 0, 0]];
      if (push > .5) {
        const N = MASS * push, arm = add([0, NOZZLE[1], NOZZLE[2]], body.c, -1), e2 = cross([1, 0, 0], mount), T = [cross(arm, [1, 0, 0]), cross(arm, e2), mul(mount, -NOZZLE[0])], miss = add(mul(need, 1 / N), cross(arm, mount), -1);
        const set = solve3([0, 1, 2].map(k => T.map(col => col[k])), miss).map(a => Math.max(-SWIVEL, Math.min(SWIVEL, a))), lag = 1 - Math.exp(-h / .04);
        aim = [aim[0] + (set[0] - aim[0]) * lag, aim[1] + (set[1] - aim[1]) * lag]; twist += (set[2] - twist) * lag;
        rough = rough.map(r => r * Math.exp(-3 * h) + rnd() * .055 * Math.sqrt(6 * h)); // uneven burning, a few per cent
        for (const s of [0, 1]) {
          const sg = s ? 1 : -1, d = unit(add(add(mount, [1, 0, 0], aim[0] + rough[0]), e2, aim[1] + rough[1] + sg * twist)), f = mul(d, N / 2 * (1 + sg * rough[2]));
          force = add(force, f); got = add(got, cross(add([sg * NOZZLE[0], NOZZLE[1], NOZZLE[2]], body.c, -1), f)); noz[s] = mul(d, push);
        }
      } else { aim = aim.map(a => a * Math.exp(-h / .1)); twist *= Math.exp(-h / .1); }
      // Small jets give what they can of the rest.
      jet = add(need, got, -1).map(a => Math.max(-JET, Math.min(JET, a)));
      flex(need, .7);
      // Posture: tuck to turn far and fast, open out to stop the turn, stream under power, brace against braking.
      const fast = ramp(.9, 1.7, off), stop = ramp(1.2, 3, len(w)) * (1 - fast), base = phase === 0 ? STREAM : phase === 1 ? STREAM : phase === 2 || beside ? GLIDE : BRACE;
      const pose = blend(blend(base, OPEN, stop * (phase === 1 ? .4 : 1)), TUCK, fast * (phase < 2 ? .45 : 1)), both = [...pose, ...pose];
      rest = blend(rest, both, 1 - Math.exp(-9 * h));
      // The head looks where you are going, and at the satellite once you are getting there.
      const eye = back(body.q, brake || beside ? unit(S.b[i]) : way), k = 1 - Math.exp(-7 * h), lift = -Math.atan2(eye[1], Math.hypot(eye[0], eye[2])), yaw = Math.abs(eye[0]) + Math.abs(eye[2]) > .3 ? Math.atan2(eye[0], Math.abs(eye[2])) : 0;
      look = [look[0] + (Math.max(-.85, Math.min(.6, lift)) - look[0]) * k, look[1] + (Math.max(-.9, Math.min(.9, yaw)) - look[1]) * k];
      rock(sat, none, h); record(F, body, none, look, jet, noz, sat, phase && !beside ? none : back(body.q, S.trim[i + 1]));
      body.step(h, force, add(got, jet), rest, drive);
    } return F; };
    return F.to(0);
  }

  // ---- The trip ----
  // a, b: {p, v} of the satellite you leave and the one you jump to, at the push; q: your attitude, body to world; fuel:
  // km/s in the tank. Returns null if there is no way to fly it.
  const HANDS = (b => add(mul(add(b.hands[0].r, b.hands[1].r), .5), b.c, -1))(new Body([0, 0, 0, 1], [...REACH, ...REACH])); // from the centre of mass, reaching
  const TRIM = 3, CM = new Body([0, 0, 0, 1]).c, SETTLE = 1.7, RISE = .7, SHOWN = 9, LIFT = .2; // m/s² the small jets push, centre of mass standing, s from catching the rail to standing, s until you let go of it, s to show the crossing in
  const boomOf = b => { const up = unit(b.p), x = unit(cross(up, b.v)); return add(mul(x, Math.cos(.29)), cross(up, x), Math.sin(.29)); }; // eva.js draws every satellite .29 rad round from the way it flies
  function simulateHop(a, b, q, fuel) {
    let T = plan(a, b, fuel); if (!T) return null;
    a = {p: a.p, v: a.v}; b = {p: b.p, v: b.v};
    const up0 = unit(a.p), see = add(b.p, a.p, -1), off = takeOff(q, up0, unit(see), craft(boomOf(a))), me = {p: add(a.p, off.r, 1e-3), v: add(a.v, off.u, 1e-3 * CRAFT / (MASS + CRAFT))}; // me: your centre of mass
    a.v = add(a.v, off.u, -1e-3 * MASS / (MASS + CRAFT)); // it goes the other way
    let gate = above(coast(b, T), 2 + CM[1]);
    // Samples. push is what acted over the step that ends at the sample; way: where you are headed, a direction;
    // phase: 0 pushing off, 1 speeding up, 2 coasting, 3 turning round, 4 braking, 5 closing in beside it on the small jets. Its last sample is GATE from the rail; what follows is flown as it is shown (arrive).
    const S = {T, n: 0, way: [], phase: [], t: [], wall: [], p: [], a: [], b: [], push: [], trim: [], dv: [], peak: 0, low: Infinity, blown: [0, 0]}; // blown: m/s your exhaust gives the satellite you leave and the one you reach
    let vg = mul(gain(me, gate, T), 1000), way = unit(see), phase = 0, level = 0; // vg: m/s still to gain; level: throttle, m/s²
    const lapse = Math.max(180, T / 2.4), first = LEAP * 1000 * len(see) / T, RAMP = .25, ARRIVE = 0.42, CLOSING = 2 * (ASIDE - GATE) / (PASS + CLOSE); let t = 0, dv = 0, cmd = [0, 0, 0], next = 1, wall = 0, accel = [0, 0, 0], trim = [0, 0, 0], end = Infinity, left = 0, speed = 1, got = 0, ran = 1, swing = 0; // first: speed to gain straight toward the target, m/s; got: of it so far; ran: s of the trip per s shown; swing: when, in shown s, you have turned to the second burn
    level = Math.min(ENGINE, Math.max(3, (first + len(add(vg, way, -first))) / BURN));
    let aside = [0, 0, 0]; const beside = (s, far, v) => { const e = coast(b, s), up = unit(e.p), to = unit(add(S.in, up, -.6)); return {p: add(add(e.p, add(catchFrom(up, S.in), aside), 1e-3), to, -1e-3 * far), v: add(e.v, to, 1e-3 * v)}; }; // in s seconds, `far` metres short of the rail and closing
    for (;;) {
      const toA = mul(add(a.p, me.p, -1), 1000), toB = mul(add(b.p, me.p, -1), 1000), here = unit(me.p);
      const near = Math.min(len(toA), len(toB)), go = phase < 2 ? T - t : phase < 4 ? left / speed + speed / level / 2 : T - t;
      // Playback: real time beside a satellite, speeding up to a time-lapse once the engine is lit and slowing again, longer, so that you see the next one come.
      const rate = phase === 0 ? Math.max(1, Math.min(4, near / 3)) : Math.max(1, Math.min(wall < swing ? 10 : lapse, ran, 1 + Math.max(0, go) / (phase < 4 ? RAMP : ARRIVE) + (phase < 4 ? 0 : Math.min(CLOSING, end - t) / 1.2)));
      const step = phase === 0 || near < 60 ? .02 : Math.max(.02, Math.min(phase === 1 || phase === 4 ? .25 : 1, rate / 50, near < 2e3 ? .1 : 1));
      const h = phase === 4 ? Math.max(1e-6, Math.min(step, T - t)) : step; // braking ends on time
      if (S.n) wall += (t - S.t.at(-1)) / rate;
      ran = rate + h / RAMP;
      S.n++; S.t.push(t); S.wall.push(wall); S.p.push(me.p); S.a.push(toA); S.b.push(toB); S.push.push(accel); S.trim.push(trim); S.dv.push(dv); S.way.push(way); S.phase.push(phase);
      S.peak = Math.max(S.peak, len(accel)); S.low = Math.min(S.low, len(me.p));
      if (t >= end) { S.landed = true; break; }

      trim = [0, 0, 0]; accel = [0, 0, 0];
      if (phase === 0) { // jets help a weak push-off, then take you out of line, to where the exhaust will miss the satellite you leave
        way = unit(toB); const high = -dot(toA, up0) - CM[1]; let out = mul(toA, -1); if (len(flatten(out, way)) < .5 * len(out)) out = flatten(cross(up0, boomOf(a)), way); // straight away from it, so that the splayed jets blow past it, or to one side
        trim = high < 1.3 ? mul(up0, Math.max(0, Math.min(TRIM, 3 * (1.4 - 1000 * dot(add(me.v, a.v, -1), up0))))) : mul(unit(out), TRIM);
      }
      if (phase < 4) {
        if (t >= next || (phase === 1 && len(vg) < 3 * level)) { vg = mul(gain(me, gate, T - t), 1000); next = t + (phase < 2 ? .5 : len(vg) > .05 ? 1 : 5); }
        const slip = add(me.v, b.v, -1); speed = 1000 * len(slip); left = 1000 * len(add(above(b, 2 + CM[1]).p, me.p, -1));
        // Off the deck, clear of it (longer if the way out leads down past it), and it is clear of the exhaust.
        if (phase === 0 && t > .9 && -dot(toA, up0) - CM[1] > 1.3 + 3 * Math.max(0, -dot(way, up0)) && len(wash(MASS * level, way, add(flatten(toA, way), way, -Math.sqrt(5) * len(flatten(toA, way))))) < CLEAR) { phase = 1; ran = 1; } // clear at the worst moment, when it is √5 times as far behind you as off to the side; ran: you see the engine light in real time
        if (phase === 1) { // burn: first toward the target; then turn, engine off, to where the rest must be gained, mostly to match its orbit, and gain that
          const sight = unit(toB);
          if (got < first) { way = sight; accel = mul(way, Math.min(level, (first - got) / h)); got += len(accel) * h; }
          else {
            if (len(vg) > level || !swing) way = unit(vg);
            if (!swing) { const A = Math.acos(Math.max(-1, Math.min(1, dot(sight, way)))); swing = wall + (A < .5 ? 1e-9 : .3 + A / 2.6); if (A >= .5) S.swing = wall; } // shown s until you have turned
            const need = dot(vg, way); if (wall >= swing) { if (need < .5) phase = 2; else accel = mul(way, Math.min(level, need / h)); }
          }
        }
        if (phase >= 2) { // coast; small jets take out what the burn left; turn round in time to brake
          trim = cap(vg, TRIM); way = unit(slip); level = Math.min(ENGINE, Math.max(3, speed / BURN));
          const ahead = left / speed - speed / level / 2; // s until the burn that stops you there
          if (ahead < 1.6 * lapse) phase = 3;
          if (phase === 3) { // you come up beside it, not at it: braking blows ahead of you, so that must go past. Rather from behind it, where the wings are out of the way
            const flat = flatten(way, here), to = flatten(b.v, here), across = cross(here, flat); S.in = unit(len(flat) < .2 ? to : mul(across, Math.sign(dot(across, to)) || 1)); // facing it from there
          }
          if (ahead < h) { phase = 4; T = t + 2 * left / speed; end = T + CLOSING; aside = add(mul(cross(here, S.in), 2.5 * Math.sin(toB[0])), here, Math.sin(toB[1])); gate = beside(T - t, ASIDE, PASS); next = t; } // navigation is only good to a few metres
        }
        vg = add(vg, add(accel, trim), -h);
      }
      const togo = T - t;
      if (phase === 4 && togo < 1e-6) { phase = 5; gate = beside(end - t, GATE, CLOSE); }
      if (phase === 5) trim = cap(guide(me, gate, Math.max(.2, end - t)), TRIM); // the engine is off: small jets from here
      if (phase === 4) { // brake: the engine fires the way you are going
        if (t >= next && togo > .3) { cmd = guide(me, gate, togo); next = t + Math.min(1, togo / 40); }
        accel = cap(cmd, ENGINE);
      }
      const thrust = add(accel, trim); dv += len(thrust) * h / 1000;
      const blow = to => mul(add(wash(MASS * len(accel), accel, to), wash(MASS * len(trim), trim, to, CANT)), 1e-3 / CRAFT), da = blow(toA), db = blow(toB); // your exhaust pushes them
      S.blown[0] += 1000 * len(da) * h; S.blown[1] += 1000 * len(db) * h;
      fall(me, h, mul(thrust, 1e-3)); fall(a, h, da); fall(b, h, db); t += h;
    }
    // The crossing is shown in SHOWN s at most: what does not fit comes off the time-lapse, never off what is shown in real time.
    const from = S.wall[S.phase.indexOf(1)], till = S.wall[S.phase.indexOf(5)], less = Math.max(0, Math.min(.8, (wall - SHOWN) / (till - from)));
    const fit = x => x - less * Math.max(0, Math.min(x, till) - from); S.wall = S.wall.map(fit); S.swing &&= fit(S.swing); // swing: when you turn to match its orbit, if you do
    S.slip = mul(add(me.v, b.v, -1), 1000); S.leave = len(off.u); S.end = {a, b};
    S.body = fly(S, off, 1 + Math.floor(Math.abs(S.b[0][0]) + Math.abs(S.b[0][1])) % 1e6);
    return S;
  }
  return {simulateHop, Body, LEAD};
})();
// Fuel for a hop, km/s, before flying it: gravity left out, since you and the target fall alike. The first burn matches the
// target's speed and adds what closes the gap in HOP_TIME, the second takes that off again. r: gap, km, u: the target's relative velocity, km/s.
function hopCost(rx, ry, rz, ux, uy, uz) {
  const T = HOP_TIME, x = rx / T + ux, y = ry / T + uy, z = rz / T + uz, g = Math.hypot(x, y, z);
  const k = T / (T - Math.max(BURN, g * 1000 / ENGINE) / 2 - 10); // the burn, and the turn to it, take time, so gain a little more
  const c = LEAP / T; // the part of it gained straight toward the target
  return c * Math.hypot(rx, ry, rz) + Math.hypot(k * x - c * rx, k * y - c * ry, k * z - c * rz) + Math.hypot(k * x - ux, k * y - uy, k * z - uz);
}
