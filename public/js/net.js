// Two-player link. Same interface over two transports:
//   relay: the bundled Node server's WebSocket rooms (`npm start`)
//   direct: browser to browser over WebRTC, introduced by the public PeerJS
//           service. This is what makes friend matches work on static hosting.
// Only setup goes through PeerJS; game traffic flows between the players.

const PREFIX = 'too-many-snipers-10-'; // bump when old and new builds can't play together
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const newCode = () => Array.from({ length: 4 }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('');

let peerLib = null;
function loadPeerLib() {
  return (peerLib ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../lib/peerjs.min.js', import.meta.url).href;
    s.onload = () => resolve(window.peerjs.Peer);
    s.onerror = () => { peerLib = null; reject(new Error('Could not load the connection library.')); };
    document.head.append(s);
  }));
}

export class Net {
  constructor() {
    this.onMessage = null; // in-game messages from the other player
    this.onControl = null; // created / paired / joinfail / peerleft
    this.ws = this.peer = this.conn = null;
    this.closed = false;
  }

  async connect() {
    if (!(await this.tryRelay())) this.Peer = await loadPeerLib();
  }

  // Resolves false on static hosting, where nothing answers the socket.
  tryRelay() {
    if (/\.github\.io$/.test(location.hostname)) return Promise.resolve(false);
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
      let ws;
      try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`); } catch (e) { finish(false); return; }
      setTimeout(() => { if (!done) { finish(false); ws.close(); } }, 2500);
      ws.onopen = () => {
        if (done) return;
        this.ws = ws; finish(true);
        ws.onclose = () => this.control({ t: 'peerleft' });
      };
      ws.onerror = () => finish(false);
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.t === 'msg') this.onMessage?.(msg.d); else this.control(msg);
      };
    });
  }

  control(msg) { if (!this.closed) this.onControl?.(msg); }

  create() {
    if (this.ws) { this.raw({ t: 'create' }); return; }
    const code = newCode(), peer = this.open(PREFIX + code);
    let announced = false;
    peer.on('open', () => { if (!announced) { announced = true; this.control({ t: 'created', code }); } });
    peer.on('connection', (conn) => {
      if (this.conn) { conn.on('open', () => conn.close()); return; } // room is full
      this.adopt(conn);
    });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id') { peer.destroy(); this.create(); } // code already in use
      else if (!announced) this.control({ t: 'joinfail', reason: 'Could not reach the matchmaking service. Try again in a moment.' });
    });
  }

  join(code) {
    if (this.ws) { this.raw({ t: 'join', code }); return; }
    const peer = this.open();
    const fail = (reason) => { if (!this.paired && !this.closed) { this.control({ t: 'joinfail', reason }); this.close(); } };
    peer.on('open', () => { if (!this.conn) this.adopt(peer.connect(PREFIX + code, { reliable: true })); });
    peer.on('error', (e) => fail(e.type === 'peer-unavailable' ? 'Room not found. Check the code, and that your friend still has the game open.' : 'Could not reach the matchmaking service. Try again in a moment.'));
    setTimeout(() => fail('Found the room but could not connect. One of your networks may block direct play; try another Wi-Fi or mobile data.'), 25000);
  }

  open(id) {
    const peer = this.peer = id ? new this.Peer(id) : new this.Peer();
    // Phones drop the matchmaking socket while you are off texting the code.
    const wake = () => { if (!document.hidden && !this.conn && peer.disconnected && !peer.destroyed) peer.reconnect(); };
    peer.on('disconnected', () => setTimeout(wake, 800));
    document.addEventListener('visibilitychange', wake);
    addEventListener('pagehide', (e) => { if (!e.persisted) peer.destroy(); }); // tell the other side at once
    return peer;
  }

  adopt(conn) {
    this.conn = conn;
    conn.on('open', () => { this.paired = true; this.control({ t: 'paired' }); });
    conn.on('data', (d) => { let m; try { m = JSON.parse(d); } catch (e) { return; } this.onMessage?.(m); });
    conn.on('close', () => {
      if (this.paired) this.control({ t: 'peerleft' });
      else this.conn = null; // a failed attempt must not lock the room
    });
  }

  send(d) {
    if (this.ws) this.raw({ t: 'msg', d });
    else if (this.conn?.open) this.conn.send(JSON.stringify(d));
  }

  raw(obj) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }

  close() {
    this.closed = true;
    if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; }
    this.peer?.destroy();
  }
}
