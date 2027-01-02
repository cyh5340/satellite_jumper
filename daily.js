// One shared UTC objective. The live sky and the player's route keep moving.
function createDailyChallenge(storage) {
  const key = 'jumper.wandering.daily.v1';
  const objectives = [
    {goal:'Visit 4 different satellites', target:4},
    {goal:'Jump 1,200 km in total', target:1200, unit:'km', credit:leg => Math.round(leg.km)},
    {goal:'2 jumps using ≤40% fuel each', target:2, credit:leg => Number(leg.fuelPct <= 40)},
    {goal:'2 jumps of at least 250 km', target:2, credit:leg => Number(leg.km >= 250)}
  ];
  if (storage === undefined) try { storage = window.localStorage; } catch { storage = null; }
  let epochDay, day, objective, progress, ids;

  function read() {
    if (!storage) return;
    let saved;
    try { saved = JSON.parse(storage.getItem(key)); } catch { return; }
    if (saved?.day !== day) return;
    if (!objective.credit) {
      if (!Array.isArray(saved.ids)) return;
      for (const id of saved.ids) {
        if (ids.size >= objective.target) break;
        if (Number.isSafeInteger(id) && id > 0) ids.add(id);
      }
      progress = ids.size;
    } else if (Number.isInteger(saved.progress) && saved.progress >= 0 && saved.progress <= objective.target) {
      progress = Math.max(progress, saved.progress);
    }
  }
  function today(now) {
    const n = Math.floor(now / 86400000);
    if (epochDay === n) return;
    epochDay = n;
    day = new Date(now).toISOString().slice(0, 10);
    objective = objectives[(n % objectives.length + objectives.length) % objectives.length];
    ids = new Set();
    progress = 0;
    read();
  }
  function current(now = Date.now()) {
    today(now);
    const {goal, target, unit} = objective;
    return {day, goal, target, unit, progress, complete:progress === target};
  }
  function land(leg, now = Date.now()) {
    today(now);
    read(); // include progress earned in another tab before saving this landing
    if (progress === objective.target || !Number.isSafeInteger(leg.id) || leg.id <= 0 ||
        !Number.isFinite(leg.km) || leg.km < 0 || !Number.isFinite(leg.fuelPct) || leg.fuelPct < 0) return false;
    if (objective.credit) progress = Math.min(objective.target, progress + objective.credit(leg));
    else {
      ids.add(leg.id);
      progress = ids.size;
    }
    try { storage?.setItem(key, JSON.stringify({day, progress, ids:[...ids]})); }
    catch { storage = null; } // keep tracking in memory if writes are blocked
    return progress === objective.target;
  }
  return {current, land, refresh(now = Date.now()) { today(now); read(); }};
}
