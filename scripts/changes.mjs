// Which satellites no longer match their old orbit. Run at each refresh with the previous snapshot (the live site's
// data/objects.csv) and the new one: for each object with a newer element set, compute where the old elements put it
// at the new epoch and where the new ones do. A gap well beyond normal drift means it fired its thrusters (or its
// orbit was refitted); objects missing from the new list have usually re-entered. Appends one entry to the record.
// Usage: node scripts/changes.mjs old.csv new.csv record.json
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import * as SAT from 'satellite.js';

const KEEP = 28, LIST = 100; // runs kept (a week at one run every 6 hours); names kept per list, the rest counted
// ponytail: flat drift allowance; normal drift is a few km a day in low orbit and grows with solar activity.
export const moved = (km, days) => km > 20 + 10 * days;

const read = f => new Map(fs.readFileSync(f, 'utf8').trim().split('\n').slice(1).map(l => l.split(',')).map(f => [f[0], f]));
const rec = f => SAT.json2satrec({NORAD_CAT_ID: f[0], OBJECT_NAME: f[1], EPOCH: f[3], MEAN_MOTION: f[4], ECCENTRICITY: f[5],
  INCLINATION: f[6], RA_OF_ASC_NODE: f[7], ARG_OF_PERICENTER: f[8], MEAN_ANOMALY: f[9], BSTAR: f[10], MEAN_MOTION_DOT: f[11], MEAN_MOTION_DDOT: f[12]});

export function compare(a, b, at = new Date().toISOString()) {
  const out = {at, moved: [], gone: [], added: []};
  let newer = 0, older = 0;
  for (const [id, nf] of b) {
    const of = a.get(id);
    if (!of) { out.added.push(nf[1]); continue; }
    if (nf[3] < of[3]) older++;
    if (nf[3] <= of[3]) continue;
    newer++;
    const t = new Date(nf[3] + 'Z'), p = SAT.propagate(rec(of), t)?.position, q = SAT.propagate(rec(nf), t)?.position;
    if (!p || !q) continue;
    const km = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), days = (t - new Date(of[3] + 'Z')) / 864e5;
    if (moved(km, days)) out.moved.push({id: +id, name: nf[1], km: Math.round(km), hours: Math.round(days * 24)});
  }
  for (const [id, of] of a) if (!b.has(id)) out.gone.push({id: +id, name: of[1]});
  if (older > newer) return null; // the new file is the older one: a deploy of the repo's old copy, say
  out.moved.sort((x, y) => y.km - x.km);
  for (const k of ['moved', 'gone', 'added']) { out[k + 'Count'] = out[k].length; out[k] = out[k].slice(0, LIST); }
  return out.movedCount || out.goneCount || out.addedCount ? out : null;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [oldCsv, newCsv, file] = process.argv.slice(2);
  let record = [];
  try { record = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const run = fs.existsSync(oldCsv) ? compare(read(oldCsv), read(newCsv)) : null;
  if (run) record = [run, ...record].slice(0, KEEP);
  fs.writeFileSync(file, JSON.stringify(record));
  console.log(run ? `${run.movedCount} moved, ${run.goneCount} gone, ${run.addedCount} new` : 'nothing new');
}
