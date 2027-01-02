import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const {planCrossing,advanceCrossing,rockContact}=new Function('THREE','along',
  html.slice(html.indexOf('function planCrossing('),html.indexOf('function clearCrossing('))+
  'return {planCrossing,advanceCrossing,rockContact};')(THREE,(_,t)=>t/10);
const plan={n:5,phase:[0,1,1,1,1],t:[0,2,3,4,5],wall:[0,2,3,4,5],
  a:[[0,-1,0],[0,-10,0],[0,-10,25],[0,-10,50],[0,-10,100]]};
const flight=manual=>({sim:{C:manual},crossing:planCrossing(plan,manual)});
const deck=z=>new THREE.Vector3(0,-10,z);

test('lava crossing uses the planned burn and does not move with the player',()=>{
  const f=flight(true);
  assert.equal(f.crossing.rocks.length,2);
  advanceCrossing(f,4,deck(50));
  assert.equal(f.rockHit,true);
  const coast=flight(true);
  advanceCrossing(coast,4,deck(4));
  advanceCrossing(coast,5,deck(6));
  advanceCrossing(coast,6,deck(10));
  assert.ok(coast.crossing.left<0);
  advanceCrossing(coast,7,deck(50));
  assert.ok(!coast.rockHit);
});

test('a skipped frame cannot tunnel through a rock and a near miss stays safe',()=>{
  const v=(x,y)=>new THREE.Vector3(x,y,0);
  assert.ok(rockContact(v(-20,0),v(20,0),3));
  assert.ok(!rockContact(v(-20,4),v(20,4),3));
  assert.ok(!rockContact(v(6,0),v(6,0),3));
});

test('autopilot crosses after the rocks and routes without a burn have no crossing',()=>{
  const auto=flight(false);
  assert.ok(auto.crossing.rocks.every(r=>r.clears<4));
  assert.equal(planCrossing({...plan,phase:[0,0,0,0,0]},true),null);
});
