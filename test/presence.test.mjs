import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';

test('the room distinguishes joining, one connected player, and a dropped connection', () => {
  const source = readFileSync(new URL('../presence.js', import.meta.url), 'utf8');
  let socket, retry, offline = false;
  class Socket {
    static OPEN = 1;
    constructor() {
      if (offline) throw new Error('Unavailable');
      socket = this;
      this.readyState = Socket.OPEN;
    }
    send() {}
    close() {}
    receive(data) { this.onmessage({data:JSON.stringify(data)}); }
  }
  const create = new Function('document', 'WebSocket', 'setTimeout', 'clearTimeout', source + '\nreturn createPresence;')(
    {querySelector:() => ({content:'ws://localhost/live'})}, Socket, fn => { retry = fn; }, () => { retry = null; });
  const states = [];
  const room = create(() => ({}), (players, id, status) => states.push(id ? players.length : status), () => {});
  room.join();
  assert.deepEqual(states, ['joining']);
  socket.receive({id:'me', now:Date.now()});
  socket.receive({players:[{id:'me'}]});
  assert.equal(states.at(-1), 1);
  socket.onclose();
  assert.equal(states.at(-1), 'offline');
  retry();
  socket.receive({id:'me', now:Date.now()});
  socket.receive({players:[{id:'me'}, {id:'other'}]});
  assert.equal(states.at(-1), 2);
  socket.onclose();
  room.leave();
  assert.equal(retry, null);
  offline = true;
  room.join();
  assert.equal(states.at(-1), 'offline');
});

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
  const ride = {name:'Apollo', from:25544, to:25544, start:0, end:0, jumps:7};
  a.send(JSON.stringify(ride));
  assert.equal((await receive(a)).players.length, 1);
  b.send(JSON.stringify({...ride, name:'Gemini'}));
  const [left, right] = await Promise.all([receive(a), receive(b)]);
  assert.deepEqual(left, right);
  assert.equal(left.players.length, 2);
  assert.equal(left.players[0].jumps, 7); // what the others see you glow by
  const old = await connect();
  old.send(JSON.stringify({...ride, name:'OldPage', jumps:undefined}));
  const [seen] = await Promise.all([receive(a), receive(b), receive(old)]);
  assert.equal(seen.players[2].jumps, 0);
  const left2 = [once(a, 'message'), once(b, 'message')];
  old.send(JSON.stringify({...ride, jumps:-1}));
  assert.equal((await once(old, 'close'))[0], 1008);
  await Promise.all(left2);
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
