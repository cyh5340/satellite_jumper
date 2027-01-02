import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../daily.js', import.meta.url), 'utf8');
const createDailyChallenge = new Function(source + '\nreturn createDailyChallenge;')();
const visits = Date.UTC(2024, 9, 4), distance = Date.UTC(2024, 9, 5);
const economy = Date.UTC(2024, 9, 6), longJumps = Date.UTC(2024, 9, 7);
const jump = (id, km = 300, fuelPct = 30) => ({id, km, fuelPct});
const key = 'jumper.wandering.daily.v1';
function memory(raw = null) {
  return {
    getItem: name => name === key ? raw : null,
    setItem(name, value) { if (name === key) raw = value; }
  };
}

test('distinct destinations count once across tabs and reloads until the next UTC day', () => {
  const store = memory(), a = createDailyChallenge(store), b = createDailyChallenge(store);
  assert.equal(a.current(visits).target, 4);
  assert.equal(b.current(visits).progress, 0);
  assert.equal(a.land(jump(1), visits), false);
  b.land(jump(2), visits);
  a.land(jump(2), visits);
  const reloaded = createDailyChallenge(store);
  assert.equal(reloaded.current(visits).progress, 2);
  reloaded.land(jump(3), visits);
  assert.equal(b.land(jump(4), distance - 1), true);
  assert.equal(a.land(jump(5), distance - 1), false);
  assert.equal(createDailyChallenge(store).current(distance - 1).complete, true);
  const next = b.current(distance);
  assert.equal(next.day, '2024-10-05');
  assert.equal(next.progress, 0);
  assert.equal(next.complete, false);
  assert.notEqual(next.goal, a.current(visits).goal);
  b.land(jump(1), Date.UTC(2024, 9, 8));
  assert.equal(b.current(Date.UTC(2024, 9, 8)).progress, 1);
});

test('distance adds rounded legs and caps progress at 1,200 km', () => {
  const daily = createDailyChallenge(null);
  daily.land(jump(1, 425.6), distance);
  daily.land(jump(2, 500.6), distance);
  assert.equal(daily.current(distance).progress, 927);
  assert.equal(daily.land(jump(3, 400), distance), true);
  assert.equal(daily.current(distance).progress, 1200);
  assert.equal(daily.land(jump(4), distance), false);
});

test('fuel and long-jump challenges include their exact thresholds', () => {
  const daily = createDailyChallenge(null);
  for (const [day, miss, hit] of [[economy, jump(1, 500, 40.1), jump(2, 100, 40)],
    [longJumps, jump(1, 249), jump(2, 250)]]) {
    daily.land(miss, day);
    assert.equal(daily.current(day).progress, 0);
    assert.equal(daily.land(hit, day), false);
    assert.equal(daily.current(day).progress, 1);
    assert.equal(daily.land(jump(3), day), true);
    assert.equal(daily.current(day).complete, true);
  }
});

test('invalid landing measurements do not corrupt the current goal', () => {
  const daily = createDailyChallenge(null);
  for (const invalid of [jump(null), jump(-1), jump(3, -10), jump(3, NaN), jump(4, 500, Infinity)]) {
    assert.equal(daily.land(invalid, distance), false);
  }
  assert.equal(daily.current(distance).progress, 0);
  assert.equal(daily.land(jump(3, 1250), distance), true);
});

test('corrupt or outdated saves cannot grant a daily completion', () => {
  for (const raw of ['{', 'null', '{"day":"2024-10-05","progress":-1}', '{"day":"2024-10-05","progress":1201}',
    '{"day":"2024-10-05","progress":"1200"}', '{"day":"2024-10-01","progress":1200}']) {
    const daily = createDailyChallenge(memory(raw));
    assert.equal(daily.current(distance).progress, 0);
    daily.land(jump(1), distance);
    assert.equal(daily.current(distance).progress, 300);
  }
  const badIds = memory('{"day":"2024-10-04","progress":4,"ids":[1,1,-2,null,"3"]}');
  assert.equal(createDailyChallenge(badIds).current(visits).progress, 1);
});

test('blocked reads or full storage still allow progress for the current session', () => {
  const fail = () => { throw new Error('Storage unavailable'); };
  for (const getItem of [fail, () => null]) {
    const daily = createDailyChallenge({getItem, setItem:fail});
    assert.equal(daily.land(jump(1), economy), false);
    assert.equal(daily.land(jump(2), economy), true);
    assert.equal(daily.current(economy).complete, true);
  }
});
