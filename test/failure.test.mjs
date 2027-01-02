import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const {timeoutFeedback, rockFeedback, fuelFeedback} = new Function(
  ['TANK', 'STAY', 'pct'].map(key => html.match(new RegExp('const ' + key + ' = .+'))[0]).join('\n') +
  '\n' + html.slice(html.indexOf('function timeoutFeedback('), html.indexOf('function rescue(')) +
  'return {timeoutFeedback, rockFeedback, fuelFeedback};'
)();

test('timer distinguishes aim progress, no escape, fuel shortage and an idle launch', () => {
  const aiming = timeoutFeedback({fill:.486}, 5, 7, true);
  assert.equal(aiming.reason, 'aiming');
  assert.match(aiming.fact, /48%/);
  const gap = timeoutFeedback(null, 8.5, 6.8, false);
  assert.equal(gap.reason, 'fuel-gap');
  assert.match(gap.fact, /50\.0%.*10\.0% short/);
  assert.doesNotMatch(timeoutFeedback(null, 8.5, 8.499, false).fact, /0\.0% short/);
  assert.equal(timeoutFeedback(null, Infinity, 5, true).reason, 'no-route');
  const idle = timeoutFeedback(null, 3, 10, false);
  assert.equal(idle.reason, 'timeout');
  assert.doesNotMatch(idle.tip, /drag|aim/);
});

test('the expiry scan includes only usable, unused satellites and keeps expensive ones off the HUD', () => {
  const scan = new Function('costs', `
    const phase='play', N=costs.length, fuel=2, TANK=17, flight=null, plat=0, aiming=null, geo=null;
    const ST=new Float32Array(N), BASE=new Float32Array(N), used=new Set([1]);
    BASE[2]=4;
    let cands;
    const reachOf = i => costs[i] == null ? null : {i,dv:costs[i]};
    ${html.match(/function updateReach\([\s\S]*?\n\}/)[0]}
    return {cost:updateReach(0), cands};
  `);
  assert.deepEqual(scan([0, .1, .2, 8, 4, null]), {cost:4, cands:[]});
  assert.deepEqual(scan([0, .1, .2, null]), {cost:Infinity, cands:[]});
  assert.deepEqual(scan([0, .1, .2, 8, 1]), {cost:1, cands:[{i:4,dv:1}]});
});

test('rock impact uses recorded engine output before impact, even if thrust was later released', () => {
  const off = [0,0,0], on = [-3,0,0];
  const f = {crossing:{until:4, left:1}, sim:{burn:false, t:[0,1,2,3,4], push:[off,off,on,off,off]}};
  assert.match(rockFeedback(f).fact, /engine fired 3\.0 s/);
  f.sim.burn = true;
  f.sim.push = [off,off,off,off,on];
  assert.doesNotMatch(rockFeedback(f).fact, /engine fired/);
  assert.match(rockFeedback(f).fact, /impact.*3\.0 s.*4\.0 s/);
});

test('running dry compares the original estimate with the launch supply, including reroutes', () => {
  const flight = {fuel:8.5, sim:{need:6.8, C:{}}, wild:true, cheaper:3.4};
  const feedback = fuelFeedback(flight);
  assert.match(feedback.fact, /Original route.*40\.0%.*50\.0%/);
  assert.match(feedback.tip, /20\.0%/);
  assert.equal(fuelFeedback(flight, true).reason, 'reentry');
  assert.equal(fuelFeedback(null).reason, 'jets');
});

test('returning to a solo launch preserves a viable choice and never scores an interrupted loss', () => {
  const resume = new Function('targets', `
    const STAY = 15, perch = {}, simNow = () => 0, tRel = ms => ms;
    let cands = [], pausedTargets = [3], aiming = {i:3}, stay = 6, prompt, run;
    const updateReach = () => cands = targets.map(i => ({i}));
    const toast = message => prompt = message;
    const askLava = title => prompt = title;
    const newRun = key => run = key;
    ${html.match(/function resumeLaunch\([\s\S]*?\n\}/)[0]}
    resumeLaunch();
    return {stay, aiming, pausedTargets, prompt, run};
  `);
  const unchanged = resume([2,3]);
  assert.equal(unchanged.stay, 6);
  assert.equal(unchanged.aiming.i, 3);
  assert.equal(unchanged.pausedTargets, null);
  const changed = resume([2]);
  assert.equal(changed.stay, 15);
  assert.equal(changed.aiming, null);
  assert.equal(changed.run, undefined);
  const empty = resume([]);
  assert.equal(empty.run, 'lava', 'keep the retry dialog in Lava until the player chooses Wandering');
  assert.equal(empty.prompt, 'Launch interrupted');
});
