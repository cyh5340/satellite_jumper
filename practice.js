// Pick a short, nearly straight hop on the sunlit side. The fast positions
// are in Earth radii, while stateOf and the flight planner work in km.
function pickPracticePair({sats, BASE, posAt, velAt, stateOf, tr, ms, sunV, R, TANK, ORBITS, CAT_KEYS}) {
  const low = ORBITS.low, station = CAT_KEYS.indexOf('stations');
  const sunward = p => p[0] * sunV.x + p[1] * sunV.y + p[2] * sunV.z;
  const day = [];
  for (let i = 0; i < sats.length; i++) {
    if (BASE[i] || !low.start(sats[i]) || sats[i].cat === station) continue;
    const p = posAt(i, tr, []);
    if (sunward(p) > .6) day.push({i, p, v: velAt(i, p, [])});
  }

  // Sweep northward so distant satellites never need a full distance check.
  // Prefer a target just ahead of the astronaut, moving the same way.
  day.sort((a, b) => a.p[1] - b.p[1]);
  const shortlist = [];
  let reach = Math.min(400, low.reach) / R;
  for (let j = 0; j < day.length; j++) {
    const a = day[j];
    for (let k = j + 1; k < day.length; k++) {
      const b = day[k], y = b.p[1] - a.p[1];
      if (y > reach) break;
      const x = b.p[0] - a.p[0], z = b.p[2] - a.p[2], d2 = x*x + y*y + z*z;
      if (d2 > reach * reach) continue;
      const d = Math.sqrt(d2), relative = Math.hypot(b.v[0]-a.v[0], b.v[1]-a.v[1], b.v[2]-a.v[2]);
      if (d * R < 20 || relative > .004 * d) continue;
      const along = (a.v[0] * x + a.v[1] * y + a.v[2] * z) / (Math.hypot(...a.v) * d);
      if (Math.abs(along) < .95) continue;
      const score = d * R + 1500 * (1 - Math.abs(along)) + 100 * relative * R;
      shortlist.push({from: along > 0 ? a.i : b.i, to: along > 0 ? b.i : a.i, score});
      shortlist.sort((a, b) => a.score - b.score);
      if (shortlist.length > 4) shortlist.pop();
      // Distance alone can disqualify a pair once we have four better ones.
      if (shortlist.length === 4) reach = Math.min(reach, shortlist[3].score / R);
    }
  }

  // A stale element can fail propagation. Try another real pair before
  // giving up. Limit expensive dry flights even on a sparse catalog.
  const start = ms + 1000 * LEAD;
  for (const {from, to} of shortlist) {
    const a = stateOf(from, start), b = stateOf(to, start);
    if (!a || !b) continue;
    const up = new THREE.Vector3(...a.p).normalize(), forward = new THREE.Vector3(...a.v);
    forward.addScaledVector(up, -forward.dot(up)).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, forward), up, forward));
    const sim = simulateHop(a, b, q.toArray(), TANK);
    if (sim && sim.need < .5 * TANK && sim.plan.wall.at(-1) <= 13 &&
        sim.plan.p.every(p => sunward(p) > 0)) return {from, to};
  }
  return null;
}
