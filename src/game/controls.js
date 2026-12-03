import * as THREE from 'three';

/** Tunable movement values (units: metres, seconds). Edit or change at runtime via controls.cfg. */
export const MOVE = {
  walk: 6, sprint: 9.5, crouch: 3, accel: 55, decel: 45, airAccel: 10,
  jump: 7.8, gravity: 24, step: 0.6, radius: 0.4,
  height: 1.8, heightCrouch: 1.2, eye: 1.7, eyeCrouch: 1.05,
  sens: 0.0022, bob: 1,
};
const clamp = THREE.MathUtils.clamp;

/** Pointer-lock FPS controller: acceleration, crouch, stairs, head bob, AABB collision. */
export class FPSControls {
  constructor(camera, dom, colliders, bounds) {
    Object.assign(this, { camera, dom, colliders, bounds });
    this.cfg = { ...MOVE };
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.pendingPitch = 0; this.pendingYaw = 0;
    this.keys = {}; this.touch = { x: 0, y: 0, sprint: false, jump: false, crouch: false };
    this.locked = false; this.touchMode = false; this.sensMul = 1; this.sprintBlocked = false;
    this.onGround = false; this.coyote = 0; this.jumpReady = true;
    this.dead = false; this.deadT = 0; this.crouching = false; this.sprinting = false; this.eye = this.cfg.eye;
    this.bobPhase = 0; this.bobAmt = 0; this.speedH = 0; this.landKick = 0;
    this._box = new THREE.Box3();

    addEventListener('keydown', e => { this.keys[e.code] = true; if (this.enabled && (e.code === 'ControlLeft' || e.code === 'Space')) e.preventDefault(); });
    addEventListener('keyup', e => { this.keys[e.code] = false; });
    addEventListener('mousemove', e => { if (this.locked) this.look(e.movementX, e.movementY); });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === dom;
      if (!this.locked) this.keys = {};
      this.onLockChange?.(this.locked);
    });
  }
  get enabled() { return this.locked || this.touchMode; }
  lock() { this.dom.requestPointerLock(); }
  look(dx, dy) {
    if (this.dead) return;
    const s = this.cfg.sens * this.sensMul;
    this.yaw -= dx * s; this.pitch = clamp(this.pitch - dy * s, -1.5, 1.5);
  }
  addRecoil(pitch, yaw) { this.pendingPitch += pitch; this.pendingYaw += yaw; }
  getState() {
    return { x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, crouch: this.crouching, onGround: this.onGround };
  }

  _hits(x, y, z, h) {
    const r = this.cfg.radius;
    this._box.min.set(x - r, y + this.cfg.step, z - r); this._box.max.set(x + r, y + h, z + r);
    for (const c of this.colliders) if (c.intersectsBox(this._box)) return true;
    return false;
  }
  /** Highest walkable surface under the player that is within step height of the feet. */
  _groundY(x, y, z) {
    const r = this.cfg.radius * 0.9; let g = 0;
    for (const c of this.colliders)
      if (x + r > c.min.x && x - r < c.max.x && z + r > c.min.z && z - r < c.max.z && c.max.y <= y + this.cfg.step + 0.05) g = Math.max(g, c.max.y);
    return g;
  }

  update(dt) {
    dt = Math.min(dt, 0.05);
    const c = this.cfg, k = this.keys, t = this.touch;
    const live = this.dead ? 0 : 1;
    const fwd = live * clamp((k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) + t.y, -1, 1);
    const str = live * clamp((k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + t.x, -1, 1);

    // Crouch (can only stand if there is headroom)
    const wantCrouch = !this.dead && !!(k.ControlLeft || k.ControlRight || k.KeyC || t.crouch);
    if (wantCrouch) this.crouching = true;
    else if (this.crouching && !this._hits(this.pos.x, this.pos.y, this.pos.z, c.height)) this.crouching = false;
    const h = this.crouching ? c.heightCrouch : c.height;

    this.sprinting = !this.dead && !!(k.ShiftLeft || k.ShiftRight || t.sprint) && fwd > 0.1 && !this.crouching && !this.sprintBlocked;
    const speed = this.crouching ? c.crouch : this.sprinting ? c.sprint : c.walk;

    // Wish velocity, then accelerate / decelerate towards it
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = -sin * fwd + cos * str, wz = -cos * fwd - sin * str;
    const len = Math.hypot(wx, wz); if (len > 1) { wx /= len; wz /= len; }
    wx *= speed; wz *= speed;
    const rate = (this.onGround ? (len > 0.01 ? c.accel : c.decel) : c.airAccel) * dt;
    let dvx = wx - this.vel.x, dvz = wz - this.vel.z; const dl = Math.hypot(dvx, dvz);
    if (dl <= rate) { this.vel.x = wx; this.vel.z = wz; } else { this.vel.x += dvx / dl * rate; this.vel.z += dvz / dl * rate; }

    // Horizontal move with per-axis collision (wall sliding)
    const nx = this.pos.x + this.vel.x * dt;
    if (this._hits(nx, this.pos.y, this.pos.z, h)) this.vel.x = 0; else this.pos.x = nx;
    const nz = this.pos.z + this.vel.z * dt;
    if (this._hits(this.pos.x, this.pos.y, nz, h)) this.vel.z = 0; else this.pos.z = nz;
    const hw = this.bounds.w / 2 - c.radius, hd = this.bounds.d / 2 - c.radius;
    this.pos.x = clamp(this.pos.x, -hw, hw); this.pos.z = clamp(this.pos.z, -hd, hd);

    // Vertical: ground glue (stairs), jump, gravity, landing, head bump.
    // Space held hops again on every landing. A touch press is still one jump until the finger lifts.
    const spaceHeld = !this.dead && !!k.Space;
    const touchJump = !this.dead && !!t.jump;
    if (!touchJump) this.jumpReady = true;
    const gy0 = this._groundY(this.pos.x, this.pos.y, this.pos.z);
    if (this.onGround && this.vel.y <= 0 && this.pos.y - gy0 <= c.step) this.pos.y = gy0;
    if ((spaceHeld || (touchJump && this.jumpReady)) && (this.onGround || this.coyote > 0)) {
      this.vel.y = c.jump; this.onGround = false; this.coyote = 0;
      if (touchJump) this.jumpReady = false;
    }
    const prevY = this.pos.y, prevVy = this.vel.y;
    this.vel.y -= c.gravity * dt; this.pos.y += this.vel.y * dt;
    if (this.vel.y > 0 && this._hits(this.pos.x, this.pos.y, this.pos.z, h)) { this.pos.y = prevY; this.vel.y = 0; }
    const gy = this._groundY(this.pos.x, this.pos.y, this.pos.z);
    if (this.pos.y <= gy && this.vel.y <= 0) {
      if (!this.onGround && prevVy < -5) this.landKick = Math.min(0.18, -prevVy * 0.012);
      this.pos.y = gy; this.vel.y = 0; this.onGround = true; this.coyote = 0.1;
    } else { this.onGround = false; this.coyote = Math.max(0, this.coyote - dt); }

    // Recoil easing, head bob, camera
    const a = Math.min(1, dt * 28), dp = this.pendingPitch * a, dy = this.pendingYaw * a;
    this.pitch = clamp(this.pitch + dp, -1.5, 1.5); this.yaw += dy; this.pendingPitch -= dp; this.pendingYaw -= dy;

    this.speedH = Math.hypot(this.vel.x, this.vel.z);
    const moving = this.onGround && this.speedH > 0.5;
    if (moving) this.bobPhase += dt * this.speedH * 1.55;
    this.bobAmt += ((moving ? Math.min(1, this.speedH / c.walk) : 0) - this.bobAmt) * Math.min(1, dt * 8);
    this.landKick *= Math.max(0, 1 - dt * 9);
    this.deadT += ((this.dead ? 1 : 0) - this.deadT) * Math.min(1, dt * 3);
    this.eye += ((this.dead ? 0.35 : this.crouching ? c.eyeCrouch : c.eye) - this.eye) * Math.min(1, dt * 12);

    const bobY = Math.sin(this.bobPhase * 2) * 0.03 * this.bobAmt * c.bob;
    const bobX = Math.cos(this.bobPhase) * 0.02 * this.bobAmt * c.bob;
    this.camera.position.set(this.pos.x + cos * bobX, this.pos.y + this.eye + bobY - this.landKick, this.pos.z - sin * bobX);
    this.camera.rotation.set(this.pitch, this.yaw, -bobX * 0.6 + this.deadT * 1.1);
  }
}
