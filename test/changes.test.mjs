import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compare} from '../scripts/changes.mjs';

const row = fs.readFileSync(new URL('../data/objects.csv', import.meta.url), 'utf8').split('\n')[1].split(',');
const at = (f, epoch) => [f[0], [...f.slice(0, 3), epoch, ...f.slice(4)]];
const later = new Date(new Date(row[3] + 'Z').getTime() + 6 * 36e5).toISOString().slice(0, -1);

test('the change record flags moved, gone and new satellites, and skips a snapshot that is not newer', () => {
  const a = new Map([[row[0], row]]), other = ['999999', 'TEST', ...row.slice(2)];
  assert.equal(compare(a, new Map(a)), null, 'same data: nothing to record');
  // Same elements stamped 6 hours later put it 6 hours further round its orbit: thousands of km off, so it moved.
  const run = compare(a, new Map([at(row, later), [other[0], other]]));
  assert.equal(run.movedCount, 1); assert.ok(run.moved[0].km > 1000); assert.deepEqual(run.added, ['TEST']);
  assert.deepEqual(compare(new Map([[row[0], row], [other[0], other]]), new Map([at(row, later)])).gone, [{id: 999999, name: 'TEST'}]);
  assert.equal(compare(new Map([at(row, later)]), a), null, 'an older snapshot is not a change');
});
