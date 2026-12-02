import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SnapshotBuffer } from './interp.js';
import { buildWeaponModel, isArmPart, buildGlbCharacterModel, buildGlbWeaponModel } from '../game/weaponModels.js';

const nowSec = () => performance.now() / 1000;
const LOD_NEAR = 45, TAG_RANGE = 40;   // metres: beyond LOD_NEAR limbs are not animated; name tags hide beyond TAG_RANGE
const REST_R = new THREE.Vector3(-0.193, -0.23, 0).normalize();
const REST_L = new THREE.Vector3(0.193, -0.23, 0).normalize();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _eul = new THREE.Euler();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _xAxis = new THREE.Vector3(1, 0, 0);

function poseArm(u, l, rest, dirU, dirL, pitch) {
  if (!u || !l) return;
  _v1.copy(dirU).applyAxisAngle(_xAxis, -pitch).normalize();
  _v2.copy(dirL).applyAxisAngle(_xAxis, -pitch).normalize();
  u.quaternion.setFromUnitVectors(rest, _v1);
  _q1.copy(u.quaternion).invert();
  _v2.applyQuaternion(_q1);
  l.quaternion.setFromUnitVectors(rest, _v2);
}

const AIM_POSES = {
  pistol: { uR: new THREE.Vector3(0.18, -0.22, 0.96), lR: new THREE.Vector3(0.22, 0.16, 0.96), uL: new THREE.Vector3(-0.34, -0.28, 0.90), lL: new THREE.Vector3(-0.62, 0.18, 0.76) },
  rifle:  { uR: new THREE.Vector3(0.18, -0.26, 0.95), lR: new THREE.Vector3(0.22, 0.14, 0.97), uL: new THREE.Vector3(-0.28, -0.30, 0.91), lL: new THREE.Vector3(-0.56, 0.12, 0.82) },
};

// Everything shareable is shared: geometries per size, materials per colour bucket, one merged gun mesh set per weapon.
const geoCache = new Map();
const boxGeo = (w, h, d) => { const k = `${w}|${h}|${d}`; let g = geoCache.get(k); if (!g) { g = new THREE.BoxGeometry(w, h, d); geoCache.set(k, g); } return g; };
const part = (w, h, d, mat, x, y, z, shadow = false) => { const m = new THREE.Mesh(boxGeo(w, h, d), mat); m.position.set(x, y, z); m.castShadow = shadow; return m; };
const DARK = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.8 }), SKIN = new THREE.MeshStandardMaterial({ color: 0xc99a77, roughness: 0.8 });
const clothCache = new Map();
function hashHue(id) { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 12; }
function clothFor(id) {
  const b = hashHue(id); let m = clothCache.get(b);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(b / 12, 0.5, 0.42), roughness: 0.85 }); clothCache.set(b, m); }
  return m;
}
const gunCache = new Map();
/** One shared template per weapon: the viewmodel's parts baked into <= 4 merged meshes (arms excluded). */
function gunTemplate(w) {
  let t = gunCache.get(w); if (t) return t;
  const src = buildWeaponModel(w); src.updateMatrixWorld(true);
  const byMat = new Map();
  src.traverse(o => {
    if (!o.isMesh || isArmPart(o)) return;
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    if (!byMat.has(o.material)) byMat.set(o.material, []); byMat.get(o.material).push(g);
  });
  t = new THREE.Group();
  for (const [mat, geos] of byMat) { const merged = mergeGeometries(geos, false); if (merged) t.add(new THREE.Mesh(merged, mat)); }
  gunCache.set(w, t); return t;
}

function nameTag(name) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.font = '600 34px Bahnschrift, Arial Narrow, sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(10,12,14,.65)';
  g.fillRect(8, 8, 240, 48); g.fillStyle = '#fff'; g.fillText(name.slice(0, 16), 128, 44);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  s.scale.set(1.4, 0.35, 1); s.position.y = 2.15; return s;
}
const disposeTag = tag => { tag.material.map?.dispose(); tag.material.dispose(); };

