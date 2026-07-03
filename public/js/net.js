// Thin WebSocket client. The server just pairs two players and relays messages.

export class Net {
  constructor() {
    this.ws = null;
    this.onMessage = null;   // in-game messages from the other player
    this.onControl = null;   // created / paired / joinfail / peerleft
  }

  connect() {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}`);
      ws.onopen = () => { this.ws = ws; resolve(); };
      ws.onerror = () => reject(new Error('Could not reach the game server.'));
      ws.onclose = () => { if (this.onControl) this.onControl({ t: 'peerleft' }); };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.t === 'msg') { if (this.onMessage) this.onMessage(msg.d); }
        else if (this.onControl) this.onControl(msg);
      };
    });
  }

  create() { this.raw({ t: 'create' }); }
  join(code) { this.raw({ t: 'join', code }); }
  send(d) { this.raw({ t: 'msg', d }); }

  raw(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  close() {
    if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; }
  }
}
