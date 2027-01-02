// Only send changes of ride. Each browser propagates the shared NORAD IDs.
function createPresence(state, render, sync) {
  const configured = document.querySelector('meta[name="multiplayer"]').content;
  const endpoint = configured || new URL('/live', location.href).href.replace(/^http/, 'ws');
  let socket, self, retry, delay = 1000;
  function publish() {
    if (self && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(state()));
  }
  function leave(status = 'offline') {
    clearTimeout(retry);
    self = null;
    socket?.close();
    socket = null;
    render([], null, status);
  }
  function join() {
    leave('joining');
    connect();
  }
  function connect() {
    let ws;
    try { ws = socket = new WebSocket(endpoint); } catch { leave(); return; }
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
      retry = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30000);
    };
  }
  return {join, leave, publish};
}
