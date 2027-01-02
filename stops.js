// A live route starts at the current perch. Refills never reduce its cost.
class ThreeStops {
  constructor(start) {
    this.visited = new Set([start]);
    this.legs = [];
    this.spent = 0;
  }
  get count() { return this.visited.size - 1; }
  get complete() { return this.count === 3; }
  dock(i, burn, accuracy) {
    const fresh = !this.visited.has(i);
    this.visited.add(i);
    this.spent += burn;
    this.legs.push({i, burn, accuracy, fresh});
    return fresh;
  }

  // Candidates arrive sorted by immediate cost. Spread the catalog scans
  // across frames. Never advertise a partially counted destination.
  *compare(candidates, fuel, arrival, exitCost, size) {
    const choices = candidates.filter(c => !this.visited.has(c.i) && !c.far).slice(0, 4);
    if (this.count === 2 || choices.length < 2) return choices.slice(0, 1);
    const estimates = [];
    for (const c of choices) {
      const origin = arrival(c.i);
      if (!origin) continue;
      let exits = 0;
      for (let i = 0; i < size; i++) {
        if (i !== c.i && !this.visited.has(i) && exitCost(i, origin) <= fuel - c.dv) exits++;
        if (i % 512 === 511) yield;
      }
      estimates.push({...c, exits});
    }
    const [cheap, ...others] = estimates;
    if (!cheap) return [];
    const wider = others.reduce((best, c) => c.exits > best.exits ? c : best, cheap);
    return wider === cheap ? [cheap] : [cheap, wider];
  }
}
