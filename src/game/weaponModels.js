import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

const modelCache = new Map();
export function loadGlb(path) {
  if (modelCache.has(path)) return modelCache.get(path);
  const promise = new GLTFLoader().loadAsync(path);
  modelCache.set(path, promise);
  return promise;
}
export async function loadGlbModel(path) {
  return (await loadGlb(path)).scene;
}

export const CHARACTER_MODELS = {
  male: '/models/casual-man.glb',
  female: '/models/casual-woman.glb',
};

export const WEAPON_MODELS = {
  pistol: '/models/pistol.glb',
  rifle: '/models/assault-rifle.glb',
  shotgun: '/models/pump-shotgun.glb',
  sniper: '/models/sniper-rifle.glb',
  rocket: '/models/rocket-launcher.glb',
  grenade: '/models/hand-grenade.glb',
};

const M = (color, rough, metal) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const mats = { dark: M(0x1b1d20, 0.45, 0.85), steel: M(0x555b62, 0.35, 0.9), wood: M(0x7b4a25, 0.7, 0.05), poly: M(0x26282b, 0.8, 0.1), sleeve: M(0x3a4535, 0.9, 0), skin: M(0xc99a77, 0.8, 0) };
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const C = (r, l) => { const g = new THREE.CylinderGeometry(r, r, l, 12); g.rotateX(Math.PI / 2); return g; };
function add(parent, geo, mat, x, y, z, rx = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; parent.add(m); return m; }
function group(parent, name) { const g = new THREE.Group(); g.name = name; parent.add(g); return g; }

function arms(g, handZ, handY) {
  add(g, B(0.055, 0.06, 0.09), mats.skin, 0, handY, handZ);
  add(g, B(0.07, 0.07, 0.4), mats.sleeve, 0.015, handY - 0.06, handZ + 0.27, -0.3);
}

/** Procedural first-person models. Barrel points to -Z. Named children: muzzle, mag, slide. */
const BUILDERS = {
  pistol() {
    const g = new THREE.Group();
    const slide = group(g, 'slide');
    add(slide, B(0.04, 0.045, 0.24), mats.steel, 0, 0.03, -0.12);
    add(slide, C(0.009, 0.04), mats.dark, 0, 0.03, -0.255);
    add(slide, B(0.008, 0.012, 0.01), mats.dark, 0, 0.058, -0.235);
    add(slide, B(0.026, 0.012, 0.012), mats.dark, 0, 0.056, -0.02);
    add(g, B(0.036, 0.03, 0.2), mats.poly, 0, 0.0, -0.1);
    add(g, B(0.034, 0.1, 0.05), mats.poly, 0, -0.055, -0.005, 0.25);
    const mag = group(g, 'mag');
    add(mag, B(0.024, 0.1, 0.04), mats.dark, 0, -0.075, -0.012);
    add(mag, B(0.03, 0.012, 0.046), mats.poly, 0, -0.128, -0.012);
    add(g, B(0.006, 0.022, 0.008), mats.dark, 0, -0.03, -0.055);
    arms(g, 0.0, -0.075);
    const m = new THREE.Object3D(); m.name = 'muzzle'; m.position.set(0, 0.03, -0.285); g.add(m);
    return g;
  },
  rifle() {
    const g = new THREE.Group();
    add(g, B(0.05, 0.07, 0.38), mats.dark, 0, 0, -0.05);
    add(g, B(0.048, 0.025, 0.3), mats.steel, 0, 0.047, -0.06);
    add(g, B(0.056, 0.06, 0.26), mats.wood, 0, -0.005, -0.34);
    add(g, B(0.05, 0.022, 0.24), mats.wood, 0, 0.04, -0.35);
    add(g, C(0.012, 0.3), mats.steel, 0, 0.056, -0.37);
    add(g, C(0.011, 0.2), mats.steel, 0, 0.012, -0.58);
    add(g, C(0.016, 0.05), mats.dark, 0, 0.012, -0.705);
    add(g, B(0.006, 0.04, 0.006), mats.dark, 0, 0.066, -0.64);
    add(g, B(0.03, 0.014, 0.02), mats.dark, 0, 0.056, -0.2);
    add(g, B(0.04, 0.08, 0.2), mats.wood, 0, -0.02, 0.27, -0.06);
    add(g, B(0.042, 0.1, 0.02), mats.dark, 0, -0.025, 0.38);
    add(g, B(0.035, 0.1, 0.045), mats.wood, 0, -0.085, 0.1, 0.3);
    const mag = group(g, 'mag');
    add(mag, B(0.032, 0.12, 0.06), mats.dark, 0, -0.1, -0.08, 0.15);
    add(mag, B(0.032, 0.09, 0.06), mats.dark, 0, -0.195, -0.045, 0.4);
    const bolt = group(g, 'slide');
    add(bolt, B(0.012, 0.015, 0.04), mats.steel, 0.032, 0.02, -0.04);
    arms(g, 0.1, -0.1);
    add(g, B(0.055, 0.05, 0.09), mats.skin, 0, -0.06, -0.33);
    add(g, B(0.07, 0.06, 0.4), mats.sleeve, -0.02, -0.12, -0.1, 0.45);
    const m = new THREE.Object3D(); m.name = 'muzzle'; m.position.set(0, 0.012, -0.735); g.add(m);
    return g;
  },
};
export const buildWeaponModel = id => BUILDERS[id]();

