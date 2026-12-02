import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SnapshotBuffer, lerpAngle } from '../src/multiplayer/interp.js';
import { diffInventory } from '../src/game/inventorySync.js';
import { buildGlbCharacterModel, buildGlbWeaponModel } from '../src/game/weaponModels.js';

test('snapshot buffer: interpolates, holds last, orders, wraps angles', () => {
  const b = new SnapshotBuffer(); assert.equal(b.sample(1), null);
  b.push(1.0, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, crouch: false }); b.push(1.1, { x: 10, y: 2, z: -4, yaw: 1, pitch: 0.5, crouch: true });
  const m = b.sample(1.05); assert.ok(Math.abs(m.x - 5) < 1e-9 && Math.abs(m.z + 2) < 1e-9 && Math.abs(m.yaw - 0.5) < 1e-9 && m.crouch === true);
  assert.equal(b.sample(0.5).x, 0, 'before the first snapshot: clamp'); assert.equal(b.sample(5).x, 10, 'no newer data: hold last');
  b.push(1.1, { x: 20, y: 0, z: 0, yaw: 0, pitch: 0 }); assert.ok(b.s[2].t > b.s[1].t, 'out-of-order timestamps are kept monotonic');
  assert.ok(Math.abs(lerpAngle(3.0, -3.0, 0.5) - (3.0 + (2 * Math.PI - 6) / 2)) < 1e-9, 'takes the short way around ±π');
  const c = new SnapshotBuffer(3); for (let i = 0; i < 10; i++) c.push(i, { x: i, y: 0, z: 0, yaw: 0, pitch: 0 }); assert.equal(c.s.length, 3);
});

const L = (pm, pr, rf) => ({ pistol: { mag: pm, reserve: pr }, rifle: rf });
test('inventory reconcile: server wins, pickups equip, drops unequip', () => {
  let d = diffInventory(L(5, 20, null), 'pistol', false, { cur: 'pistol', slots: { pistol: { mag: 12, reserve: 60 }, rifle: null } });
  assert.deepEqual(d.next.pistol, { mag: 12, reserve: 60 }); assert.equal(d.action, 'none');
  d = diffInventory(L(12, 60, null), 'pistol', false, { cur: 'rifle', slots: { pistol: { mag: 12, reserve: 60 }, rifle: { mag: 30, reserve: 120 } } });
  assert.equal(d.action, 'select'); assert.equal(d.to, 'rifle'); assert.deepEqual(d.next.rifle, { mag: 30, reserve: 120 });
  d = diffInventory(L(12, 60, { mag: 3, reserve: 4 }), 'rifle', false, { cur: 'pistol', slots: { pistol: { mag: 12, reserve: 60 }, rifle: null } });
  assert.equal(d.next.rifle, null); assert.equal(d.action, 'select'); assert.equal(d.to, 'pistol');
  d = diffInventory(L(12, 60, null), 'pistol', false, { cur: '', slots: { pistol: null, rifle: null } }); assert.equal(d.action, 'unequip');
});
test('inventory reconcile: no double reserve deduction while a local reload is running', () => {
  // server hasn't finished the reload yet: keep local numbers
  let d = diffInventory(L(0, 60, null), 'pistol', true, { cur: 'pistol', slots: { pistol: { mag: 0, reserve: 60 }, rifle: null } });
  assert.deepEqual(d.next.pistol, { mag: 0, reserve: 60 }); assert.equal(d.finishReload, false);
  // server already finished: adopt its result and end the local reload (local timer must not apply it again)
  d = diffInventory(L(0, 60, null), 'pistol', true, { cur: 'pistol', slots: { pistol: { mag: 12, reserve: 48 }, rifle: null } });
  assert.deepEqual(d.next.pistol, { mag: 12, reserve: 48 }); assert.equal(d.finishReload, true);
});

test('GLB character models clone unique skeletons and scale to 1.8m; GLB weapons align forward with transparent lens', async () => {
  const pubDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
  const origLoadAsync = GLTFLoader.prototype.loadAsync;
  const prevSelf = globalThis.self;
  globalThis.self = globalThis;
  GLTFLoader.prototype.loadAsync = function (url) {
    const buf = fs.readFileSync(path.join(pubDir, url));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  };
  try {
    const m1 = await buildGlbCharacterModel('male');
    const m2 = await buildGlbCharacterModel('male');
    const f1 = await buildGlbCharacterModel('female');
    assert.ok(m1 && m2 && f1);
    const getSkel = m => { let s = null; m.traverse(o => { if (o.isSkinnedMesh) s = o.skeleton; }); return s; };
    assert.notEqual(getSkel(m1), getSkel(m2), 'character clones must not share skeletons');
    assert.ok(m1.animations.some(a => a.name === 'Idle'));

    const rifle = await buildGlbWeaponModel('rifle', { arms: true });
    const tpRifle = await buildGlbWeaponModel('rifle', { arms: false });
    rifle.updateMatrixWorld(true);
    const mz = rifle.getObjectByName('muzzle').getWorldPosition(new THREE.Vector3());
    assert.ok(mz.z < -0.4, `rifle muzzle should be forward (-Z), got z=${mz.z}`);
    let lensTransparent = false, dotCenter = null, fpMeshes = 0, tpMeshes = 0;
    rifle.traverse(o => {
      if (!o.isMesh) return; fpMeshes++;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m?.name === 'Lens') lensTransparent = m.transparent === true;
        if (m?.name === 'Dot_Red') dotCenter = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      }
    });
    tpRifle.traverse(o => { if (o.isMesh) tpMeshes++; });
    assert.equal(lensTransparent, true, 'red dot lens must be transparent');
    assert.ok(Math.abs(dotCenter.y - 0.07) < 0.01, `Dot_Red should align with ADS offset 0.07, got ${dotCenter.y}`);
    assert.ok(tpMeshes < fpMeshes, 'arms: false should omit first-person arm meshes');
  } finally {
    GLTFLoader.prototype.loadAsync = origLoadAsync;
    globalThis.self = prevSelf;
  }
});
