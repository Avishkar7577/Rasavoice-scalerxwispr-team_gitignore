import { WebSocketServer, WebSocket } from 'ws';
import { handleLiveUpgrade } from './liveProxy.js';

let wss = null;

export function initWebSocket(server) {
  wss = new WebSocketServer({ noServer: true });
  const liveWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', 'http://localhost');
    if (url.pathname === '/ws/live') {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        handleLiveUpgrade(ws, url);
      });
    } else if (url.pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    ws.clientRole = url.searchParams.get('role') || 'unknown';
    ws.tableNumber = url.searchParams.get('table') || null;

    ws.send(
      JSON.stringify({
        type: 'CONNECTED',
        payload: { role: ws.clientRole, table: ws.tableNumber, timestamp: new Date().toISOString() },
      })
    );

    ws.on('error', () => {
      // ignore client socket errors
    });
  });

  return wss;
}

export function broadcast(type, payload) {
  if (!wss) return;
  const message = JSON.stringify({ type, payload, timestamp: new Date().toISOString() });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}
