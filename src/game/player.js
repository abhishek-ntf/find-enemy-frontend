import { events, MSG } from '../multiplayer/network.js';

/**
 * Local player's health/alive state. damage() is the ONLY way health drops, and in multiplayer it must be
 * called from a server message (never from client-side hit detection) — the server owns damage and kills.
 */
export class PlayerState {
  constructor({ delay = 3, max = 100 } = {}) {
    Object.assign(this, { delay, max, health: max, alive: true, respawnIn: 0 });
    this.onDamage = this.onDeath = this.onRespawn = this.onTick = null;
  }
  damage(amount, attacker = null, weapon = null) {
    if (!this.alive || !(amount > 0)) return false;
    this.health = Math.max(0, this.health - amount);
    events.emit(MSG.DAMAGE, { amount, attacker, weapon, health: this.health });
    this.onDamage?.(amount, attacker);
    if (this.health <= 0) this._die(attacker, weapon);
    return true;
  }
  _die(attacker, weapon) {
    this.alive = false; this.respawnIn = this.delay;
    events.emit(MSG.DEATH, { attacker, weapon }); this.onDeath?.(attacker, weapon);
  }
  update(dt) {
    if (this.alive) return;
    this.respawnIn -= dt; this.onTick?.(this.respawnIn);
    if (this.respawnIn <= 0) this.respawn();
  }
  respawn() {
    this.alive = true; this.health = this.max; this.respawnIn = 0;
    events.emit(MSG.RESPAWN, {}); this.onRespawn?.();
  }
  reset() { this.alive = true; this.health = this.max; this.respawnIn = 0; }
}

/** Choose a spawn far from the given positions (random among the 5 best, so it isn't predictable). */
export function pickSpawn(spawns, avoid = []) {
  if (!avoid.length) return spawns[Math.floor(Math.random() * spawns.length)];
  const score = s => Math.min(...avoid.map(a => Math.hypot(s.x - a.x, s.z - a.z)));
  const ranked = [...spawns].sort((a, b) => score(b) - score(a)).slice(0, 5);
  return ranked[Math.floor(Math.random() * ranked.length)];
}
