import * as THREE from 'three';

function radialTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); stops.forEach(([o, col]) => r.addColorStop(o, col));
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

/** Pooled GPU point-sprite particles with per-particle size and alpha. */
class ParticleSystem {
  constructor(scene, max, additive) {
    this.max = max; this.i = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uMap: { value: radialTexture([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,.5)'], [1, 'rgba(255,255,255,0)']]) } },
      vertexShader: 'attribute float aSize; attribute float aAlpha; attribute vec3 aColor; uniform float uScale; varying vec4 vC; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv; gl_PointSize = aSize*uScale/max(0.1,-mv.z); vC = vec4(aColor,aAlpha); }',
      fragmentShader: 'uniform sampler2D uMap; varying vec4 vC; void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vC.rgb, vC.a*a); }',
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat); this.points.frustumCulled = false; scene.add(this.points);
  }
  spawn(pos, vel, life, s0, s1, color, alpha, drag = 1.5, grav = 0) {
    const i = this.i = (this.i + 1) % this.max, k = i * 3;
    this.p[k] = pos.x; this.p[k + 1] = pos.y; this.p[k + 2] = pos.z; this.v[k] = vel.x; this.v[k + 1] = vel.y; this.v[k + 2] = vel.z;
    this.life[i] = this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = alpha; this.drag[i] = drag; this.grav[i] = grav;
    this.col[k] = color.r; this.col[k + 1] = color.g; this.col[k + 2] = color.b; this.geo.attributes.aColor.needsUpdate = true;
  }
  update(dt, scale) {
    this.mat.uniforms.uScale.value = scale;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt; const k = i * 3, d = Math.max(0, 1 - this.drag[i] * dt);
      this.v[k] *= d; this.v[k + 1] = this.v[k + 1] * d + this.grav[i] * dt; this.v[k + 2] *= d;
      this.p[k] += this.v[k] * dt; this.p[k + 1] += this.v[k + 1] * dt; this.p[k + 2] += this.v[k + 2] * dt;
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t; this.alpha[i] = this.a0[i] * (1 - t);
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.aSize.needsUpdate = this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

/** Bullet impacts (sparks, dust, decals), gun smoke and pickup bursts. */
export class FX {
  constructor(scene, renderer, camera) {
    this.renderer = renderer; this.camera = camera;
    this.sparks = new ParticleSystem(scene, 160, true);
    this.smoke = new ParticleSystem(scene, 160, false);
    const dt = radialTexture([[0, 'rgba(0,0,0,.85)'], [0.45, 'rgba(20,20,20,.6)'], [1, 'rgba(0,0,0,0)']]);
    const mat = new THREE.MeshBasicMaterial({ map: dt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    const geo = new THREE.PlaneGeometry(0.16, 0.16);
    this.decals = Array.from({ length: 48 }, () => { const m = new THREE.Mesh(geo, mat); m.visible = false; scene.add(m); return m; }); this.di = 0;
    this._v = new THREE.Vector3(); this._c = new THREE.Color(); this._t = new THREE.Vector3();
  }
  impact(point, normal, color = 0x8a8a84) {
    const d = this.decals[this.di = (this.di + 1) % this.decals.length];
    d.visible = true; d.position.copy(point).addScaledVector(normal, 0.015); d.lookAt(this._t.copy(point).add(normal)); d.rotateZ(Math.random() * 6.28);
    const spark = this._c.set(0xffc060);
    for (let i = 0; i < 6; i++) {
      this._v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2).addScaledVector(normal, 2 + Math.random() * 3);
      this.sparks.spawn(point, this._v, 0.25 + Math.random() * 0.2, 0.06, 0.02, spark, 1, 1, -9);
    }
    const dust = this._c.set(color).multiplyScalar(1.15);
    for (let i = 0; i < 4; i++) {
      this._v.set(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).multiplyScalar(0.6).addScaledVector(normal, 0.5);
      this.smoke.spawn(point, this._v, 0.6 + Math.random() * 0.4, 0.12, 0.5, dust, 0.5, 2, 0.2);
    }
  }
  muzzleSmoke(pos, dir) {
    const c = this._c.set(0x9a9a9a);
    for (let i = 0; i < 2; i++) {
      this._v.copy(dir).multiplyScalar(0.8 + Math.random()).add({ x: (Math.random() - 0.5) * 0.25, y: 0.25 + Math.random() * 0.25, z: (Math.random() - 0.5) * 0.25 });
      this.smoke.spawn(pos, this._v, 0.7 + Math.random() * 0.4, 0.04, 0.24, c, 0.14, 1.8, 0.1);
    }
  }
  burst(pos, hex) {
    const c = this._c.set(hex);
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * 6.28; this._v.set(Math.cos(a) * 1.5, 1 + Math.random() * 2.5, Math.sin(a) * 1.5);
      this.sparks.spawn(pos, this._v, 0.6 + Math.random() * 0.3, 0.09, 0.02, c, 1, 1.2, -4);
    }
  }
  update(dt) {
    const scale = this.renderer.domElement.height * 0.5 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    this.sparks.update(dt, scale); this.smoke.update(dt, scale);
  }
}
