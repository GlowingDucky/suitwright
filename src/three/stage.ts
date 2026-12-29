import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Body, MeasureKey } from '../engine/measures';
import { type Clip, clipById, poseAt } from '../engine/anim';
import { fingers, mixPose, planted, type Pose, type PoseId, POSES, type Rig, rigFor, skin, solvePose } from '../engine/body';
import { WEAR_ORDER } from '../engine/fasten';
import { type Built, buildSuit } from '../engine/parts';
import { type DrawMesh, toDraw, ZONES } from '../engine/patch';
import { colorOf, type Finish, type PartId, type Recipe } from '../engine/recipe';
import { clamp, type M4, mmul, rigidInv } from '../engine/vec';
import { Fx } from './fx';
import { cfg } from '../engine/recipe';
import { moved, skinOf, worn } from '../engine/skins';
import { onSkin, skinMaterial } from './skinmat';
import { blobTexture, dropStudio, fabric, MAT, matTexture, paint, ruler, shared, studio, untone } from './look';

export { MAT };
const S = 0.001; // mm to metres
const EXPOSURE = 0.95;

export interface PieceMesh { key: string; bone: string; part: PartId; mesh: DrawMesh; shift: [number, number, number]; tint?: string }
export interface Tag { id: string; text: string; bone: string; at: [number, number, number]; tone?: 'tape' | 'pin' }
export interface StageOpts { ruler?: boolean; floor?: boolean; controls?: boolean; alpha?: boolean; dpr?: number; preserve?: boolean; quality?: 'auto' | 'high' | 'low' }
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const MIRROR: M4 = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export class Stage {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(27, 1, 0.1, 40);
  readonly gl: THREE.WebGLRenderer;
  readonly controls?: OrbitControls;
  readonly look = shared();
  private composer?: EffectComposer;
  private bloom?: UnrealBloomPass;
  private glare = 1.35;
  private bones = new Map<string, THREE.Group>();
  private partMesh = new Map<string, THREE.Mesh>();
  private pieces: THREE.Mesh[] = [];
  private mats = new Map<string, THREE.MeshPhysicalMaterial>();
  private bodyMat = fabric(this.look);
  private rule: THREE.Mesh;
  private sun: THREE.DirectionalLight; private rimA: THREE.DirectionalLight; private rimB: THREE.DirectionalLight;
  private blobs: THREE.Mesh[] = [];
  private fx = new Fx();
  private rig?: Rig;
  private body?: Body;
  private recipe?: Recipe;
  private pose: Pose = POSES.stand;
  private explode = 0;
  private offSkin?: () => void;
  private dirty = true;
  private raf = 0;
  private last = 0;
  private spin = 0;
  private tween?: { from: Pose; to: Pose; t0: number; ms: number };
  private clip?: { c: Clip; t0: number; from: Pose; then?: Clip; fxAt: number; done?: () => void };
  private enter?: { t0: number; end: number; at: Map<string, { t: number; from: THREE.Vector3; rot: THREE.Quaternion; hit: boolean }> };
  private zoomT?: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; at: number };
  private tags: Tag[] = [];
  private tagEls = new Map<string, HTMLElement>();
  private torso?: { mesh: THREE.Mesh; p: Float32Array; n: Float32Array; bent: boolean };
  private hands: { mesh: THREE.InstancedMesh; grip: number; right: boolean }[] = [];
  private slow = { n: 0, sum: 0, done: false };
  selected: string | null = null;
  shift = 0;
  disposed = false;
  /** Called when a move starts or ends, with its id or null. */
  onMove?: (id: string | null) => void;

  constructor(readonly canvas: HTMLCanvasElement, readonly o: StageOpts = {}) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !!o.alpha, preserveDrawingBuffer: !!o.preserve, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(o.dpr ?? Math.min(2, window.devicePixelRatio || 1));
    this.gl.toneMapping = THREE.ACESFilmicToneMapping; this.gl.toneMappingExposure = EXPOSURE;
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.offSkin = onSkin(() => { this.dirty = true; });
    this.scene.environment = studio(this.gl); this.scene.environmentIntensity = 0.66;
    this.sun = new THREE.DirectionalLight(0xfff0da, 2.3);
    this.sun.position.set(-1.7, 3.6, 2.6); this.sun.target.position.set(0, 0.9, 0);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 4; this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.012;
    Object.assign(this.sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.6, bottom: -1.4, near: 0.5, far: 9 });
    this.rimA = new THREE.DirectionalLight(0xbfe8ff, 1.5); this.rimA.position.set(2.6, 2.1, -2.8); this.rimB = new THREE.DirectionalLight(0xffe2b0, 0.9); this.rimB.position.set(-3, 1.4, -2.2);
    this.scene.add(this.sun, this.sun.target, this.rimA, this.rimB, this.fx.group);
    if (o.floor !== false) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.92, envMapIntensity: 0.25 })); f.rotation.x = -Math.PI / 2; f.receiveShadow = true; this.scene.add(f);
      const t = blobTexture();
      for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.62), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); b.rotation.x = -Math.PI / 2; b.position.y = 0.002; b.renderOrder = 1; this.blobs.push(b); this.scene.add(b); }
    }
    this.rule = ruler(); this.rule.position.set(-0.72, 1.1, -0.35); this.rule.visible = o.ruler !== false; this.scene.add(this.rule);
    this.cam.position.set(0.9, 1.25, 4.4);
    if (o.controls !== false) {
      const c = new OrbitControls(this.cam, canvas);
      c.target.set(0, 0.92, 0); c.enableDamping = true; c.dampingFactor = 0.12; c.enablePan = true; c.minDistance = 0.5; c.maxDistance = 6.5; c.maxPolarAngle = Math.PI * 0.54;
      c.addEventListener('change', () => { this.dirty = true; });
      c.addEventListener('start', () => { this.spin = 0; this.zoomT = undefined; });
      this.controls = c;
    } else this.cam.lookAt(0, 0.92, 0);
    this.setQuality(o.quality !== 'low');
  }

  /** High adds glow and smoother edges. Switched off by itself on devices that cannot keep up. */
  private setQuality(high: boolean) {
    this.composer?.dispose(); this.composer = undefined; this.bloom = undefined;
    if (high && !this.o.alpha) {
      const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }), c = new EffectComposer(this.gl, t);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.5, this.glare);
      c.addPass(new RenderPass(this.scene, this.cam)); c.addPass(this.bloom); c.addPass(new OutputPass()); this.composer = c;
    } else this.gl.setPixelRatio(Math.min(this.gl.getPixelRatio(), 1.25));
    if (!this.o.alpha) { const c = this.composer ? untone(MAT, EXPOSURE) : new THREE.Color(MAT); this.scene.background = c; this.scene.fog = new THREE.Fog(this.composer ? c : untone(MAT, EXPOSURE), 5.5, 10); }
    if (this.w) this.resize(this.w, this.h);
  }

  start() { const loop = (t: number) => { if (this.disposed) return; this.raf = requestAnimationFrame(loop); this.tick(t); }; this.raf = requestAnimationFrame(loop); }
  get moving() { return !!(this.clip || this.enter || this.tween || this.fx.busy || this.fx.shake); }
  tick(now: number) {
    const ms = this.last ? now - this.last : 16, dt = Math.min(0.05, ms / 1000); this.last = now;
    if (this.moving && this.composer && this.o.quality !== 'high' && !this.slow.done && ms < 400) { this.slow.n++; this.slow.sum += ms; if (this.slow.n === 50) { if (this.slow.sum / 50 > 34) this.setQuality(false); else if (this.slow.sum / 50 < 22) this.slow.done = true; this.slow.n = this.slow.sum = 0; } }
    this.advance(now, dt);
    if (this.zoomT && this.controls) {
      const z = this.zoomT, k = Math.min(1, (now - z.at) / 650), e = 1 - (1 - k) ** 3;
      this.cam.position.lerpVectors(z.p0, z.p1, e); this.controls.target.lerpVectors(z.t0, z.t1, e); this.dirty = true;
      if (k >= 1) this.zoomT = undefined;
    }
    if (this.controls) { this.controls.autoRotate = !!this.spin; this.controls.autoRotateSpeed = this.spin; this.controls.update(dt); }
    if (this.dirty) { this.dirty = false; this.draw(); }
  }
  /** Steps every animation to a moment in time. Kept apart from drawing so clips can be filmed frame by frame. */
  advance(now: number, dt: number) {
    if (this.clip && this.rig) {
      const k = this.clip, t = (now - k.t0) / 1000, p = poseAt(this.rig, k.c, t), b = Math.min(1, t / 0.28);
      this.pose = b < 1 ? mixPose(k.from, p, b * b * (3 - 2 * b)) : p; this.place(); this.effects(k, t);
      if (!k.c.loop && t >= k.c.len) { const n = k.then ?? clipById('idle')!, d = k.done; this.clip = { c: n, t0: now, from: this.pose, fxAt: 0 }; this.onMove?.(null); d?.(); }
    } else if (this.tween) {
      const k = Math.min(1, (now - this.tween.t0) / this.tween.ms), e = k * k * (3 - 2 * k);
      this.pose = mixPose(this.tween.from, this.tween.to, e); this.place();
      if (k >= 1) this.tween = undefined;
    }
    if (this.enter) { this.place(now); if (now > this.enter.end) { this.enter = undefined; this.place(); } }
    if (this.moving) { this.fx.tick(dt, this.h * this.gl.getPixelRatio()); this.dirty = true; }
  }
  private glowColor() { return new THREE.Color(this.recipe?.colors.glow ?? '#ffe08a'); }
  private effects(k: NonNullable<Stage['clip']>, t: number) {
    const L = k.c.len;
    for (const f of k.c.fx ?? []) for (let n = Math.floor(k.fxAt / L); n <= Math.floor(t / L); n++) { const at = f.t + n * L; if (at > k.fxAt && at <= t && (k.c.loop || n === 0)) this.fire(f.kind); }
    k.fxAt = t;
    const c = k.c.fx?.find((f) => f.kind === 'charge'), b = k.c.fx?.find((f) => f.kind === 'burst');
    if (c && b) { this.look.uPulse.value = t < c.t ? 1 : t < b.t ? 1 + 2.6 * ((t - c.t) / (b.t - c.t)) ** 2 + 0.3 * Math.sin(t * 60) : 1 + 4.5 * Math.exp(-(t - b.t) * 2.4); if (t > c.t && t < b.t) this.fx.burst(new THREE.Vector3(0, 1.05, 0), this.glowColor(), 2 + Math.floor(5 * ((t - c.t) / (b.t - c.t))), 1.5, { into: 0.95, life: 0.4, size: 0.012, grav: 0 }); }
    else this.look.uPulse.value = 1;
  }
  private fire(kind: string) {
    const g = this.glowColor(), floor = new THREE.Vector3(this.pose.x * S, 0.01, this.pose.z * S), tape = new THREE.Color('#f4d35e'), mint = new THREE.Color('#bff0df');
    if (kind === 'slam') { this.fx.ring(floor, tape, 1.7, 0.6, 0.07); this.fx.ring(floor, mint, 1.05, 0.42, 0.16); this.fx.burst(floor, tape, 70, 2.6, { flat: true, up: 1.4, size: 0.02 }); this.fx.burst(floor, mint, 40, 1.5, { flat: true, up: 0.6, size: 0.05, life: 0.9, grav: 0.4 }); this.fx.shake = 1; }
    if (kind === 'burst') { const c = new THREE.Vector3(0, 1.15, 0); this.fx.ring(floor, g, 2.3, 0.8, 0.05); this.fx.ring(new THREE.Vector3(0, 1.15, 0), g, 1.5, 0.5, 0.05); this.fx.burst(c, g, 160, 4, { size: 0.022, life: 1, grav: 1.2 }); this.fx.shake = 0.8; }
    if (kind === 'step') { this.fx.ring(floor, mint, 0.55, 0.36, 0.05); this.fx.shake = Math.max(this.fx.shake, 0.18); }
    if (kind === 'spark') { const M = this.rig && solvePose(this.rig, this.pose); for (const h of ['handL', 'handR']) if (M) this.fx.burst(new THREE.Vector3(M[h][12], M[h][13], M[h][14]).multiplyScalar(S), tape, 9, 1.1, { size: 0.013, life: 0.45 }); }
  }

  /** Starts a move. Looping ones run until the next call, the others settle into breathing. */
  play(id: string | null, done?: () => void) {
    const now = this.last || performance.now(); this.tween = undefined; this.look.uPulse.value = 1;
    const c = id ? clipById(id) : undefined;
    if (!c || !this.rig) { if (this.clip) { this.clip = undefined; this.dirty = true; } this.onMove?.(null); return; }
    if (this.pose.feet === undefined) this.pose = planted(this.rig, this.pose);
    this.clip = { c, t0: now, from: this.pose, fxAt: 0, done }; if (id !== 'idle') this.onMove?.(c.id);
    if (c.zoom || id !== 'idle') this.rule.visible = this.o.ruler !== false && id === 'idle';
    this.dirty = true;
  }
  /** Films a move from the canvas. Resolves to a video, or null where the browser cannot record. */
  async film(id: string): Promise<{ blob: Blob; ext: 'mp4' | 'webm' } | null> {
    const c = clipById(id), type = ['video/mp4;codecs=avc1.4d002a', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
    if (!c || !type || !this.canvas.captureStream) return null;
    // Upright and in full, whatever shape the window has. The view itself is put back afterwards.
    const [w, h, r, shift] = [this.w, this.h, this.gl.getPixelRatio(), this.shift], eye = this.cam.position.clone(), at = this.controls?.target.clone(), fit = this.canvas.style.objectFit;
    this.shift = 0; this.zoomT = undefined; this.canvas.style.objectFit = 'contain'; this.gl.setPixelRatio(1); this.host = [0, 0]; this.resize(1080, 1350); this.filming = true;
    this.frame(null, false); this.cam.position.sub(this.controls?.target ?? new THREE.Vector3()).multiplyScalar(1.2).add(this.controls?.target ?? new THREE.Vector3()); this.controls?.update();
    try {
      const rec = new MediaRecorder(this.canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 12e6 }), bits: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) bits.push(e.data); };
      const end = new Promise<void>((ok) => { rec.onstop = () => ok(); });
      this.play(id); rec.start(250); await new Promise((q) => setTimeout(q, (c.loop ? Math.max(4, c.len) : c.len + 0.7) * 1000)); rec.stop(); await end; this.play('idle');
      return { blob: new Blob(bits, { type: type.split(';')[0] }), ext: type.includes('mp4') ? 'mp4' : 'webm' };
    } finally {
      this.filming = false; this.shift = shift; this.canvas.style.objectFit = fit; this.gl.setPixelRatio(r); this.resize(this.host[0] || w, this.host[1] || h); this.cam.position.copy(eye); if (at) this.controls!.target.copy(at); this.controls?.update(); this.dirty = true;
    }
  }
  private filming = false; private host: [number, number] = [0, 0];
  get playing() { return this.clip?.c.id ?? null; }
  /** Every plate flies in and locks on, in the order you would really put them on. */
  suitUp(only?: string) {
    if (!this.rig || calm()) return;
    const now = this.last || performance.now(), at: NonNullable<Stage['enter']>['at'] = (only && this.enter?.at) || new Map(), keys = [...this.partMesh.keys()].filter((k) => !only || this.partMesh.get(k)!.userData.part === only || (only === 'helm' && k === 'visor')).sort((a, b) => WEAR_ORDER.indexOf(this.partMesh.get(a)!.userData.part) - WEAR_ORDER.indexOf(this.partMesh.get(b)!.userData.part));
    let n = 0; const M = solvePose(this.rig, this.pose);
    for (const k of keys) {
      const m = this.partMesh.get(k)!, g = M[m.userData.bone]; if (!g) continue;
      m.geometry.boundingSphere ?? m.geometry.computeBoundingSphere();
      const c = m.geometry.boundingSphere!.center.clone().multiplyScalar(S).applyMatrix4(new THREE.Matrix4().fromArray([...g.slice(0, 12), g[12] * S, g[13] * S, g[14] * S, 1])), d = new THREE.Vector3(c.x * 2.4 + (Math.random() - 0.5) * 0.5, (c.y - 0.75) * 0.9 + 0.35, c.z * 2 + 0.55 * Math.sign(c.z || 1)).normalize().multiplyScalar(1.05 + Math.random() * 0.4);
      at.set(k, { t: now + 120 + n * 62, from: d, rot: new THREE.Quaternion().setFromEuler(new THREE.Euler((Math.random() - 0.5) * 3.4, (Math.random() - 0.5) * 3.4, (Math.random() - 0.5) * 2.4)), hit: false }); n++;
    }
    this.enter = { t0: only && this.enter ? this.enter.t0 : now, end: now + 120 + n * 62 + 760, at }; this.dirty = true;
  }

  draw() {
    this.look.uTime.value = this.last / 1000;
    const s = this.fx.shake, p = this.cam.position.clone();
    if (s > 0) this.cam.position.add(new THREE.Vector3(Math.sin(this.last * 0.09), Math.sin(this.last * 0.121 + 1), 0).multiplyScalar(0.022 * s * s));
    if (this.composer) this.composer.render(); else this.gl.render(this.scene, this.cam);
    this.cam.position.copy(p); this.placeTags();
  }
  invalidate() { this.dirty = true; }
  autoSpin(v: number) { this.spin = calm() ? 0 : v; }

  private w = 0; private h = 0;
  resize(w: number, h: number) {
    if (!w || !h) return;
    if (this.filming) { this.host = [w, h]; return; } // the window changed shape meanwhile, which can wait
    this.w = w; this.h = h;
    this.gl.setSize(w, h, false); this.composer?.setPixelRatio(this.gl.getPixelRatio()); this.composer?.setSize(w, h); this.cam.aspect = w / h;
    // Leaves room for text on the left without a visible seam in the floor.
    if (this.shift && w > 860) this.cam.setViewOffset(w, h, -w * this.shift, 0, w, h); else this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix(); this.dirty = true;
  }

  private bone(k: string) {
    let g = this.bones.get(k);
    if (!g) { g = new THREE.Group(); g.matrixAutoUpdate = false; this.bones.set(k, g); this.scene.add(g); }
    return g;
  }

  setBody(b: Body) {
    if (b === this.body) return;
    this.body = b; const rig = (this.rig = rigFor(b));
    for (const g of this.bones.values()) for (const c of [...g.children]) if (c.userData.skin) { g.remove(c); (c as THREE.Mesh).geometry.dispose(); }
    const put = (bone: string, geo: THREE.BufferGeometry) => { const m = new THREE.Mesh(geo, this.bodyMat); m.userData.skin = true; m.castShadow = m.receiveShadow = true; m.scale.setScalar(S); this.bone(bone).add(m); return m; };
    const seg = (id: keyof Rig['seg'], bone: string, lr: boolean, rows = 36) => {
      const t = skin(rig.seg[id], rows, 40);
      const g = (flip: boolean) => {
        const q = new THREE.BufferGeometry(), p = t.pos.slice(), ix = t.idx.slice();
        if (flip) { for (let i = 0; i < p.length; i += 3) p[i] = -p[i]; for (let i = 0; i < ix.length; i += 3) { const a = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = a; } }
        q.setAttribute('position', new THREE.BufferAttribute(p, 3)); q.setIndex(new THREE.BufferAttribute(ix, 1)); q.computeVertexNormals(); return q;
      };
      if (lr) { put(bone + 'L', g(false)); put(bone + 'R', g(true)); return null; }
      return put(bone, g(false));
    };
    const t = seg('torso', 'torso', false, 70)!; t.frustumCulled = false;
    this.torso = { mesh: t, p: (t.geometry.attributes.position.array as Float32Array).slice(), n: (t.geometry.attributes.normal.array as Float32Array).slice(), bent: false };
    seg('head', 'head', false, 40);
    seg('arm', 'arm', true); seg('fore', 'fore', true); seg('hand', 'hand', true, 24); seg('thigh', 'thigh', true); seg('shin', 'shin', true); seg('foot', 'foot', true, 30);
    for (const s of ['L', 'R']) { put('elbow' + s, new THREE.SphereGeometry(rig.elbowR * 1.0, 24, 18)); put('knee' + s, new THREE.SphereGeometry(rig.kneeR * 1.02, 24, 18)); }
    const cap = new THREE.CapsuleGeometry(1, 3.2, 5, 12).translate(0, -1.6, 0);
    this.hands = [false, true].map((right) => { const n = fingers(rig, 0).length, m = new THREE.InstancedMesh(cap, this.bodyMat, n); m.userData.skin = true; m.castShadow = true; m.frustumCulled = false; m.scale.setScalar(S); this.bone(right ? 'handR' : 'handL').add(m); return { mesh: m, grip: -1, right }; });
    if (this.clip) this.pose = poseAt(rig, this.clip.c, ((this.last || 0) - this.clip.t0) / 1000);
    this.place();
  }

  /** `own` shows the colours stored in the mesh, under the same wear and dirt as everything else. */
  private mat(color: string, zone: number, finish: Finish, own = false) {
    if (own) { color = '#ffffff'; zone = 0; }
    const k = `${color}|${zone === 3 ? 'g' : finish}${own ? '|own' : ''}`;
    let m = this.mats.get(k);
    if (!m) { this.mats.set(k, (m = paint(color, zone, finish, this.look))); if (own) { m.vertexColors = true; m.customProgramCacheKey = () => `own-${finish}`; } }
    return m;
  }
  private geo(d: DrawMesh) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nrm, 3)); g.setAttribute('edge', new THREE.BufferAttribute(d.edge, 1));
    d.groups.forEach((q, i) => g.addGroup(q.start, q.count, i));
    if (d.rgb) { const c = new Float32Array(d.rgb.length), q = new THREE.Color(); for (let i = 0; i < c.length; i += 3) { q.setRGB(d.rgb[i] / 255, d.rgb[i + 1] / 255, d.rgb[i + 2] / 255, THREE.SRGBColorSpace); c[i] = q.r; c[i + 1] = q.g; c[i + 2] = q.b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.userData.own = true; }
    g.userData.zones = d.groups.map((q) => q.zone); g.userData.from = d.from;
    return g;
  }
  /** The original surface of a brought-along character, with its own materials. */
  private skinGeo(rig: Rig, r: Recipe, p: Built): THREE.BufferGeometry | null {
    const c = cfg(r, p.id), f = p.side === 'R' ? (c.fileR ?? c.file) : c.file, s = skinOf(f); if (!s || !f?.from) return null;
    const w = worn(rig, r, s), t = moved(w, f.from, c), mirrored = p.side === 'R', turn = w.flipped !== mirrored, n = w.pos.length / 3, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), sx = mirrored ? -1 : 1;
    for (let i = 0; i < n; i++) { const o = turn && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i, a = t.p([w.pos[i * 3], w.pos[i * 3 + 1], w.pos[i * 3 + 2]]), b = t.n([w.nrm![i * 3], w.nrm![i * 3 + 1], w.nrm![i * 3 + 2]]); pos[o * 3] = a[0] * sx; pos[o * 3 + 1] = a[1]; pos[o * 3 + 2] = a[2]; nrm[o * 3] = b[0] * sx; nrm[o * 3 + 1] = b[1]; nrm[o * 3 + 2] = b[2]; uv[o * 2] = s.uv[i * 2]; uv[o * 2 + 1] = s.uv[i * 2 + 1]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); s.groups.forEach((q, i) => g.addGroup(q.start, q.count, i)); g.userData.skins = s.groups.map((q) => q.mat); return g;
  }
  private dress(m: THREE.Mesh, part: PartId, r: Recipe) {
    if (m.geometry.userData.skins) { m.material = (m.geometry.userData.skins as string[]).map((q) => { const l = skinMaterial(q); if (l.envMap !== this.scene.environment) { l.envMap = this.scene.environment; l.envMapIntensity = 1.9; l.needsUpdate = true; } return l; }); return; }
    m.material = (m.geometry.userData.zones as number[]).map((z) => this.mat(colorOf(r, part, ZONES[z]), z, r.finish, m.geometry.userData.own));
  }

  /** Rebuild the plates. Returns them so callers can reuse the solids. */
  setSuit(body: Body, r: Recipe, spacing = 8): Built[] {
    this.setBody(body);
    const suit = buildSuit(body, r, spacing), seen = new Set<string>();
    for (const p of suit) {
      seen.add(p.key);
      let m = this.partMesh.get(p.key);
      if (!m) { m = new THREE.Mesh(); m.castShadow = m.receiveShadow = true; m.scale.setScalar(S); m.userData.part = p.id; m.userData.key = p.key; this.partMesh.set(p.key, m); this.bone(p.bone).add(m); }
      const g = p.solid.grid, mid = g && (Math.floor(g.nT * 0.5) * g.nS + Math.floor(g.nS / 2)) * 3; m.userData.out = g ? new THREE.Vector3(g.nrm[mid!], g.nrm[mid! + 1], g.nrm[mid! + 2]) : null;
      m.geometry.dispose(); m.geometry = this.skinGeo(rigFor(body), r, p) ?? this.geo(toDraw(p.solid)); m.userData.bone = p.bone;
      this.dress(m, p.id, r);
    }
    for (const [k, m] of this.partMesh) if (!seen.has(k)) { m.removeFromParent(); m.geometry.dispose(); this.partMesh.delete(k); }
    // Pale bone and bright metal of a brought-along model are not lamps.
    this.glare = suit.some((q) => this.partMesh.get(q.key)?.geometry.userData.skins) ? 3.2 : 1.35; if (this.bloom) this.bloom.threshold = this.glare;
    this.recolor(r); this.place();
    return suit;
  }
  clearSuit() { for (const [k, m] of this.partMesh) { m.removeFromParent(); m.geometry.dispose(); this.partMesh.delete(k); } this.dirty = true; }

  private tapeMat = new THREE.MeshStandardMaterial({ color: 0xf4d35e, roughness: 0.55, side: THREE.DoubleSide, emissive: 0xf4d35e, emissiveIntensity: 0.18 });
  private tapeBits: THREE.Mesh[] = [];
  /** Lays a yellow tape around the body where a measurement is taken. */
  showMeasure(k: MeasureKey | null) {
    for (const m of this.tapeBits) { m.removeFromParent(); m.geometry.dispose(); }
    this.tapeBits = []; this.dirty = true;
    if (!k || !this.rig) return;
    const { seg, torsoLen: L, joint: j, headH } = this.rig, B = this.rig.body.m;
    const ring = (bone: string, id: keyof Rig['seg'], y: number) => {
      const pos: number[] = [], idx: number[] = [], n = 72;
      for (let i = 0; i <= n; i++) for (const d of [-7, 7]) { const t = (i / n) * Math.PI * 2, p = seg[id].point(y + d, t); pos.push(p[0] + Math.sin(t) * 3, y + d, p[2] + Math.cos(t) * 3); }
      for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      put(bone, pos, idx);
    };
    const put = (bone: string, pos: number[], idx: number[]) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.tapeMat); m.scale.setScalar(S); this.bone(bone).add(m); this.tapeBits.push(m);
    };
    /** Straight tape between two points in one bone's frame. */
    const line = (bone: string, a: [number, number, number], b: [number, number, number], flat: 'x' | 'y') => { const w = 7, o = flat === 'x' ? [w, 0, 0] : [0, w, 0]; put(bone, [a, b].flatMap((p) => [p[0] - o[0], p[1] - o[1], p[2], p[0] + o[0], p[1] + o[1], p[2]]), [0, 1, 2, 1, 3, 2]); };
    const front = (id: keyof Rig['seg'], y: number) => seg[id].point(y, 0)[2] + 10;
    const R: Partial<Record<MeasureKey, () => void>> = {
      chest: () => ring('torso', 'torso', 0.73 * L), underbust: () => ring('torso', 'torso', 0.6 * L), waist: () => ring('torso', 'torso', 0.44 * L), hip: () => ring('torso', 'torso', 0.14 * L), neck: () => ring('torso', 'torso', 1.05 * L),
      bicep: () => ring('armL', 'arm', -0.5 * j.upperArm), forearmG: () => ring('foreL', 'fore', -0.2 * j.foreArm), wrist: () => ring('foreL', 'fore', -0.98 * j.foreArm),
      thigh: () => ring('thighL', 'thigh', -40), kneeG: () => ring('shinL', 'shin', 0), calf: () => ring('shinL', 'shin', -0.3 * j.shin), ankle: () => ring('shinL', 'shin', -0.88 * j.shin), head: () => ring('head', 'head', 0.66 * headH),
      height: () => line('torso', [330, -B.inseam, 0], [330, B.height - B.inseam, 0], 'x'), inseam: () => line('torso', [0, -B.inseam, 40], [0, 0, 40], 'x'), kneeH: () => line('torso', [j.hip[0] + 34, -B.inseam, 90], [j.hip[0] + 34, B.kneeH - B.inseam, 90], 'x'),
      shoulder: () => line('torso', [-B.shoulder / 2, 0.915 * L, -140], [B.shoulder / 2, 0.915 * L, -140], 'y'), upperArm: () => line('armL', [0, 10, front('arm', -60)], [0, -j.upperArm, front('arm', -60)], 'x'), foreArm: () => line('foreL', [0, 0, front('fore', -60)], [0, -j.foreArm, front('fore', -60)], 'x'),
      foot: () => line('footL', [70, 0.27 * B.foot, -j.ankleY + 4], [70, -0.73 * B.foot, -j.ankleY + 4], 'x'),
    };
    R[k]?.();
  }
  private scanMesh?: THREE.Points;
  /** The raw scan as chalk dust over the mannequin, to check the fit by eye. */
  showScan(tris: Float32Array | null) {
    if (this.scanMesh) { this.scanMesh.removeFromParent(); this.scanMesh.geometry.dispose(); this.scanMesh = undefined; }
    if (tris) {
      const step = Math.max(1, Math.floor(tris.length / 3 / 40000)), p = new Float32Array(Math.ceil(tris.length / 3 / step) * 3);
      for (let i = 0, w = 0; i < tris.length / 3; i += step) { p[w++] = tris[i * 3] * S; p[w++] = tris[i * 3 + 1] * S; p[w++] = tris[i * 3 + 2] * S; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      this.scanMesh = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdff1ea, size: 0.006, transparent: true, opacity: 0.75 })); this.scene.add(this.scanMesh);
    }
    this.dirty = true;
  }

  recolor(r: Recipe) {
    this.recipe = r; this.look.uWear.value = r.wear;
    for (const m of this.partMesh.values()) this.dress(m, m.userData.part, r);
    this.bodyMat.color.set(r.colors.suit); this.mark(); this.dirty = true;
  }

  /** Show cut pieces in place of whole plates, or pass null to go back. */
  setPieces(list: PieceMesh[] | null) {
    for (const p of this.pieces) { p.removeFromParent(); p.geometry.dispose(); }
    this.pieces = [];
    for (const m of this.partMesh.values()) m.visible = !list;
    if (list && this.recipe) for (const p of list) {
      const m = new THREE.Mesh(this.geo(p.mesh)); m.castShadow = m.receiveShadow = true; m.scale.setScalar(S);
      m.userData = { key: p.key, part: p.part, shift: p.shift, piece: true, bone: p.bone }; this.dress(m, p.part, this.recipe); this.pieces.push(m); this.bone(p.bone).add(m);
    }
    this.place();
  }

  setPose(p: PoseId | Pose, ms = 550) {
    const raw = typeof p === 'string' ? POSES[p] : p, to = this.rig ? planted(this.rig, raw) : raw;
    if (this.clip) { this.clip = undefined; this.look.uPulse.value = 1; this.onMove?.(null); this.rule.visible = this.o.ruler !== false; }
    if (!ms || calm() || !this.rig) { this.pose = to; this.tween = undefined; this.place(); }
    else this.tween = { from: planted(this.rig, this.pose), to, t0: this.last || performance.now(), ms };
    this.dirty = true;
  }
  setExplode(x: number) { this.explode = x; this.place(); }
  setRuler(v: boolean) { this.o.ruler = v; this.rule.visible = v; this.dirty = true; }

  private bend(M: Record<string, M4>) {
    const t = this.torso, L = this.rig!.torsoLen; if (!t) return;
    const flat = !this.pose.bend && !this.pose.side && !this.pose.turn;
    if (flat && !t.bent) return;
    const inv = rigidInv(M.torso), A = mmul(inv, M.waist), B = mmul(inv, M.chest), P = t.mesh.geometry.attributes.position, N = t.mesh.geometry.attributes.normal, p = P.array as Float32Array, n = N.array as Float32Array, s = t.p, q = t.n;
    const ss = (x: number) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };
    for (let i = 0; i < s.length; i += 3) {
      const u = s[i + 1] / L, a = ss((u - 0.22) / 0.22), b = ss((u - 0.44) / 0.2), w0 = 1 - a, w1 = a * (1 - b), w2 = a * b, x = s[i], y = s[i + 1], z = s[i + 2], nx = q[i], ny = q[i + 1], nz = q[i + 2];
      for (let k = 0; k < 3; k++) {
        p[i + k] = w0 * s[i + k] + w1 * (A[k] * x + A[4 + k] * y + A[8 + k] * z + A[12 + k]) + w2 * (B[k] * x + B[4 + k] * y + B[8 + k] * z + B[12 + k]);
        n[i + k] = w0 * q[i + k] + w1 * (A[k] * nx + A[4 + k] * ny + A[8 + k] * nz) + w2 * (B[k] * nx + B[4 + k] * ny + B[8 + k] * nz);
      }
    }
    P.needsUpdate = N.needsUpdate = true; t.bent = !flat;
  }

  private place(now = this.last) {
    if (!this.rig) return;
    const M = solvePose(this.rig, this.pose);
    for (const [k, g] of this.bones) { const m = M[k]; if (!m) continue; g.matrix.fromArray(m); g.matrix.elements[12] *= S; g.matrix.elements[13] *= S; g.matrix.elements[14] *= S; g.matrixWorldNeedsUpdate = true; }
    this.bend(M);
    for (const h of this.hands) {
      const g = this.pose[h.right ? 'R' : 'L'].grip; if (Math.abs(g - h.grip) < 0.004) continue; h.grip = g;
      const q = new THREE.Matrix4(), s = new THREE.Vector3(); fingers(this.rig, clamp(g, 0, 1)).forEach((f, i) => { q.fromArray(h.right ? mmul(mmul(MIRROR, f.m), MIRROR) : f.m); q.scale(s.set(f.r, (f.l + f.r * 0.8) / 4.2, f.r)); h.mesh.setMatrixAt(i, q); }); h.mesh.instanceMatrix.needsUpdate = true;
    }
    this.blobs.forEach((b, i) => { const m = M[i ? 'footR' : 'footL'], d = [-m[4], -m[6]], h = m[13] * S - 0.06; b.position.set(m[12] * S + d[0] * 0.07, 0.002 + i * 0.0004, m[14] * S + d[1] * 0.07); b.rotation.z = Math.atan2(d[0], d[1]); (b.material as THREE.MeshBasicMaterial).opacity = clamp(0.95 - h * 2.2, 0, 0.95); b.scale.setScalar(1 + Math.max(0, h) * 0.8); });
    const x = this.explode, c = new THREE.Vector3(), q = new THREE.Vector3(), inv = new THREE.Matrix3();
    for (const m of [...this.partMesh.values(), ...this.pieces]) {
      m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.setScalar(S);
      const fly = this.enter?.at.get(m.userData.key);
      if (!x && !fly) { if (!this.pieces.length) m.visible = true; continue; }
      const g = m.parent as THREE.Group; inv.setFromMatrix4(g.matrix).transpose();
      m.geometry.boundingSphere ?? m.geometry.computeBoundingSphere();
      const mid = m.geometry.boundingSphere!.center;
      if (x) {
        if (m.userData.piece) { const s = m.userData.shift; m.position.set(s[0], s[1], s[2]).multiplyScalar(S * x); }
        c.copy(mid).multiplyScalar(S).applyMatrix4(g.matrix);
        q.set(c.x * 0.9, (c.y - 1) * 0.32, c.z * 1.6 + Math.sign(c.z) * 0.06).multiplyScalar(x * 1.1); m.position.add(q.applyMatrix3(inv));
      }
      if (fly) {
        const t = (now - fly.t) / 430; m.visible = t > 0; if (t <= 0) continue;
        const k = Math.min(1, t), e = k < 0.78 ? 1 - (k / 0.78) ** 2.2 : -0.055 * Math.sin(((k - 0.78) / 0.22) * Math.PI), sq = t > 0.78 ? 1 + 0.12 * Math.exp(-(t - 0.78) * 7) * Math.cos((t - 0.78) * 16) : 1;
        m.quaternion.identity().slerp(fly.rot, clamp(e, 0, 1)); m.scale.setScalar(S * sq);
        q.copy(mid).multiplyScalar(S); c.copy(q).multiplyScalar(sq).applyQuaternion(m.quaternion); m.position.add(q.sub(c)).add(c.copy(fly.from).multiplyScalar(e).applyMatrix3(inv));
        if (k >= 0.78 && !fly.hit) { fly.hit = true; c.copy(mid).multiplyScalar(S).applyMatrix4(g.matrix); this.fx.burst(c, new THREE.Color('#f4d35e'), 9, 1.5, { size: 0.013, life: 0.42 }); this.fx.shake = Math.max(this.fx.shake, 0.22); }
      }
    }
    this.dirty = true;
  }

  select(key: string | null) { this.selected = key; this.mark(); this.dirty = true; }
  private mark() {
    for (const m of [...this.partMesh.values(), ...this.pieces]) {
      const dim = this.selected && m.userData.key !== this.selected && m.userData.part !== this.selected && !String(m.userData.key).startsWith(this.selected + '-');
      const src = this.recipe; if (!src) continue;
      this.dress(m, m.userData.part, src);
      if (dim && m.geometry.userData.skins) m.material = (m.geometry.userData.skins as string[]).map((q) => skinMaterial(q, true)); else if (dim) m.material = (m.material as THREE.Material[]).map((a) => this.ghost(a as THREE.MeshPhysicalMaterial));
    }
  }
  private ghosts = new Map<THREE.Material, THREE.MeshPhysicalMaterial>();
  private ghost(a: THREE.MeshPhysicalMaterial) {
    let g = this.ghosts.get(a);
    if (!g) { g = new THREE.MeshPhysicalMaterial(a.vertexColors ? { vertexColors: true, color: 0x5f8780, roughness: 0.8 } : { color: a.color.clone().lerp(new THREE.Color(MAT), 0.72), roughness: 0.8 }); this.ghosts.set(a, g); }
    return g;
  }
  pick(x: number, y: number): string | null {
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.cam);
    const list = this.pieces.length ? this.pieces : [...this.partMesh.values()];
    return (ray.intersectObjects(list, false)[0]?.object.userData.key as string) ?? null;
  }

  /** The plate and the triangle of its solid under the pointer, for painting areas. */
  pickFace(x: number, y: number): { key: string; tri: number } | null {
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.cam);
    const h = ray.intersectObjects([...this.partMesh.values()], false)[0], g = h && (h.object as THREE.Mesh).geometry;
    return h && h.faceIndex != null && g.userData.from ? { key: h.object.userData.key, tri: (g.userData.from as Uint32Array)[h.faceIndex] } : null;
  }

  /** Move the camera to frame one plate, or the whole suit. */
  frame(key: string | null, animate = true, dirDeg?: number) {
    if (!this.controls) return;
    const box = new THREE.Box3(), H = (this.body?.m.height ?? 1780) * S;
    let hit = key ? [...this.partMesh.values(), ...this.pieces].filter((m) => m.visible && (m.userData.key === key || m.userData.part === key)) : [];
    if (hit.length > 1 && key === hit[0].userData.part && hit[0].userData.out) hit = hit.slice(0, 1); // one of a pair, seen from its own side
    this.scene.updateMatrixWorld(true);
    if (hit.length) hit.forEach((m) => box.expandByObject(m));
    else box.set(new THREE.Vector3(-0.42, this.controls && this.canvas.isConnected ? -0.13 : 0, -0.2), new THREE.Vector3(0.42, H + 0.08, 0.2));
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const v = Math.tan((this.cam.fov * Math.PI) / 360), d = Math.max(s.y / 2 / v, Math.max(s.x, s.z) / 2 / v / this.cam.aspect) * (hit.length ? 1.45 : 1.1) + s.z / 2;
    const dir = this.cam.position.clone().sub(this.controls.target).normalize();
    if (dirDeg !== undefined) dir.set(Math.sin((dirDeg * Math.PI) / 180), 0.12, Math.cos((dirDeg * Math.PI) / 180)).normalize();
    else if (hit[0]?.userData.out) { const o = (hit[0].userData.out as THREE.Vector3).clone().transformDirection(hit[0].parent!.matrixWorld); dir.set(o.x, Math.min(hit[0].userData.part === 'helm' ? 0.2 : 0.75, Math.max(0.12, o.y)), o.z).normalize(); }
    else if (hit.length) { const o = c.clone().setY(0); if (o.length() > 0.05) dir.lerp(o.normalize().setY(0.18), 0.55).normalize(); }
    else if (dir.y > 0.25) dir.setY(0.12).normalize(); // the whole body again, after a look from above
    const p1 = c.clone().addScaledVector(dir, d);
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.zoomT = { p0: this.cam.position.clone(), p1, t0: this.controls.target.clone(), t1: c, at: performance.now() };
    else { this.cam.position.copy(p1); this.controls.target.copy(c); this.controls.update(); this.dirty = true; }
  }

  setTags(tags: Tag[], els: Map<string, HTMLElement>) { this.tags = tags; this.tagEls = els; this.dirty = true; }
  private placeTags() {
    if (!this.tags.length) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new THREE.Vector3(), M = new THREE.Matrix4();
    for (const t of this.tags) {
      const el = this.tagEls.get(t.id), g = this.bones.get(t.bone);
      if (!el || !g) continue;
      const m = this.pieces.find((q) => q.userData.key === t.id) ?? this.partMesh.get(t.id);
      M.copy(g.matrix); v.set(t.at[0] * S, t.at[1] * S, t.at[2] * S); if (m) v.add(m.position);
      v.applyMatrix4(M).project(this.cam);
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%)`;
      el.style.visibility = v.z > 1 ? 'hidden' : 'visible'; el.style.zIndex = String(Math.round((1 - v.z) * 10000));
    }
  }

  dispose() {
    this.disposed = true; this.offSkin?.(); cancelAnimationFrame(this.raf); this.controls?.dispose(); this.composer?.dispose(); this.fx.dispose();
    this.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of [...this.mats.values(), ...this.ghosts.values(), this.bodyMat]) m.dispose();
    dropStudio(this.gl); this.gl.dispose();
  }
}
