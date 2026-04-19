// Shared WebSocket send utility — lets any component send messages to the server
// without prop-drilling through the hook.

let _ws: WebSocket | null = null;

export function registerWs(ws: WebSocket) {
  _ws = ws;
}

export function wsSend(data: object) {
  if (_ws && _ws.readyState === WebSocket.OPEN) {
    _ws.send(JSON.stringify(data));
  }
}
