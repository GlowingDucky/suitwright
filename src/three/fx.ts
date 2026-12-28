import * as THREE from 'three';

const N = 700;
/** Sparks, dust and shock rings. One draw call for all particles. */
export class Fx {
  readonly group = new THREE.Group();
  private pos = new Float32Array(N * 3); private vel = new Float32Array(N * 3); private life = new Float32Array(N); private max = new Float32Array(N); private col = new Float32Array(N * 3); private size = new Float32Array(N); private grav = new Float32Array(N);
  private geo = new THREE.BufferGeometry(); private mat: THREE.ShaderMaterial; private next = 0;
  private rings: { m: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; t: number; dur: number; to: number }[] = [];
  shake = 0;
  constructor() {
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uH: { value: 800 } },
      vertexShader: 'attribute float a; attribute float size; attribute vec3 tint; varying vec3 vC; varying float vA; uniform float uH; void main(){ vC = tint; vA = a; vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; gl_PointSize = size * uH * (.35 + .65 * a) / -m.z; }',
      fragmentShader: 'varying vec3 vC; varying float vA; void main(){ vec2 p = gl_PointCoord - .5; float d = length(p); float s = smoothstep(.5, .0, d); gl_FragColor = vec4(vC * (1. + 2.4 * smoothstep(.22, 0., d)), s * s * min(1., vA * 1.8)); }',
    });
    for (const [n, a, k] of [['position', this.pos, 3], ['a', this.life, 1], ['size', this.size, 1], ['tint', this.col, 3]] as const) this.geo.setAttribute(n, new THREE.BufferAttribute(a, k));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
    const p = new THREE.Points(this.geo, this.mat); p.frustumCulled = false; p.renderOrder = 5; this.group.add(p); this.group.visible = false;
  }
  get busy() { return this.group.visible; }
  burst(at: THREE.Vector3, color: THREE.Color, n: number, speed: number, o: { up?: number; flat?: boolean; size?: number; life?: number; grav?: number; into?: number } = {}) {
    this.group.visible = true;
    for (let i = 0; i < n; i++) {
      const k = this.next; this.next = (k + 1) % N;
      const a = Math.random() * Math.PI * 2, z = o.flat ? 0.05 + Math.random() * 0.22 : Math.random() * 2 - 1, r = Math.sqrt(1 - Math.min(1, z * z)), s = speed * (0.35 + Math.random() * 0.8);
      const d = [Math.cos(a) * r, z, Math.sin(a) * r];
      for (let c = 0; c < 3; c++) { this.pos[k * 3 + c] = at.getComponent(c) + (o.into ? d[c] * o.into : d[c] * 0.02); this.vel[k * 3 + c] = o.into ? -d[c] * s : d[c] * s; }
      if (!o.into) this.vel[k * 3 + 1] += (o.up ?? 0) * Math.random();
      this.max[k] = this.life[k] = 0; this.max[k] = (o.life ?? 0.7) * (0.5 + Math.random() * 0.7); this.life[k] = 1; this.size[k] = (o.size ?? 0.018) * (0.5 + Math.random()); this.grav[k] = o.grav ?? 2.6;
      this.col.set([color.r, color.g, color.b], k * 3);
    }
  }
  ring(at: THREE.Vector3, color: THREE.Color, to = 1.5, dur = 0.55, width = 0.09) {
    this.group.visible = true;
    const m = new THREE.Mesh(new THREE.RingGeometry(1 - width, 1, 72), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.7), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.copy(at); m.position.y = Math.max(0.006, at.y); m.scale.setScalar(0.05); this.group.add(m); this.rings.push({ m, t: 0, dur, to });
  }
  tick(dt: number, h: number) {
    this.shake = Math.max(0, this.shake - dt * 3.2);
    if (!this.busy) return;
    this.mat.uniforms.uH.value = h; let alive = this.rings.length > 0;
    for (let k = 0; k < N; k++) {
      if (this.life[k] <= 0) continue;
      alive = true; this.life[k] -= dt / this.max[k]; const g = Math.exp(-dt * 2.2);
      for (let c = 0; c < 3; c++) { this.vel[k * 3 + c] *= g; this.pos[k * 3 + c] += this.vel[k * 3 + c] * dt; }
      this.vel[k * 3 + 1] -= this.grav[k] * dt; if (this.pos[k * 3 + 1] < 0.004) { this.pos[k * 3 + 1] = 0.004; this.vel[k * 3 + 1] *= -0.4; }
    }
    this.rings = this.rings.filter((r) => { r.t += dt / r.dur; const e = 1 - (1 - Math.min(1, r.t)) ** 3; r.m.scale.setScalar(0.05 + r.to * e); r.m.material.opacity = (1 - e) * 0.85; if (r.t < 1) return true; r.m.removeFromParent(); r.m.geometry.dispose(); r.m.material.dispose(); return false; });
    for (const n of ['position', 'a', 'size', 'tint']) this.geo.attributes[n].needsUpdate = true;
    if (!alive) this.group.visible = false;
  }
  dispose() { this.geo.dispose(); this.mat.dispose(); for (const r of this.rings) { r.m.geometry.dispose(); r.m.material.dispose(); } }
}
