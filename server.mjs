import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['tracker/index.html', 'text/html; charset=utf-8'],
  ['data/objects.csv', 'text/csv'],
  ['lib/vendor.js', 'text/javascript'],
  ['presence.js', 'text/javascript'],
  ['eva.js', 'text/javascript'],
  ['earth.js', 'text/javascript'],
  ['facts.js', 'text/javascript'],
  ['flight.js', 'text/javascript'],
  ['practice.js', 'text/javascript'],
  ['countries.js', 'text/javascript'],
  ['passport.js', 'text/javascript'],
  ['passport.css', 'text/css'],
  ['daily.js', 'text/javascript'],
  ['daily.css', 'text/css'],
  ['stops.js', 'text/javascript'],
  ['suit.js', 'text/javascript'],
  ['lava-music.js', 'text/javascript'],
  ['audio/lava.mp3', 'audio/mpeg'],
  ['radio.js', 'text/javascript'],
  ['data/bsc5.bin', 'application/octet-stream'],
  ...['day-jul','day-dec','night','clouds','topo'].map(kind => [`img/earth-${kind}.jpg`, 'image/jpeg']),
  ['img/sky-milkyway.jpg', 'image/jpeg'],
  ['img/jump.mp4', 'video/mp4']
]);
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/tracker') return res.writeHead(301, {Location:'/tracker/'}).end();
  const file = path.slice(1) + (path.endsWith('/') ? 'index.html' : '');
  if (!assets.has(file)) return res.writeHead(404).end();
  try {
    const bytes = await readFile(new URL(file, import.meta.url));
    // Media players may probe the first two bytes, then request a range on
    // seek or loop. Cloudflare serves those requests for its static assets.
    if (file === 'audio/lava.mp3') {
      res.setHeader('Accept-Ranges', 'bytes');
      const part = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      if (part) {
        const from = Number(part[1]), to = Math.min(Number(part[2] || bytes.length - 1), bytes.length - 1);
        if (from > to) return res.writeHead(416, {'Content-Range':'bytes */' + bytes.length}).end();
        return res.writeHead(206, {'Content-Type':assets.get(file), 'Content-Length':to - from + 1,
          'Content-Range':`bytes ${from}-${to}/${bytes.length}`}).end(bytes.subarray(from, to + 1));
      }
      res.setHeader('Content-Length', bytes.length);
    }
    res.writeHead(200, {'Content-Type':assets.get(file)}).end(bytes);
  } catch { res.writeHead(500).end(); }
});

const room = new WebSocketServer({server, path:'/live', maxPayload:512});
const players = new Map();
function broadcast() {
  const data = JSON.stringify({players:[...players.values()]});
  for (const socket of players.keys()) {
    if (socket.bufferedAmount > 1e6) socket.terminate();
    else if (socket.readyState === WebSocket.OPEN) socket.send(data);
  }
}
room.on('connection', socket => {
  // ponytail: one global cap; add per-IP limits (behind the host's proxy) if one visitor fills the room
  if (room.clients.size > 100) return socket.close(1013);
  const id = randomUUID();
  socket.alive = true;
  const joinTimeout = setTimeout(() => socket.terminate(), 15000);
  socket.on('error', () => socket.terminate());
  socket.on('pong', () => { socket.alive = true; });
  socket.send(JSON.stringify({id, now:Date.now()}));
  let last = 0, burst = 0;
  socket.on('message', bytes => {
    const now = Date.now();
    if (now - last > 1000) { last = now; burst = 0; }
    if (++burst > 10) return socket.close(1008);
    let data;
    try { data = JSON.parse(bytes); } catch { return socket.close(1007); }
    const {name, from, to, start, end, jumps = 0} = data ?? {}; // jumps: optional, as pages loaded before it was added do not send it
    const validId = n => Number.isSafeInteger(n) && n > 0 && n < 1e9;
    if (typeof name !== 'string' || !/^[a-z0-9_-]{1,16}$/i.test(name) ||
        !validId(from) || !validId(to) || !Number.isSafeInteger(jumps) || jumps < 0 || !Number.isFinite(start) || !Number.isFinite(end) ||
        (from !== to && !(end > start && end - start <= 20000 && Math.abs(start-now) < 30000)))
      return socket.close(1008);
    clearTimeout(joinTimeout);
    players.set(socket, {id, name, from, to, start, end, jumps});
    broadcast();
  });
  socket.on('close', () => { clearTimeout(joinTimeout); if (players.delete(socket)) broadcast(); });
});
setInterval(() => {
  for (const socket of room.clients) {
    if (!socket.alive) socket.terminate();
    else { socket.alive = false; socket.ping(); }
  }
}, 25000).unref();
server.listen(Number(process.env.PORT ?? 8000), () => console.log('Listening on', server.address().port));
