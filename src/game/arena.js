import * as THREE from 'three';

import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARENA, buildLayout, boxAABB, groupByMaterial } from './layout.js';
export { ARENA };

// Procedural textures (no external assets, all original)
function tex(draw, size = 256, repeat = [1, 1]) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const noise = (g, s, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * a})`; g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 3, 2 + Math.random() * 3); } };

function makeMaterials() {
  const concrete = tex((g, s) => { g.fillStyle = '#8d8a84'; g.fillRect(0, 0, s, s); noise(g, s, 1400, .18); }, 256, [24, 18]);
  const wall = tex((g, s) => { g.fillStyle = '#a59f93'; g.fillRect(0, 0, s, s); noise(g, s, 900, .14); g.strokeStyle = 'rgba(0,0,0,.25)'; for (let y = 0; y < s; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); } }, 256, [6, 2]);
  const metal = tex((g, s) => { g.fillStyle = '#6b7178'; g.fillRect(0, 0, s, s); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3; for (let x = 0; x < s; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); } noise(g, s, 500, .12); }, 128, [3, 1]);
  const wood = tex((g, s) => { g.fillStyle = '#9a7449'; g.fillRect(0, 0, s, s); g.strokeStyle = 'rgba(60,35,15,.5)'; g.lineWidth = 3; g.strokeRect(4, 4, s - 8, s - 8); g.beginPath(); g.moveTo(4, 4); g.lineTo(s - 4, s - 4); g.moveTo(s - 4, 4); g.lineTo(4, s - 4); g.stroke(); noise(g, s, 400, .15); }, 128);
  const M = (map, rough, metalness = 0, color = 0xffffff) => new THREE.MeshStandardMaterial({ map, roughness: rough, metalness, color });
  const solid = (c, r = .8, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  return {
    ground: M(concrete, .95), wall: M(wall, .9), barrier: M(concrete, .9, 0, 0xcfcac2), wood: M(wood, .85),
    metalCrate: M(metal, .5, .6, 0xc9a24a), roofMetal: M(metal, .55, .6, 0x9aa3ab), platform: M(metal, .6, .5, 0x8a8f96),
    ...Object.fromEntries([0xa8412f, 0x2f5f8a, 0x4d7a43, 0xb8892e].map((c, i) => ['container' + i, solid(c, .55, .5)])),
  };
}

/**
 * Builds Arena 01 from the shared layout. Static boxes are merged into ONE mesh per material (about 10 draw calls instead of ~160,
 * and as many shadow draws), and colliders come straight from the layout, so client and server use identical collision boxes.
 * Returns { group, colliders, spawns }.
 */
export function buildArena(scene) {
  const mats = makeMaterials();
  const group = new THREE.Group(); scene.add(group);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.w, ARENA.d), mats.ground);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; group.add(ground);

  const { boxes, spawns } = buildLayout();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  for (const [mat, list] of groupByMaterial(boxes)) {
    const parts = list.map(b => {
      const g = new THREE.BoxGeometry(b.w, b.h, b.d);
      q.setFromAxisAngle(up, b.ry); pos.set(b.x, b.y + b.h / 2, b.z); g.applyMatrix4(m4.compose(pos, q, one)); return g;
    });
    const merged = mergeGeometries(parts, false); parts.forEach(g => g.dispose());
    if (!merged) throw new Error(`Arena geometry merge failed for material "${mat}"`);
    const mesh = new THREE.Mesh(merged, mats[mat]); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
  }
  const colliders = boxes.filter(b => b.collide).map(b => {
    const a = boxAABB(b); return new THREE.Box3(new THREE.Vector3(a.minX, a.minY, a.minZ), new THREE.Vector3(a.maxX, a.maxY, a.maxZ));
  });
  return { group, colliders, spawns };
}
