import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../countries.js', import.meta.url), 'utf8');
const countryAt = new Function(source + '\nreturn countryAt;')();

test('docking subpoints include islands, enclaves and both sides of the date line', () => {
  assert.equal(countryAt(48.86, 2.35), 'France');
  assert.equal(countryAt(-23.55, -46.64), 'Brazil');
  assert.equal(countryAt(35.67, 139.67), 'Japan');
  assert.equal(countryAt(-29.5, 28.3), 'Lesotho');
  assert.equal(countryAt(-30, 26), 'South Africa');
  assert.equal(countryAt(66, -178), 'Russia');
  assert.equal(countryAt(66, 179), 'Russia');
  assert.equal(countryAt(66, 182), countryAt(66, -178));
});

test('open ocean and invalid points do not award a country', () => {
  assert.equal(countryAt(0, -154), null);
  assert.equal(countryAt(0, 0), null);
  assert.equal(countryAt(92, 0), null);
  assert.equal(countryAt(0, NaN), null);
  assert.equal(countryAt(null, 0), null);
});