/** Other players: lightweight humanoids driven by interpolated server snapshots (rendered ~100 ms in the past). */
export class RemotePlayers {
  constructor(scene, { delay = 0.1 } = {}) {
    this.scene = scene; this.delay = delay; this.map = new Map();
    this.tracers = Array.from({ length: 24 }, () => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      l.visible = false; l.frustumCulled = false; l.life = 0; scene.add(l); return l;
    }); this.ti = 0;
  }
  _make(id, st) {
    const cloth = clothFor(id), root = new THREE.Group(), upper = new THREE.Group(); root.add(upper);
    const legL = new THREE.Group(), legR = new THREE.Group();
    legL.position.set(-0.13, 0.8, 0); legR.position.set(0.13, 0.8, 0);
    legL.add(part(0.2, 0.8, 0.22, DARK, 0, -0.4, 0)); legR.add(part(0.2, 0.8, 0.22, DARK, 0, -0.4, 0)); root.add(legL, legR);
    upper.add(part(0.5, 0.7, 0.28, cloth, 0, 1.15, 0, true));            // torso + head cast shadows, the rest doesn't (cheaper shadow pass)
    const head = new THREE.Group(); head.position.y = 1.62; head.add(part(0.24, 0.26, 0.24, SKIN, 0, 0.13, 0, true)); upper.add(head);
    const aim = new THREE.Group(); aim.position.set(0.18, 1.3, -0.1); root.add(aim);
    const aimArm = part(0.12, 0.12, 0.35, cloth, 0, 0, 0.1); aim.add(aimArm);
    const guns = {};
    for (const w of ['pistol', 'rifle']) {
      const fallback = gunTemplate(w).clone(); fallback.scale.setScalar(1.1); fallback.position.set(0, 0, -0.1); fallback.visible = false; aim.add(fallback); guns[w] = fallback;
      buildGlbWeaponModel(w, { arms: false }).then(glb => {
        glb.scale.setScalar(w === 'pistol' ? 0.75 : 0.78); glb.position.set(0, 0.05, -0.04);
        glb.visible = guns[w] === fallback ? fallback.visible : false; aim.remove(fallback); aim.add(glb); guns[w] = glb;
      });
    }
    const tag = nameTag(st.name || 'Player'); root.add(tag); this.scene.add(root);
    const character = { model: null, gender: st.gender === 'female' ? 'female' : 'male', loading: null, mixer: null, actions: null, bones: null, weights: { idle: 1, walk: 0, run: 0 }, baseScaleY: 1 };
    const loadCharacter = gender => {
      character.gender = gender; character.loading = gender;
      buildGlbCharacterModel(gender).then(model => {
        if (!model || character.loading !== gender) return;
        if (character.mixer) { character.mixer.stopAllAction(); character.mixer = null; character.actions = null; }
        if (character.model) root.remove(character.model);
        model.rotation.y = Math.PI;
        root.add(model); character.model = model; character.baseScaleY = model.scale.y;
        character.bones = {
          head: model.getObjectByName('Head'),
          uR: model.getObjectByName('UpperArm_R'), lR: model.getObjectByName('LowerArm_R'), hR: model.getObjectByName('Hand_R'),
          uL: model.getObjectByName('UpperArm_L'), lL: model.getObjectByName('LowerArm_L'), hL: model.getObjectByName('Hand_L'),
        };
        const clips = model.animations || [];
        if (clips.length) {
          const mixer = new THREE.AnimationMixer(model);
          const pick = n => clips.find(c => c.name.toLowerCase() === n);
          const idleC = pick('idle') || clips[0], walkC = pick('walk'), runC = pick('run');
          const actions = {
            idle: idleC ? mixer.clipAction(idleC) : null,
            walk: walkC ? mixer.clipAction(walkC) : null,
            run: runC ? mixer.clipAction(runC) : null,
          };
          actions.idle?.setEffectiveWeight(1).play();
          actions.walk?.setEffectiveWeight(0).play();
          actions.run?.setEffectiveWeight(0).play();
          mixer.update(0.016);
          character.mixer = mixer; character.actions = actions; character.weights = { idle: 1, walk: 0, run: 0 };
        }
        upper.visible = false; legL.visible = false; legR.visible = false; aimArm.visible = false;
        aim.position.set(0.08, 1.33, -0.45);
      }).catch(() => {});
    };
    loadCharacter(character.gender);
    return { id, root, upper, legL, legR, head, aim, guns, tag, name: st.name, weapon: st.weapon || '', character, loadCharacter, buf: new SnapshotBuffer(), phase: 0, speed: 0, last: null, alive: true, connected: true };
  }
  upsert(id, st) {
    let e = this.map.get(id); if (!e) { e = this._make(id, st); this.map.set(id, e); }
    if (st.name !== e.name) { e.root.remove(e.tag); disposeTag(e.tag); e.tag = nameTag(st.name); e.root.add(e.tag); e.name = st.name; }
    const gender = st.gender === 'female' ? 'female' : 'male';
    if (gender !== e.character.gender) e.loadCharacter(gender);
    e.weapon = st.weapon || '';
    for (const w in e.guns) e.guns[w].visible = w === e.weapon;
    if (e.character.model) e.character.model.visible = true;
    e.alive = st.alive; e.connected = st.connected !== false;
    e.buf.push(nowSec(), { x: st.x, y: st.y, z: st.z, yaw: st.yaw, pitch: st.pitch, crouch: !!st.crouch });
  }
  remove(id) { const e = this.map.get(id); if (!e) return; this.scene.remove(e.root); disposeTag(e.tag); this.map.delete(id); }
  clear() { for (const id of [...this.map.keys()]) this.remove(id); }

  tracer(o, p) {
    const l = this.tracers[this.ti = (this.ti + 1) % this.tracers.length], a = l.geometry.attributes.position;
    a.setXYZ(0, o[0], o[1] - 0.15, o[2]); a.setXYZ(1, p[0], p[1], p[2]); a.needsUpdate = true; l.life = 0.07; l.visible = true; l.material.opacity = 0.8;
  }
  /** cam: camera position, used for level-of-detail (far players skip limb animation, tags hide). */
  update(dt, cam) {
    const t = nowSec() - this.delay;
    for (const e of this.map.values()) {
      const s = e.buf.sample(t); if (!s) continue;
      e.root.visible = e.connected;
      e.root.position.set(s.x, s.y, s.z); e.root.rotation.y = s.yaw;
      const dist = cam ? Math.hypot(s.x - cam.x, s.z - cam.z) : 0;
      if (e.last) { const sp = Math.hypot(s.x - e.last.x, s.z - e.last.z) / Math.max(dt, 1e-3); e.speed += (sp - e.speed) * Math.min(1, dt * 10); }
      e.last = e.last || {}; e.last.x = s.x; e.last.z = s.z;
      if (dist < LOD_NEAR) {
        e.phase += e.speed * dt * 2.2; const sw = Math.sin(e.phase) * 0.8 * Math.min(1, e.speed / 3);
        e.legL.rotation.x = sw; e.legR.rotation.x = -sw; e.head.rotation.x = s.pitch * 0.8; e.aim.rotation.x = s.pitch;
        const crouch = s.crouch ? 1 : 0; e.upper.position.y += ((crouch ? -0.35 : 0) - e.upper.position.y) * Math.min(1, dt * 12);
        e.legL.scale.y = e.legR.scale.y = crouch ? 0.65 : 1;
        const ch = e.character;
        if (ch.model) {
          ch.model.scale.y = ch.baseScaleY * (crouch ? 0.68 : 1);
          if (ch.mixer && ch.actions) {
            const ti = e.speed < 0.5 ? 1 : 0, tw = e.speed >= 0.5 && e.speed < 5.0 ? 1 : 0, tr = e.speed >= 5.0 ? 1 : 0;
            const k = Math.min(1, dt * 10);
            ch.weights.idle += (ti - ch.weights.idle) * k; ch.weights.walk += (tw - ch.weights.walk) * k; ch.weights.run += (tr - ch.weights.run) * k;
            ch.actions.idle?.setEffectiveWeight(ch.weights.idle);
            ch.actions.walk?.setEffectiveWeight(ch.weights.walk);
            ch.actions.run?.setEffectiveWeight(ch.weights.run);
            if (e.alive) ch.mixer.update(dt);
          }
          if (e.alive && ch.bones) {
            const b = ch.bones;
            if (b.head) b.head.rotation.x = -s.pitch * 0.6;
            const ap = AIM_POSES[e.weapon];
            if (ap) {
              const p = s.pitch * 0.85;
              poseArm(b.uR, b.lR, REST_R, ap.uR, ap.lR, p);
              poseArm(b.uL, b.lL, REST_L, ap.uL, ap.lL, p);
              if (b.hR) {
                e.root.updateMatrixWorld(true);
                b.hR.getWorldPosition(_v1);
                e.root.worldToLocal(_v1);
                e.aim.position.copy(_v1);
              }
            }
          }
        }
      }
      e.root.rotation.x = e.alive ? 0 : -Math.PI / 2; if (!e.alive) e.root.position.y += 0.2;
      e.tag.visible = e.alive && dist < TAG_RANGE;
    }
    for (const l of this.tracers) if (l.life > 0) { l.life -= dt; l.material.opacity = Math.max(0, l.life / 0.07) * 0.8; if (l.life <= 0) l.visible = false; }
  }
}
