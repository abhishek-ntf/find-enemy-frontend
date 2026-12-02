import { events, MSG } from '../multiplayer/network.js';

/** FFA match state: timer, per-player kills/deaths, ranking. In multiplayer, applyServerState() replaces local values. */
export class Match {
  constructor({ duration = 600 } = {}) {
    this.duration = duration; this.timeLeft = duration; this.ended = false;
    this.players = new Map(); this.onKill = null; this.onEnd = null;
  }
  addPlayer(id, name) { this.players.set(id, { id, name, kills: 0, deaths: 0 }); }
  removePlayer(id) { this.players.delete(id); }
  /** victim died; killerId null/self = environment or suicide (no kill awarded). */
  recordDeath(victimId, killerId = null, weapon = null) {
    const victim = this.players.get(victimId); if (victim) victim.deaths++;
    const killer = killerId && killerId !== victimId ? this.players.get(killerId) : null; if (killer) killer.kills++;
    const info = { victim, killer, weapon }; this.onKill?.(info); events.emit(MSG.KILL, { victim: victim?.id, killer: killer?.id, weapon });
  }
  ranking() { return [...this.players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name)); }
  update(dt) {
    if (this.ended) return;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft === 0) { this.ended = true; this.onEnd?.(); }
  }
  restart() { this.timeLeft = this.duration; this.ended = false; for (const p of this.players.values()) p.kills = p.deaths = 0; }
  applyServerState({ timeLeft, players }) {
    this.timeLeft = timeLeft; this.players = new Map(players.map(p => [p.id, { ...p }]));
    if (timeLeft <= 0 && !this.ended) { this.ended = true; this.onEnd?.(); }
  }
}
