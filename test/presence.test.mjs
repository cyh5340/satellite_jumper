import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import WebSocket from 'ws';

test('shared rides, jumps, invalid callsigns and departures', {timeout:10000}, async t => {
  const server = spawn(process.execPath, ['server.mjs'], {
    env: {...process.env, PORT:'0'}, windowsHide:true
  });
  t.after(() => server.kill());
  const [output] = await once(server.stdout, 'data');
  const url = 'ws://127.0.0.1:' + output.toString().trim().split(' ').pop() + '/live';
  const receive = async socket => JSON.parse((await once(socket, 'message'))[0]);
  async function connect() {
    const socket = new WebSocket(url);
    t.after(() => socket.terminate());
    const {id, now} = await receive(socket);
    assert.ok(id && now);
    return socket;
  }
  const a = await connect(), b = await connect();
  const ride = {name:'Apollo', from:25544, to:25544, start:0, end:0};
  a.send(JSON.stringify(ride));
  assert.equal((await receive(a)).players.length, 1);
  b.send(JSON.stringify({...ride, name:'Gemini'}));
  const [left, right] = await Promise.all([receive(a), receive(b)]);
  assert.deepEqual(left, right);
  assert.equal(left.players.length, 2);
  const start = Date.now();
  a.send(JSON.stringify({...ride, to:20580, start, end:start+1500}));
  assert.equal((await receive(b)).players[0].to, 20580);
  a.close();
  assert.deepEqual((await receive(b)).players, [right.players[1]]);
  b.send(JSON.stringify({...ride, name:'<invalid>'}));
  assert.equal((await once(b, 'close'))[0], 1008);
  await Promise.all(Array.from({length:100}, connect));
  const extra = new WebSocket(url);
  t.after(() => extra.terminate());
  assert.equal((await once(extra, 'close'))[0], 1013);
});
