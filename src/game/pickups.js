import * as THREE from 'three';
import { WEAPONS } from './weaponConfig.js';
import { buildWeaponModel, isArmPart } from './weaponModels.js';

import { PICKUP_SPAWNS } from './layout.js';
export { PICKUP_SPAWNS };
const RANGE = 2.3, RESPAWN = 25, DROP_DELAY = 1.0;

export class Pickups {
  constructor(scene, { weapons, hud, sfx, fx, remote = false }) {
    Object.assign(this, { scene, weapons, hud, sfx, fx, remote }); this.sendPickup = null; this.byUid = new Map();
    this.items = []; this.near = null; this.group = new THREE.Group(); scene.add(this.group);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ringGeo = new THREE.RingGeometry(0.55, 0.7, 32).rotateX(-Math.PI / 2);
    if (!remote) for (const [x, z, id] of PICKUP_SPAWNS) this.add(id, x, 0, z, { respawn: RESPAWN });
  }
  add(id, x, y, z, { respawn = Infinity, ammo = null, delay = 0, uid = null } = {}) {
    const root = new THREE.Group(), model = buildWeaponModel(id);
    model.traverse(o => { if (o.isMesh && isArmPart(o)) o.visible = false; });
    model.scale.setScalar(1.6); model.rotation.y = Math.PI / 2; root.add(model);
    const ring = new THREE.Mesh(this.ringGeo, this.ringMat); ring.position.y = 0.04; this.group.add(ring);
    root.position.set(x, y + 0.9, z); ring.position.set(x, y + 0.04, z); this.group.add(root);
    const item = { uid, id, root, ring, model, baseY: y, respawn, ammo, taken: false, timer: 0, delay, phase: Math.random() * 6 };
    this.items.push(item); return item;
  }
  /** Drop the weapon described by info {id, mag, reserve} just in front of the player. */
  spawnDrop(info, pos, yaw) {
    const x = pos.x - Math.sin(yaw) * 1.3, z = pos.z - Math.cos(yaw) * 1.3;
    this.add(info.id, x, pos.y, z, { ammo: { mag: info.mag, reserve: info.reserve }, delay: DROP_DELAY });
  }
  _remove(item) { this.group.remove(item.root, item.ring); this.items.splice(this.items.indexOf(item), 1); }

  update(dt, time, p) {
    let best = null, bd = RANGE;
    for (const it of this.items) {
      if (it.delay > 0) it.delay -= dt;
      if (it.taken) { if (!this.remote) { it.timer -= dt; if (it.timer <= 0) { it.taken = false; it.root.visible = it.ring.visible = true; } } continue; }
      it.root.rotation.y = time * 1.4 + it.phase; it.root.position.y = it.baseY + 0.9 + Math.sin(time * 2 + it.phase) * 0.08;
      const d = Math.hypot(it.root.position.x - p.x, it.root.position.z - p.z);
      if (d < bd && Math.abs(it.baseY - p.y) < 2.2 && it.delay <= 0) { best = it; bd = d; }
    }
    if (best !== this.near) { this.near = best; this.hud.prompt(best ? `${matchMedia('(pointer:coarse)').matches ? 'Tap PICK' : 'Press E'} to Pick Up ${WEAPONS[best.id].name}` : null); }
  }
  /** Server-validated in multiplayer; locally guarded by the `taken` flag so one item can't be taken twice. */
  tryPickup() {
    const it = this.near; if (!it || it.taken) return false;
    if (this.remote) { this.sendPickup?.(it.uid); return true; }   // server validates; result arrives as pickupOk / inv
    const res = this.weapons.give(it.id, it.ammo);
    if (res === 'full') { this.hud.notify(`${WEAPONS[it.id].name} ammo full`); return false; }
    it.taken = true; this.sfx.pickup(); this.fx.burst(it.root.position, 0xffc040);
    this.hud.notify(res === 'new' ? `Picked up ${WEAPONS[it.id].name}` : `+ ammo (${WEAPONS[it.id].name})`);
    if (res === 'new') this.weapons.select(it.id);
    if (it.respawn === Infinity) this._remove(it); else { it.timer = it.respawn; it.root.visible = it.ring.visible = false; }
    this.near = null; this.hud.prompt(null); return true;
  }

  /** Switch between local spawns (offline practice) and server-mirrored items (online). Clears everything first. */
  setRemote(remote) {
    for (const it of [...this.items]) this._remove(it);
    this.byUid.clear(); this.near = null; this.hud.prompt(null); this.remote = remote;
    if (!remote) for (const [x, z, id] of PICKUP_SPAWNS) this.add(id, x, 0, z, { respawn: RESPAWN });
  }
  // ----- online mode: items mirror the server's pickup state -----
  upsertRemote(uid, weapon, x, y, z, active) {
    let it = this.byUid.get(uid);
    if (!it) { it = this.add(weapon, x, y, z, { uid, delay: 0.3 }); this.byUid.set(uid, it); }
    it.taken = !active; it.root.visible = it.ring.visible = active; it.baseY = y;
  }
  removeRemote(uid) { const it = this.byUid.get(uid); if (it) { this._remove(it); this.byUid.delete(uid); if (this.near === it) { this.near = null; this.hud.prompt(null); } } }
  /** Server accepted our pickup. */
  confirm({ id, weapon, result }) {
    const it = this.byUid.get(id); this.sfx.pickup(); if (it) this.fx.burst(it.root.position, 0xffc040);
    this.hud.notify(result === 'new' ? `Picked up ${WEAPONS[weapon].name}` : `+ ammo (${WEAPONS[weapon].name})`);
  }
}
