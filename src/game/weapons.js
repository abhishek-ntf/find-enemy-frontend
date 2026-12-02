import * as THREE from 'three';
import { WEAPONS, SLOT_KEYS } from './weaponConfig.js';
import { buildWeaponModel, buildGlbWeaponModel } from './weaponModels.js';
import { events, MSG } from '../multiplayer/network.js';
import { diffInventory } from './inventorySync.js';

const OUT = 0.16, IN = 0.26, BASE_FOV = 75;
const flashTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.3, '#ffd27a'); r.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  // star spikes
  g.strokeStyle = 'rgba(255,230,160,.9)'; g.lineWidth = 3; g.beginPath(); g.moveTo(2, 32); g.lineTo(62, 32); g.moveTo(32, 2); g.lineTo(32, 62); g.stroke();
  return new THREE.CanvasTexture(c);
})();

/** Local weapon state + viewmodel. Emits intent events only; the future server owns damage/ammo truth. */
export class WeaponSystem {
  constructor({ camera, controls, targets, hud, sfx, fx }) {
    Object.assign(this, { camera, controls, targets, hud, sfx, fx });
    this.root = new THREE.Group(); camera.add(this.root);
    this.models = {};
    for (const id in WEAPONS) { const m = buildWeaponModel(id); m.visible = false; m.traverse(o => { o.frustumCulled = false; }); this.root.add(m); this.models[id] = m;
      buildGlbWeaponModel(id).then(glb => { glb.visible = false; glb.traverse(o => { o.frustumCulled = false; }); this.root.remove(m); this.root.add(glb); glb.visible = this.cur === id; this.models[id] = glb; if (this.cur === id) glb.getObjectByName('muzzle')?.add(this.flash); });
    }
    this.flash = new THREE.Group();
    const fm = new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), fm), p2 = p1.clone(); p2.rotation.z = Math.PI / 2; p2.rotation.y = Math.PI / 2;
    this.flash.add(p1, p2); this.flashLight = new THREE.PointLight(0xffc477, 0, 8); this.flash.add(this.flashLight); this.flash.visible = false;

    this.inv = { pistol: null, rifle: null }; this.cur = null; this.state = 'idle'; this.sw = null;
    this.timer = 0; this.cool = 0; this.trigger = false; this.pressed = false; this.dry = false;
    this.ads = false; this.adsT = 0; this.sprintT = 0; this.lower = 1;
    this.rz = 0; this.rp = 0; this.slide = 0; this.heat = 0; this.flashT = 0;
    this.ray = new THREE.Raycaster(); this._o = new THREE.Vector3(); this._d = new THREE.Vector3(); this._n = new THREE.Vector3();
    this.hip = new THREE.Vector3(); this.adsP = new THREE.Vector3();

    this.give('pistol'); this._equip('pistol'); this.lower = 0;
  }

  /** Add a weapon or ammo. Returns 'new' | 'ammo' | 'full'. ammo = {mag, reserve} when picking up a dropped weapon. */
  give(id, ammo) {
    const cfg = WEAPONS[id], w = this.inv[id];
    if (!w) { this.inv[id] = { mag: ammo?.mag ?? cfg.mag, reserve: ammo?.reserve ?? cfg.reserve }; this._syncHud(); return 'new'; }
    if (w.reserve >= cfg.maxReserve) return 'full';
    w.reserve = Math.min(cfg.maxReserve, w.reserve + (ammo ? ammo.mag + ammo.reserve : cfg.mag * 2)); this._syncHud(); return 'ammo';
  }
  /** Remove the current weapon; returns {id, mag, reserve} for the pickup system (or null). */
  drop() {
    if (!this.cur || this.sw) return null;
    const id = this.cur, w = this.inv[id], info = { id, mag: w.mag, reserve: w.reserve };
    this.inv[id] = null; this.state = 'idle'; this.hud.reload(false); this.ads = false;
    const next = Object.keys(this.inv).find(k => this.inv[k]);
    this.models[id].visible = false; this.cur = null; this._clearFlash();
    events.emit(MSG.DROP, { weapon: id });
    if (next) this.sw = { phase: 'in', t: 0, to: next }; else this._syncHud();
    return info;
  }
  select(id) {
    if (!this.inv[id] || (id === this.cur && !this.sw) || this.sw?.to === id) return;
    this.state = 'idle'; this.hud.reload(false); this.ads = false; this.sfx.switch();
    this.sw = this.cur ? { phase: 'out', t: 0, to: id } : { phase: 'in', t: 0, to: id };
    events.emit(MSG.SWITCH, { weapon: id });
  }
  selectSlot(n) { const id = SLOT_KEYS[n]; if (id) this.select(id); }
  cycle() { const ids = Object.keys(this.inv).filter(k => this.inv[k]); if (ids.length > 1) this.select(ids.find(k => k !== (this.sw?.to ?? this.cur))); }
  setAds(v) { this.ads = v && !!this.cur && this.state !== 'reload' && !this.sw; }
  reload() {
    if (!this.cur || this.state !== 'idle' || this.sw) return;
    const cfg = WEAPONS[this.cur], w = this.inv[this.cur]; if (w.mag >= cfg.mag || w.reserve <= 0) return;
    this.state = 'reload'; this.timer = 0; this.ads = false;
    this.sfx.reload(cfg.reloadTime, cfg.auto); this.hud.reload(true, cfg.reloadTime); events.emit(MSG.RELOAD, { weapon: this.cur });
  }

  /** Online mode: adopt the server's authoritative inventory (ammo, ownership, equipped weapon). */
  applyInventory(server) {
    const d = diffInventory(this.inv, this.cur, this.state === 'reload', server);
    for (const id in d.next) this.inv[id] = d.next[id] ? { ...d.next[id] } : null;
    if (d.finishReload) { this.state = 'idle'; this.hud.reload(false); }
    if (d.action === 'select') this.select(d.to);
    else if (d.action === 'unequip' && this.cur) { this.models[this.cur].visible = false; this.cur = null; this.state = 'idle'; this.sw = null; this.hud.reload(false); this._clearFlash(); }
    this._syncHud();
  }
  /** Back to the spawn loadout: pistol with full ammo, nothing else. */
  reset() {
    this.cancel(); if (this.cur) this.models[this.cur].visible = false;
    this.inv = { pistol: null, rifle: null }; this.cur = null; this.rz = this.rp = this.slide = this.heat = 0;
    this.give('pistol'); this._equip('pistol'); this.lower = 1; this.sw = { phase: 'in', t: 0, to: 'pistol' };
  }
  /** Stop any trigger / aim / reload / switch in progress (death, match end). */
  cancel() { this.trigger = false; this.pressed = false; this.ads = false; this.state = 'idle'; this.sw = null; this.hud.reload(false); this._clearFlash(); }

  _equip(id) {
    if (this.cur) this.models[this.cur].visible = false;
    this.cur = id; const m = this.models[id]; m.visible = true;
    const cfg = WEAPONS[id]; this.hip.set(...cfg.hip); this.adsP.set(...cfg.ads);
    m.getObjectByName('muzzle').add(this.flash); this._clearFlash(); this._syncHud();
  }
  _clearFlash() { this.flashT = 0; this.flash.visible = false; this.flashLight.intensity = 0; }
  _syncHud() { this.hud.setWeapon(this.cur ? WEAPONS[this.cur] : null, this.inv, this.cur); if (this.cur) this.hud.setAmmo(this.inv[this.cur].mag, this.inv[this.cur].reserve); else this.hud.setAmmo(null); }

  _fire() {
    const id = this.cur, cfg = WEAPONS[id], w = this.inv[id];
    if (w.mag <= 0) { if (w.reserve > 0) this.reload(); else if (!this.dry) { this.sfx.dry(); this.dry = true; } return; }
    w.mag--; this.cool = 60 / cfg.rpm;
    const cam = this.camera; cam.updateMatrixWorld(); const aim = this.ads ? cfg.spread.ads : cfg.spread.hip;
    const spread = aim * (1 + this.controls.speedH * 0.08 + this.heat * 1.5 + (this.controls.onGround ? 0 : 1.5));
    const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * spread, vh = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    this.ray.setFromCamera({ x: Math.cos(a) * Math.tan(r) / (vh * cam.aspect), y: Math.sin(a) * Math.tan(r) / vh }, cam);
    this.ray.near = 0; this.ray.far = cfg.range;
    const hit = this.ray.intersectObjects(this.targets, false)[0];
    let hitInfo = null;
    if (hit) {
      this._n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
      this.fx.impact(hit.point, this._n, hit.object.material?.color?.getHex?.() ?? 0x8a8a84);
      hitInfo = { point: hit.point.toArray(), normal: this._n.toArray() };
    }
    // Intent event for the future server (server will re-trace and apply damage itself).
    events.emit(MSG.FIRE, { weapon: id, origin: this.ray.ray.origin.toArray(), dir: this.ray.ray.direction.toArray(), hit: hitInfo, t: performance.now() });

    const rc = cfg.recoil, k = this.ads ? rc.adsMul : 1;
    this.controls.addRecoil(rc.pitch * k * (0.8 + Math.random() * 0.4), (Math.random() - 0.5) * rc.yaw * 2 * k);
    this.rz += rc.back * k; this.rp += rc.tilt * k * 0.5; this.slide = 1; this.heat = Math.min(1, this.heat + rc.bloom * 0.3);
    this.flashT = 0.04; this.flash.visible = true; this.flashLight.intensity = 10;
    this.flash.scale.setScalar(cfg.flashScale * (1 - 0.45 * this.adsT) * (0.8 + Math.random() * 0.4)); this.flash.rotation.z = Math.random() * 6.28;
    this.sfx.shot(cfg.sound);
    const mz = this.models[id].getObjectByName('muzzle').getWorldPosition(this._o); this.fx.muzzleSmoke(mz, this.ray.ray.direction);
    this.hud.setAmmo(w.mag, w.reserve); this.hud.kick();
  }

  update(dt, time) {
    const c = this.controls, cam = this.camera;
    this.cool = Math.max(0, this.cool - dt); this.heat = Math.max(0, this.heat - dt * 1.2);
    c.sprintBlocked = this.ads;

    // Switch animation state machine
    if (this.sw) {
      this.sw.t += dt;
      if (this.sw.phase === 'out') { this.lower = Math.min(1, this.sw.t / OUT); if (this.sw.t >= OUT) { this._equip(this.sw.to); this.sw = { phase: 'in', t: 0, to: this.sw.to }; } }
      else { this.lower = Math.max(0, 1 - this.sw.t / IN); if (this.sw.t >= IN) { this.sw = null; this.lower = 0; } }
    }
    if (this.sw?.phase === 'in' && this.cur !== this.sw.to) this._equip(this.sw.to);

    // Reload progress
    if (this.state === 'reload') {
      this.timer += dt; const cfg = WEAPONS[this.cur];
      if (this.timer >= cfg.reloadTime) {
        const w = this.inv[this.cur], take = Math.min(cfg.mag - w.mag, w.reserve); w.mag += take; w.reserve -= take;
        this.state = 'idle'; this.hud.reload(false); this.hud.setAmmo(w.mag, w.reserve);
      }
    }

    // Firing
    if (!this.trigger) this.dry = false;
    if (this.trigger && this.cur && this.state === 'idle' && !this.sw && this.cool <= 0 && (WEAPONS[this.cur].auto || this.pressed)) this._fire();
    this.pressed = false;

    // Viewmodel pose
    this.adsT += ((this.ads ? 1 : 0) - this.adsT) * Math.min(1, dt * 12);
    const e = this.adsT * this.adsT * (3 - 2 * this.adsT);
    cam.fov += ((this.cur ? BASE_FOV + (WEAPONS[this.cur].adsFov - BASE_FOV) * e : BASE_FOV) - cam.fov) * Math.min(1, dt * 14); cam.updateProjectionMatrix();
    c.sensMul = 1 - 0.4 * e;
    this.sprintT += ((c.sprinting && !this.ads ? 1 : 0) - this.sprintT) * Math.min(1, dt * 8);
    this.rz -= this.rz * Math.min(1, dt * 16); this.rp -= this.rp * Math.min(1, dt * 14); this.slide -= this.slide * Math.min(1, dt * 18);

    const R = this.root; R.visible = !!this.cur && !this.hidden;
    R.position.copy(this.hip).lerp(this.adsP, e); R.rotation.set(0, 0, 0);
    const bs = 1 - e * 0.85, ph = c.bobPhase, ba = c.bobAmt;
    R.position.x += Math.sin(ph) * 0.012 * ba * bs + Math.sin(time * 0.9) * 0.0008;
    R.position.y += Math.abs(Math.cos(ph)) * 0.01 * ba * bs + Math.sin(time * 1.6) * 0.0012 * (1 - e * 0.7);
    R.position.z += this.rz; R.position.y += this.rz * 0.15; R.rotation.x += this.rp;
    const s = this.sprintT; R.position.y -= 0.06 * s; R.position.x -= 0.05 * s; R.rotation.x -= 0.3 * s; R.rotation.y -= 0.5 * s;
    const lw = this.lower * this.lower * (3 - 2 * this.lower); R.position.y -= 0.35 * lw; R.rotation.x -= 0.9 * lw; R.rotation.z += 0.3 * lw;

    if (this.cur) {
      const m = this.models[this.cur], cfg = WEAPONS[this.cur], mag = m.getObjectByName('mag'), sl = m.getObjectByName('slide');
      const slDir = sl?.userData?.dir ?? 1;
      if (sl) sl.position.z = this.slide * cfg.slideTravel * slDir;
      if (mag) { mag.position.y = 0; mag.visible = true; }
      if (this.state === 'reload') {
        const p = this.timer / cfg.reloadTime, sn = Math.sin(Math.PI * Math.min(1, p / 0.9));
        R.rotation.z -= 0.45 * sn; R.rotation.x -= 0.3 * sn; R.position.y -= 0.07 * sn; R.position.x -= 0.03 * sn;
        if (mag) { const o = p < 0.3 ? p / 0.3 : p < 0.55 ? 1 : p < 0.75 ? 1 - (p - 0.55) / 0.2 : 0; mag.position.y = -0.16 * o; mag.visible = !(p > 0.38 && p < 0.52); }
        if (sl && p > 0.85) sl.position.z = Math.sin((p - 0.85) / 0.15 * Math.PI) * cfg.slideTravel * 1.4 * slDir;
      }
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this._clearFlash(); }
    this.hud.crosshair(5 + this.heat * 16 + c.speedH * 0.9 + (c.onGround ? 0 : 6), e);
  }
}