const GLB_WEAPON_CFG = {
  pistol: { scale: 1.2, pos: [0, -0.105, -0.05], muzzle: [0, 0.041, -0.176], slide: 'Slide', mag: 'Magazine' },
  rifle: { scale: 1.0, pos: [0, -0.234, -0.12], muzzle: [0, -0.006, -0.591], slide: 'Charging_Handle', mag: 'Magazine' },
};

function wrapPart(root, childName, alias) {
  const part = root.getObjectByName(childName);
  const w = new THREE.Group(); w.name = alias;
  if (part?.parent) { part.parent.add(w); w.add(part); } else root.add(w);
  return w;
}

export async function buildGlbWeaponModel(id, { arms: withArms = true } = {}) {
  const path = WEAPON_MODELS[id]; if (!path) return buildWeaponModel(id);
  try {
    const src = await loadGlbModel(path); const model = src.clone(true);
    const cfg = GLB_WEAPON_CFG[id] || { scale: 1, pos: [0, -0.1, -0.1], muzzle: [0, 0.02, -0.4], slide: 'Slide', mag: 'Magazine' };
    model.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const mat of list) {
        if (mat?.name === 'Lens') {
          mat.transparent = true; mat.opacity = 0.22; mat.depthWrite = false; mat.roughness = 0.08;
        } else if (mat?.name === 'Dot_Red') {
          mat.emissiveIntensity = 1.6; o.renderOrder = 2;
        }
      }
    });
    model.scale.setScalar(cfg.scale); model.rotation.y = Math.PI; model.position.set(...cfg.pos);

    const g = new THREE.Group(); g.add(model);
    const mag = wrapPart(model, cfg.mag, 'mag');
    const slide = wrapPart(model, cfg.slide, 'slide'); slide.userData.dir = -1;

    if (withArms) {
      if (id === 'pistol') {
        arms(g, 0.025, -0.055);
      } else {
        arms(g, -0.03, -0.09);
        add(g, B(0.052, 0.048, 0.085), mats.skin, 0, -0.05, -0.33);
        add(g, B(0.068, 0.058, 0.36), mats.sleeve, -0.025, -0.125, -0.1, 0.42);
      }
    }
    const muzzle = new THREE.Object3D(); muzzle.name = 'muzzle'; muzzle.position.set(...cfg.muzzle); g.add(muzzle);
    if (!g.getObjectByName('mag')) g.add(mag);
    if (!g.getObjectByName('slide')) g.add(slide);
    return g;
  } catch (error) { console.warn(`GLB weapon model failed: ${path}`, error); return buildWeaponModel(id); }
}

export async function buildGlbCharacterModel(gender = 'male') {
  const path = CHARACTER_MODELS[gender] || CHARACTER_MODELS.male;
  try {
    const gltf = await loadGlb(path);
    const model = SkeletonUtils.clone(gltf.scene);
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model); const size = box.getSize(new THREE.Vector3());
    const targetHeight = 1.8; if (size.y > 0) model.scale.multiplyScalar(targetHeight / size.y);
    model.updateMatrixWorld(true); const scaledBox = new THREE.Box3().setFromObject(model);
    model.position.y -= scaledBox.min.y;
    model.animations = gltf.animations || [];
    return model;
  } catch (error) { console.warn(`GLB character model failed: ${path}`, error); return null; }
}
/** World-pickup version (no arms) is made by the pickups module by hiding skin/sleeve parts. */
export const isArmPart = m => m.material === mats.skin || m.material === mats.sleeve;
