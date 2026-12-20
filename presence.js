// Only send changes of ride. Each browser propagates the shared NORAD IDs.
function createPresence(state, render, sync) {
  const configured = document.querySelector('meta[name="multiplayer"]').content;
  const endpoint = configured || new URL('/live', location.href).href.replace(/^http/, 'ws');
  let socket, self, retry, delay = 1000;
  function publish() {
    if (self && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(state()));
  }
  function leave() {
    clearTimeout(retry);
    self = null;
    socket?.close();
    socket = null;
    render([], null);
  }
  function join() {
    leave();
    if (!configured && location.hostname.endsWith('.github.io')) return;
    let ws;
    try { ws = socket = new WebSocket(endpoint); } catch { return; }
    ws.onmessage = event => {
      if (socket !== ws) return;
      const message = JSON.parse(event.data);
      if (message.id) {
        self = message.id;
        sync(message.now);
        publish();
      } else {
        delay = 1000;
        render(message.players, self);
      }
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      leave();
      retry = setTimeout(join, delay);
      delay = Math.min(delay * 2, 30000);
    };
  }
  return {join, leave, publish};
}
