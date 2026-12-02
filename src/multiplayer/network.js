/**
 * Multiplayer-facing interface (Phase 5 prep). Gameplay code emits intent events; a Colyseus client
 * (Phase 6-7) will subscribe and forward them. Clients only send INPUT/INTENT; the server decides
 * hits, damage, kills, ammo and pickups. Nothing here simulates other players.
 */
export const MSG = { STATE: 'state', FIRE: 'fire', RELOAD: 'reload', SWITCH: 'switch', PICKUP: 'pickup', DROP: 'drop', DAMAGE: 'damage', DEATH: 'death', RESPAWN: 'respawn', KILL: 'kill' };

class Bus {
  constructor() { this.h = {}; }
  on(type, fn) { (this.h[type] ||= []).push(fn); return () => { this.h[type] = this.h[type].filter(f => f !== fn); }; }
  emit(type, data) { for (const fn of this.h[type] || []) fn(data); }
}
export const events = new Bus();

/** Position/rotation/weapon snapshot for sync: { t, x, y, z, yaw, pitch, crouch, onGround, weapon }. */
export const snapshot = (controls, weapons) => ({ t: performance.now(), ...controls.getState(), weapon: weapons.cur });

/** Calls send(MSG.STATE, snapshot) at a fixed rate (default 20 Hz). Pass room.send.bind(room) later. */
export class StateSync {
  constructor(getSnapshot, send, hz = 20) { Object.assign(this, { getSnapshot, send, every: 1 / hz, acc: 0 }); }
  tick(dt) { this.acc += dt; if (this.acc >= this.every) { this.acc %= this.every; this.send(MSG.STATE, this.getSnapshot()); } }
}
