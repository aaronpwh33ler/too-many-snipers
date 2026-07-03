// Too Many Snipers — static file server + WebSocket room relay for 2-player games.
// Run: npm install && npm start   → http://localhost:8080
// VS Bot works even if `ws` isn't installed; multiplayer needs it.

const http = require('http');
const fs = require('fs');
const path = require('path');

let WebSocketServer = null;
try { ({ WebSocketServer } = require('ws')); } catch (e) { /* ws not installed */ }

const PORT = process.env.PORT || 8080;
const PUB = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  if (urlPath === '/editor' || urlPath === '/editor/') urlPath = '/editor/index.html';
  // Custom maps committed to public/maps/ — the menu lists them from here.
  if (urlPath === '/api/maps') {
    fs.readdir(path.join(PUB, 'maps'), (err, files) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(err ? [] : files.filter((f) => f.endsWith('.json')).sort()));
    });
    return;
  }
  const filePath = path.join(PUB, path.normalize(urlPath));
  if (!filePath.startsWith(PUB)) { res.writeHead(403); res.end(); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---- Multiplayer rooms: host creates, friend joins with 4-letter code, server relays ----
if (WebSocketServer) {
  const wss = new WebSocketServer({ server });
  const rooms = new Map(); // code -> { host, guest }

  const makeCode = () => {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let code;
    do { code = Array.from({ length: 4 }, () => letters[(Math.random() * letters.length) | 0]).join(''); }
    while (rooms.has(code));
    return code;
  };

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch (e) { return; }

      if (msg.t === 'create') {
        const code = makeCode();
        ws.room = code; ws.isHost = true;
        rooms.set(code, { host: ws, guest: null });
        ws.send(JSON.stringify({ t: 'created', code }));
      } else if (msg.t === 'join') {
        const room = rooms.get((msg.code || '').toUpperCase());
        if (!room || room.guest) {
          ws.send(JSON.stringify({ t: 'joinfail', reason: room ? 'Room is full.' : 'Room not found.' }));
          return;
        }
        room.guest = ws;
        ws.room = (msg.code || '').toUpperCase(); ws.isHost = false;
        room.host.send(JSON.stringify({ t: 'paired' }));
        ws.send(JSON.stringify({ t: 'paired' }));
      } else if (msg.t === 'msg') {
        const room = rooms.get(ws.room);
        if (!room) return;
        const peer = ws.isHost ? room.guest : room.host;
        if (peer && peer.readyState === 1) peer.send(JSON.stringify({ t: 'msg', d: msg.d }));
      }
    });

    ws.on('close', () => {
      const room = rooms.get(ws.room);
      if (!room) return;
      const peer = ws.isHost ? room.guest : room.host;
      if (peer && peer.readyState === 1) peer.send(JSON.stringify({ t: 'peerleft' }));
      rooms.delete(ws.room);
    });
  });
}

server.listen(PORT, () => {
  console.log(`Too Many Snipers running at http://localhost:${PORT}`);
  if (!WebSocketServer) console.log('NOTE: `ws` not installed — VS Bot works, multiplayer disabled. Run: npm install');
});
