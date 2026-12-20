// Checks a multiplayer room end to end: two guests join, one riding and one mid-jump, and each must see both.
//   node scripts/check_live.mjs                                  the local server (npm start)
//   node scripts/check_live.mjs wss://<your-worker>.workers.dev/live
const url = process.argv[2] ?? 'ws://localhost:8000/live', names = ['check-a', 'check-b'];
const join = (name, ride) => new Promise((done, fail) => {
  const ws = new WebSocket(url), t = setTimeout(() => fail(new Error(`${name} never saw both guests at ${url}`)), 10000);
  ws.onerror = () => fail(new Error(`${name} could not connect to ${url}`));
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) return ws.send(JSON.stringify({name, ...ride(m.now)}));
    if (names.every(n => m.players.some(p => p.name === n))) { clearTimeout(t); ws.close(); done(m.players); }
  };
});
const [players] = await Promise.all([
  join(names[0], () => ({from: 25544, to: 25544, start: 0, end: 0})), // riding the ISS
  join(names[1], now => ({from: 25544, to: 48274, start: now, end: now + 3000})), // jumping to Tiangong
]);
console.log(`ok: ${players.length} in the room at ${url}`);
