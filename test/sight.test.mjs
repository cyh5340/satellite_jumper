import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const createSight = new Function('THREE', 'flight', 'jumpV', 'fQi',
  html.slice(html.indexOf('const drift = {'), html.indexOf('function showAim()')) +
  'return {flightBearing, sightRotation};');
const v = (x,y,z) => new THREE.Vector3(x,y,z);

test('the chase view follows the target while preserving angular steering error', () => {
  const jump = {at: v(1,2,3), b: v(-100,300,400)};
  const frame = new THREE.Quaternion().setFromAxisAngle(v(0,1,0), .6);
  const {flightBearing, sightRotation} = createSight(THREE, {}, jump, frame);
  const target = jump.b.clone().sub(jump.at).normalize();
  const C = {ring: [0,0,-1], hold: [Math.sin(.2),0,-Math.cos(.2)]};
  const before = structuredClone(C);
  const aim = flightBearing(C,true);
  assert.ok(Math.abs(aim.angleTo(target) - .2) < 1e-10);
  assert.ok(v(...C.ring).applyQuaternion(frame).applyQuaternion(sightRotation).distanceTo(target) < 1e-10);
  assert.deepEqual(C,before);
  assert.ok(flightBearing(null,true).distanceTo(target) < 1e-10);
  assert.ok(flightBearing(C,false).distanceTo(v(...C.hold).applyQuaternion(frame)) < 1e-10);
  assert.equal(flightBearing(null,false),null);
});

test('on approach the sight switches to the grab point relative to the suit', () => {
  const near = {goal: [1,2,3], r: [5,5,3]};
  const {flightBearing} = createSight(THREE, {near}, {}, new THREE.Quaternion());
  const locked = {ring: [0,0,-1], hold: [0,0,-1]};
  assert.ok(flightBearing(locked,true).distanceTo(v(-.8,-.6,0)) < 1e-10);
});
