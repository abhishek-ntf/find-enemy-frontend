import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export const QUALITY = {
  low:    { shadow: 0,    pixelRatio: 1,   },
  medium: { shadow: 1024, pixelRatio: 1.5, },
  high:   { shadow: 2048, pixelRatio: 2,   },
};

function makeRenderer(antialias) {
  // Desktop asks for the high-performance GPU and antialiasing, which is how it ran before.
  // Ubuntu Chrome kills the GPU process if that request comes first, so Linux starts on the
  // safe context. A failed getContext on a canvas makes later attempts fail too.
  const linux = typeof navigator !== 'undefined' && /Linux/i.test(`${navigator.userAgent || ''} ${navigator.platform || ''}`);
  const common = { failIfMajorPerformanceCaveat: false, stencil: false };
  const attempts = [];
  if (!linux) attempts.push(['webgl2', { antialias, powerPreference: 'high-performance' }, THREE.WebGLRenderer]);
  attempts.push(
    ['webgl2', { ...common, antialias: false, powerPreference: 'default' }, THREE.WebGLRenderer],
    ['webgl2', { ...common, antialias: false, powerPreference: 'low-power' }, THREE.WebGLRenderer],
    ['webgl', { ...common, antialias: false, powerPreference: 'default' }, THREE.WebGL1Renderer],
    ['experimental-webgl', { antialias: false, failIfMajorPerformanceCaveat: false }, THREE.WebGL1Renderer],
  );
  let gpuDisabled = false;
  for (const [kind, opts, Renderer] of attempts) {
    if (gpuDisabled) break;
    const canvas = document.createElement('canvas');
    canvas.addEventListener('webglcontextcreationerror', (event) => {
      const msg = event.statusMessage || '';
      if (/disabled|BindToCurrentSequence/i.test(msg)) gpuDisabled = true;
    });
    const context = canvas.getContext(kind, opts);
    if (context) return new Renderer({ canvas, context, ...opts });
  }
  throw new Error('WebGL context disabled or unavailable in this browser');
}

export function createScene(canvasParent, quality = 'high') {
  const q = QUALITY[quality];
  const renderer = makeRenderer(quality !== 'low');
  renderer.domElement.addEventListener('webglcontextlost', e => e.preventDefault());
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.55;
  renderer.shadowMap.enabled = q.shadow > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  canvasParent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 600);
  camera.rotation.order = 'YXZ';

  // The full sky shader is a full-screen pass. Phones hitch on it, so low quality uses a flat sky colour.
  const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(62), THREE.MathUtils.degToRad(140));
  if (quality === 'low') scene.background = new THREE.Color(0xb9c3c9);
  else {
    const sky = new Sky(); sky.scale.setScalar(1000); scene.add(sky);
    const u = sky.material.uniforms;
    u.turbidity.value = 6; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(sun);
  }
  scene.fog = new THREE.Fog(0xb9c3c9, 80, 260);

  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x4a4036, 0.9));
  const dir = new THREE.DirectionalLight(0xfff0d6, 2.6);
  dir.position.copy(sun).multiplyScalar(120);
  if (q.shadow) {
    dir.castShadow = true;
    dir.shadow.mapSize.set(q.shadow, q.shadow);
    const c = dir.shadow.camera; c.left = -90; c.right = 90; c.top = 90; c.bottom = -90; c.near = 10; c.far = 300;
    dir.shadow.bias = -0.0004; dir.shadow.normalBias = 0.05;
  }
  scene.add(dir);

  let sizedW = innerWidth, sizedH = innerHeight, resizeTimer = 0;
  const fit = () => {
    const w = innerWidth, h = innerHeight;
    if (Math.abs(w - sizedW) < 12 && Math.abs(h - sizedH) < 12) return;
    sizedW = w; sizedH = h;
    camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(fit, 200); });
  return { renderer, scene, camera };
}
