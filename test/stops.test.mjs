import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ThreeStops = new Function(readFileSync(new URL('../stops.js', import.meta.url),'utf8') + '\nreturn ThreeStops;')();

test('Three Stops credits only new landings and counts fuel on every leg', () => {
  const run = new ThreeStops(0);
  assert.equal(run.dock(1, 3), true);
  assert.equal(run.dock(0, 2), false);
  assert.equal(run.dock(1, 1), false);
  run.dock(2, 3);
  assert.equal(run.complete, false);
  run.dock(3, 2);
  assert.equal(run.complete, true);
  assert.equal(run.spent, 11);
  assert.equal(run.legs.length, 5);
});

const candidates = [1,2,3,4,5].map(i => ({i, dv:i}));
function compare(run, cost) {
  const scan = run.compare(candidates, 10, i => i, cost, 1024);
  let result;
  do { result = scan.next(); } while (!result.done);
  return result.value;
}
test('route forecast excludes previous stops, departure, destination and unaffordable exits', () => {
  const run = new ThreeStops(0);
  run.dock(1, 2);
  const pair = compare(run,(i,from) => {
    assert.ok(i > 1 && i !== from);
    return i === 6 ? 6 : from === 3 && i === 7 ? 7 : 9;
  });
  assert.deepEqual(pair, [{i:2,dv:2,exits:1},{i:3,dv:3,exits:2}]);
});
test('ties favor the lowest cost and the last stop needs no onward scan', () => {
  const run = new ThreeStops(0);
  assert.deepEqual(compare(run, () => Infinity), [{i:1,dv:1,exits:0}]);
  run.dock(1, 1);
  run.dock(2, 2);
  assert.deepEqual(compare(run, () => assert.fail()), [{i:3,dv:3}]);
});
