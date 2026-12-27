import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';

const source = fs.readFileSync(new URL('../eva.js', import.meta.url), 'utf8');
const spring = new Function(source.slice(source.indexOf('function spring('),source.indexOf('const spineLoad='))+'return spring;')();

test('camera carries momentum after cutoff and settles across frame rates', () => {
  for(const fps of [24,30,60,120]){
    const follow=spring(5,.61), dt=1/fps;
    let position;
    for(let i=0;i<fps/4;i++) position=follow(1,dt);
    assert.ok(position>0 && position<1);
    assert.ok(follow(0,dt)>position);
    for(let i=0;i<fps*3;i++) position=follow(0,dt);
    assert.ok(Math.abs(position)<.001);
    assert.equal(follow(1,dt,true),0);
  }
});
const gripPose = new Function('T','V','m4',
  source.slice(source.indexOf('function gripPose('),source.indexOf('function holdRail(')) +
  'return gripPose;')(T,T.Vector3,new T.Matrix4());

test('the glove stays at its grip as the shoulder travels past the rail', () => {
  for (const side of [-1,1]) {
    const grip = new T.Vector3(side*.23,.2,.55);
    for (let i=0;i<=40;i++) {
      const shoulder = new T.Vector3(side*.273,.73-.09*Math.sin(i/15),.23+i*.008);
      const {rotation,bend} = gripPose(grip.clone().sub(shoulder),side);
      const glove = new T.Vector3(0,-.389,0).applyAxisAngle(new T.Vector3(1,0,0),bend)
        .add(new T.Vector3(0,-.302,0)).applyQuaternion(rotation).add(shoulder);
      assert.ok(glove.distanceTo(grip)<1e-6);
      assert.ok(bend<0 && bend>-Math.PI);
    }
  }
});
