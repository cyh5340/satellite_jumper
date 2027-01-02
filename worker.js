// Cloudflare Worker: the site's files are served as static assets (wrangler.jsonc), and /live runs the multiplayer
// room that server.mjs runs under Node, with the same messages and checks (keep the two in step), in one Durable
// Object. WebSocket Hibernation lets the room sleep between messages, so riding without jumping costs nothing.
import {DurableObject} from 'cloudflare:workers';

export default {
  fetch(req, env) { // only requests that match no file get here
    // /where: this connection's rough location from Cloudflare's IP geolocation, so pages can place you without a
    // permission prompt. Computed per request, never stored or logged.
    if (new URL(req.url).pathname === '/where') {
      const {latitude, longitude, city} = req.cf ?? {};
      return Response.json(latitude ? {lat: +latitude, lon: +longitude, city} : {}, {headers: {'Cache-Control': 'no-store'}});
    }
    if (new URL(req.url).pathname !== '/live' || req.headers.get('Upgrade') !== 'websocket') return new Response('Not found', {status: 404});
    return env.ROOM.get(env.ROOM.idFromName('room')).fetch(req);
  }
};

export class Room extends DurableObject {
  async fetch() {
    const [client, socket] = Object.values(new WebSocketPair()), now = Date.now();
    this.ctx.acceptWebSocket(socket);
    // ponytail: one global cap; add per-IP limits (CF-Connecting-IP) if one visitor fills the room
    if (this.ctx.getWebSockets().length > 100) socket.close(1013, 'Room full');
    else {
      const id = crypto.randomUUID();
      socket.serializeAttachment({id, joined: now});
      socket.send(JSON.stringify({id, now}));
      if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(now + 15000);
    }
    return new Response(null, {status: 101, webSocket: client});
  }
  webSocketMessage(socket, text) {
    const s = socket.deserializeAttachment(), now = Date.now();
    if (now - (s.last ?? 0) > 1000) { s.last = now; s.burst = 0; }
    if (++s.burst > 10 || typeof text !== 'string' || text.length > 512) return socket.close(1008, 'Too much');
    let data;
    try { data = JSON.parse(text); } catch { return socket.close(1007, 'Not JSON'); }
    const {name, from, to, start, end, jumps = 0} = data ?? {}; // jumps: optional, as pages loaded before it was added do not send it
    const validId = n => Number.isSafeInteger(n) && n > 0 && n < 1e9;
    if (typeof name !== 'string' || !/^[a-z0-9_-]{1,16}$/i.test(name) ||
        !validId(from) || !validId(to) || !Number.isSafeInteger(jumps) || jumps < 0 || !Number.isFinite(start) || !Number.isFinite(end) ||
        (from !== to && !(end > start && end - start <= 20000 && Math.abs(start - now) < 30000)))
      return socket.close(1008, 'Bad ride');
    s.player = {id: s.id, name, from, to, start, end, jumps};
    socket.serializeAttachment(s);
    this.broadcast();
  }
  webSocketClose(socket) {
    try { socket.close(); } catch {} // already closed where the runtime answers the close itself
    this.broadcast(socket);
  }
  webSocketError(socket) { this.broadcast(socket); }
  async alarm() { // close sockets that sent no valid ride within 15 s of joining, as server.mjs does
    const now = Date.now(); let waiting = false;
    for (const socket of this.ctx.getWebSockets()) {
      const s = socket.deserializeAttachment();
      if (!s || s.player) continue;
      if (now - s.joined >= 15000) socket.close(1008, 'No ride'); else waiting = true;
    }
    if (waiting) await this.ctx.storage.setAlarm(now + 5000);
  }
  broadcast(gone) {
    const sockets = this.ctx.getWebSockets().filter(w => w !== gone);
    const data = JSON.stringify({players: sockets.map(w => w.deserializeAttachment()?.player).filter(Boolean)});
    for (const w of sockets) try { w.send(data); } catch {}
  }
}
