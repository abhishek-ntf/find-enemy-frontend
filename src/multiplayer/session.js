import { events, MSG } from './network.js';

const MESSAGES = {
  welcome: 'onWelcome', respawn: 'onRespawn', correct: 'onCorrect', inv: 'onInv', fireDenied: 'onFireDenied', hit: 'onHit',
  damage: 'onDamage', shot: 'onShot', kill: 'onKill', pickupOk: 'onPickupOk', pickupDenied: 'onPickupDenied',
  matchStart: 'onMatchStart', matchEnd: 'onMatchEnd', lobby: 'onLobby', reload: 'onRemoteReload', shout: 'onShout',
};

/** Colyseus room connection: routes server messages and state changes to handlers, and forwards gameplay intent to the server. */
export class NetSession {
  /** clientFactory / reconnectDelayMs are injectable for tests; by default colyseus.js is loaded on first use. */
  constructor({ url, handlers, clientFactory, reconnectDelayMs = 2000 }) {
    this.url = url; this.h = handlers; this.client = null; this.room = null; this.myId = '';
    this.phase = 'lobby'; this.unsubs = []; this.acc = 0; this.epoch = 0; this.reconnectDelayMs = reconnectDelayMs;
    this.clientFactory = clientFactory || (async () => { const { Client } = await import('colyseus.js'); return new Client(url); });
  }
  async _client() { return (this.client ||= await this.clientFactory()); }
  /** Every open room, public and private. */
  async listRooms() { return (await (await this._client()).getAvailableRooms('ffa')) ?? []; }
  get connected() { return !!this.room; }

  /** mode: 'join' (roomId) | 'create' | 'quick' (public rooms only). */
  async connect({ mode = 'quick', roomId, name, gender, roomName, isPrivate, duration } = {}) {
    const client = await this._client(), opts = { name, ...(gender ? { gender } : {}), roomName, isPrivate, duration };
    if (mode === 'quick') opts.isPrivate = false;   // quick match stays on public rooms
    if (this.room) this.leave();   // one room at a time
    const room = mode === 'join' ? await client.joinById(roomId, opts)
      : mode === 'create' ? await client.create('ffa', opts) : await client.joinOrCreate('ffa', opts);
    this.attach(room); return room;
  }

  attach(room) {
    const old = this.room; if (old && old !== room) { this.epoch++; try { old.leave(); } catch { /* already closed */ } }   // never keep two rooms open
    this.unbind(); this.room = room; this.myId = room.sessionId;
    for (const [type, fn] of Object.entries(MESSAGES)) room.onMessage(type, m => this.h[fn]?.(m));
    // Gameplay intent -> server. The server decides every outcome.
    this.unsubs.push(
      events.on(MSG.FIRE, e => this.send('fire', { weapon: e.weapon, dir: e.dir })),
      events.on(MSG.RELOAD, e => this.send('reload', { weapon: e.weapon })),
      events.on(MSG.SWITCH, e => this.send('switch', { weapon: e.weapon })),
      events.on(MSG.DROP, () => this.send('drop', {})),
    );
    const bindState = () => {
      const st = room.state;
      st.players.onAdd((p, id) => { this.h.onPlayerAdd?.(id, p); p.onChange(() => this.h.onPlayerChange?.(id, p)); });
      st.players.forEach?.((p, id) => { this.h.onPlayerAdd?.(id, p); p.onChange(() => this.h.onPlayerChange?.(id, p)); });
      st.players.onRemove((p, id) => this.h.onPlayerRemove?.(id));
      st.pickups.onAdd((pk, id) => { this.h.onPickup?.(id, pk); pk.onChange(() => this.h.onPickup?.(id, pk)); });
      st.pickups.onRemove((pk, id) => this.h.onPickupRemove?.(id));
      st.listen('phase', v => { this.phase = v; this.h.onPhase?.(v); });
      st.listen('timeLeft', v => this.h.onTime?.(v));
      st.listen('hostId', v => this.h.onHost?.(v));
    };
    if (room.state && room.state.players) bindState(); else room.onStateChange.once(bindState);
    room.onLeave(code => this._left(room, code));
    room.onError?.((code, msg) => this.h.onError?.(`Connection error ${code}: ${msg}`));
    this.h.onStatus?.('connected');
  }
  unbind() { this.unsubs.forEach(u => u()); this.unsubs = []; }

  send(type, msg = {}) { this.room?.send(type, msg); }
  start() { this.send('start'); }
  sendPickup(id) { this.send('pickup', { id }); }
  sendShout(text) { this.send('shout', { text }); }
  /** Call every frame while the local player is playing; sends the movement state at 20 Hz. */
  tick(dt, getState) {
    if (!this.room) return;
    this.acc += dt; if (this.acc < 0.05) return; this.acc %= 0.05;
    const s = getState(); this.send('state', { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch, crouch: s.crouch });
  }

  /** Room closed or connection dropped. Ignored for rooms we already left or replaced. */
  async _left(room, code) {
    if (room !== this.room) return;
    this.unbind(); this.room = null; const epoch = this.epoch, token = room.reconnectionToken;
    if (code === 1000 || code === 4000) { this.h.onLeave?.(code, false); return; }           // closed cleanly / consented
    if (code >= 4001 && code <= 4009) { this.h.onLeave?.(code, true); return; }              // application-level kick (e.g. 4002 message flood): do not retry
    for (let i = 1; token && i <= 5; i++) {
      this.h.onStatus?.(`reconnecting (${i}/5)`);
      try { const r = await (await this._client()).reconnect(token); if (epoch !== this.epoch) { r.leave?.(); return; } this.attach(r); this.h.onStatus?.('reconnected'); return; }
      catch { await new Promise(r => setTimeout(r, this.reconnectDelayMs)); if (epoch !== this.epoch) return; }
    }
    this.h.onLeave?.(code, true);
  }
  /** User-initiated leave: silent (no onLeave callback), cancels any reconnect attempt in flight. */
  leave() { this.epoch++; this.unbind(); const r = this.room; this.room = null; this.phase = 'lobby'; this.myId = ''; try { r?.leave(); } catch { /* already closed */ } }
}
