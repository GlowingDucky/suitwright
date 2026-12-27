import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Body, MeasureKey } from '../engine/measures';
import { type Pose, type PoseId, POSES, type Rig, rigFor, skin, solvePose } from '../engine/body';
import { type Built, buildSuit } from '../engine/parts';
import { type DrawMesh, toDraw, ZONES } from '../engine/patch';
import { colorOf, type Finish, type PartId, type Recipe } from '../engine/recipe';
import { lerp } from '../engine/vec';

export const MAT = '#12564f';
const S = 0.001; // mm to metres

const FIN: Record<Finish, { r: number; m: number; c: number; cr: number }> = {
  matte: { r: 0.74, m: 0, c: 0, cr: 0.5 }, satin: { r: 0.42, m: 0.04, c: 0.25, cr: 0.42 }, gloss: { r: 0.26, m: 0.06, c: 1, cr: 0.08 }, metal: { r: 0.3, m: 0.86, c: 0.15, cr: 0.25 },
};

export interface PieceMesh { key: string; bone: string; part: PartId; mesh: DrawMesh; shift: [number, number, number]; tint?: string }
export interface Tag { id: string; text: string; bone: string; at: [number, number, number]; tone?: 'tape' | 'pin' }

let envCache: THREE.Texture | null = null, envFor: THREE.WebGLRenderer | null = null;
/** A photo studio: one big key softbox, a cool strip on the other side and a floor bounce. */
function studio(r: THREE.WebGLRenderer) {
  if (envCache && envFor === r) return envCache;
  const sc = new THREE.Scene();
  sc.background = new THREE.Color(0x26302f);
  const box = (w: number, h: number, p: [number, number, number], c: number, k: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...p); m.lookAt(0, 0, 0); sc.add(m);
  };
  box(5, 7, [-6, 4, 5], 0xfff3e2, 6); box(2, 8, [7, 2, 1], 0xd6f3ff, 7); box(2, 7, [-5, 2, -6], 0xdffaf2, 5); box(6, 2, [0, 7, 0], 0xffffff, 4); box(9, 9, [0, -5, 0], 0x2f7a70, 0.9); box(1.2, 4, [3.4, 1, 7], 0xffffff, 1.6);
  const g = new THREE.PMREMGenerator(r), t = g.fromScene(sc, 0.03).texture;
  g.dispose(); envCache = t; envFor = r;
  return t;
}

function matTexture() {
  const c = document.createElement('canvas'), n = 1024;
  c.width = c.height = n;
  const x = c.getContext('2d')!;
  x.fillStyle = MAT; x.fillRect(0, 0, n, n);
  // One tile is half a metre: lines every 1 cm, 5 cm and 10 cm.
  for (let i = 0; i <= 50; i++) {
    const p = (i / 50) * n, big = i % 10 === 0, mid = i % 5 === 0;
    x.strokeStyle = big ? 'rgba(196,236,222,.5)' : mid ? 'rgba(196,236,222,.24)' : 'rgba(196,236,222,.09)';
    x.lineWidth = big ? 3 : 1.6;
    x.beginPath(); x.moveTo(p, 0); x.lineTo(p, n); x.moveTo(0, p); x.lineTo(n, p); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 16); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Folding rule standing behind the suit. */
function ruler() {
  const h = 2200, c = document.createElement('canvas');
  c.width = 96; c.height = 2200;
  const x = c.getContext('2d')!;
  x.fillStyle = '#f4d35e'; x.fillRect(0, 0, 96, h);
  x.fillStyle = '#1d2a28'; x.textAlign = 'right'; x.textBaseline = 'middle';
  for (let mm = 0; mm <= h; mm += 10) {
    const y = h - mm, L = mm % 100 === 0 ? 52 : mm % 50 === 0 ? 38 : 22;
    x.fillRect(0, y - 1, L, mm % 100 === 0 ? 4 : 2);
    if (mm % 100 === 0 && mm > 0) { x.font = `${mm % 1000 === 0 ? 700 : 600} 34px "Archivo Variable", sans-serif`; x.save(); x.translate(72, y); x.rotate(-Math.PI / 2); x.textAlign = 'center'; x.fillText(String(mm / 10), 0, 0); x.restore(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.085, 2.2, 0.012), [0, 1, 2, 3, 4, 5].map((i) => new THREE.MeshStandardMaterial(i === 4 ? { map: t, roughness: 0.6 } : { color: 0xd9b945, roughness: 0.6 })));
  m.position.y = 1.1; m.castShadow = true;
  return m;
}

export interface StageOpts { ruler?: boolean; floor?: boolean; controls?: boolean; alpha?: boolean; dpr?: number; preserve?: boolean }

export class Stage {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(27, 1, 0.1, 40);
  readonly gl: THREE.WebGLRenderer;
  readonly controls?: OrbitControls;
  private bones = new Map<string, THREE.Group>();
  private partMesh = new Map<string, THREE.Mesh>();
  private pieces: THREE.Mesh[] = [];
  private mats = new Map<string, THREE.MeshPhysicalMaterial>();
  private bodyMat = new THREE.MeshPhysicalMaterial({ color: 0x23282c, roughness: 0.86, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x88a09a) });
  private rule: THREE.Mesh;
  private sun: THREE.DirectionalLight;
  private rig?: Rig;
  private body?: Body;
  private recipe?: Recipe;
  private pose: Pose = POSES.stand;
  private explode = 0;
  private dirty = true;
  private raf = 0;
  private spin = 0;
  private tween?: { from: Pose; to: Pose; t0: number; ms: number };
  private zoomT?: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; at: number };
  private tags: Tag[] = [];
  private tagEls = new Map<string, HTMLElement>();
  onTags?: (el: HTMLElement, x: number, y: number, hidden: boolean) => void;
  selected: string | null = null;
  shift = 0;
  disposed = false;

  constructor(readonly canvas: HTMLCanvasElement, o: StageOpts = {}) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !!o.alpha, preserveDrawingBuffer: !!o.preserve, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(o.dpr ?? Math.min(2, window.devicePixelRatio || 1));
    this.gl.toneMapping = THREE.ACESFilmicToneMapping; this.gl.toneMappingExposure = 0.92;
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap;
    if (!o.alpha) { this.scene.background = new THREE.Color(MAT); this.scene.fog = new THREE.Fog(new THREE.Color(MAT), 5.5, 10); }
    this.scene.environment = studio(this.gl); this.scene.environmentIntensity = 0.62;
    this.sun = new THREE.DirectionalLight(0xfff1dd, 2.1);
    this.sun.position.set(-1.7, 3.6, 2.6); this.sun.target.position.set(0, 0.9, 0);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 5; this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.012;
    Object.assign(this.sun.shadow.camera, { left: -1.4, right: 1.4, top: 1.5, bottom: -1.3, near: 0.5, far: 8 });
    this.scene.add(this.sun, this.sun.target);
    if (o.floor !== false) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(16 * 0.5, 16 * 0.5), new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.92, envMapIntensity: 0.25 }));
      f.rotation.x = -Math.PI / 2; f.receiveShadow = true; this.scene.add(f);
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
  }

  start() { const loop = (t: number) => { if (this.disposed) return; this.raf = requestAnimationFrame(loop); this.tick(t); }; this.raf = requestAnimationFrame(loop); }
  private tick(now: number) {
    if (this.tween) {
      const k = Math.min(1, (now - this.tween.t0) / this.tween.ms), e = k * k * (3 - 2 * k);
      this.pose = mixPose(this.tween.from, this.tween.to, e); this.place();
      if (k >= 1) this.tween = undefined;
    }
    if (this.zoomT && this.controls) {
      const z = this.zoomT, k = Math.min(1, (now - z.at) / 650), e = 1 - (1 - k) ** 3;
      this.cam.position.lerpVectors(z.p0, z.p1, e); this.controls.target.lerpVectors(z.t0, z.t1, e); this.dirty = true;
      if (k >= 1) this.zoomT = undefined;
    }
    if (this.spin && this.controls) { this.controls.autoRotate = true; this.controls.autoRotateSpeed = this.spin; } else if (this.controls) this.controls.autoRotate = false;
    this.controls?.update();
    if (this.dirty) { this.dirty = false; this.draw(); }
  }
  draw() { this.gl.render(this.scene, this.cam); this.placeTags(); }
  invalidate() { this.dirty = true; }
  autoSpin(v: number) { this.spin = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : v; }

  resize(w: number, h: number) {
    if (!w || !h) return;
    this.gl.setSize(w, h, false); this.cam.aspect = w / h;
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
    const put = (bone: string, geo: THREE.BufferGeometry) => { const m = new THREE.Mesh(geo, this.bodyMat); m.userData.skin = true; m.castShadow = m.receiveShadow = true; m.scale.setScalar(S); this.bone(bone).add(m); };
    const seg = (id: keyof Rig['seg'], bone: string, lr: boolean, rows = 36) => {
      const t = skin(rig.seg[id], rows, 40);
      const g = (flip: boolean) => {
        const q = new THREE.BufferGeometry(), p = t.pos.slice(), ix = t.idx.slice();
        if (flip) { for (let i = 0; i < p.length; i += 3) p[i] = -p[i]; for (let i = 0; i < ix.length; i += 3) { const a = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = a; } }
        q.setAttribute('position', new THREE.BufferAttribute(p, 3)); q.setIndex(new THREE.BufferAttribute(ix, 1)); q.computeVertexNormals(); return q;
      };
      if (lr) { put(bone + 'L', g(false)); put(bone + 'R', g(true)); } else put(bone, g(false));
    };
    seg('torso', 'torso', false, 70); seg('head', 'head', false, 40);
    seg('arm', 'arm', true); seg('fore', 'fore', true); seg('hand', 'hand', true, 24); seg('thigh', 'thigh', true); seg('shin', 'shin', true); seg('foot', 'foot', true, 30);
    for (const s of ['L', 'R']) { put('elbow' + s, new THREE.SphereGeometry(rig.elbowR * 1.0, 24, 18)); put('knee' + s, new THREE.SphereGeometry(rig.kneeR * 1.02, 24, 18)); }
    this.place();
  }

  private mat(color: string, zone: number, finish: Finish) {
    const k = `${color}|${zone === 3 ? 'g' : finish}`;
    let m = this.mats.get(k);
    if (!m) {
      const f = FIN[finish];
      m = zone === 3
        ? new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.55, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 })
        : new THREE.MeshPhysicalMaterial({ color, roughness: f.r, metalness: f.m, clearcoat: f.c, clearcoatRoughness: f.cr });
      this.mats.set(k, m);
    }
    return m;
  }
  private geo(d: DrawMesh) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nrm, 3));
    d.groups.forEach((q, i) => g.addGroup(q.start, q.count, i));
    g.userData.zones = d.groups.map((q) => q.zone);
    return g;
  }
  private dress(m: THREE.Mesh, part: PartId, r: Recipe) {
    m.material = (m.geometry.userData.zones as number[]).map((z) => this.mat(colorOf(r, part, ZONES[z]), z, r.finish));
  }

  /** Rebuild the plates. Returns them so callers can reuse the solids. */
  setSuit(body: Body, r: Recipe, spacing = 8): Built[] {
    this.setBody(body);
    const suit = buildSuit(body, r, spacing), seen = new Set<string>();
    for (const p of suit) {
      seen.add(p.key);
      let m = this.partMesh.get(p.key);
      if (!m) { m = new THREE.Mesh(); m.castShadow = m.receiveShadow = true; m.scale.setScalar(S); m.userData.part = p.id; m.userData.key = p.key; this.partMesh.set(p.key, m); this.bone(p.bone).add(m); }
      m.geometry.dispose(); m.geometry = this.geo(toDraw(p.solid)); m.userData.bone = p.bone;
      this.dress(m, p.id, r);
    }
    for (const [k, m] of this.partMesh) if (!seen.has(k)) { m.removeFromParent(); m.geometry.dispose(); this.partMesh.delete(k); }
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
    this.recipe = r;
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

  setPose(p: PoseId | Pose, ms = 700) {
    const to = typeof p === 'string' ? POSES[p] : p;
    if (!ms || matchMedia('(prefers-reduced-motion: reduce)').matches) { this.pose = to; this.tween = undefined; this.place(); }
    else this.tween = { from: this.pose, to, t0: performance.now(), ms };
    this.dirty = true;
  }
  setExplode(x: number) { this.explode = x; this.place(); }
  setRuler(v: boolean) { this.rule.visible = v; this.dirty = true; }

  private place() {
    if (!this.rig) return;
    const M = solvePose(this.rig, this.pose);
    for (const [k, g] of this.bones) { const m = M[k]; if (!m) continue; g.matrix.fromArray(m); g.matrix.elements[12] *= S; g.matrix.elements[13] *= S; g.matrix.elements[14] *= S; g.matrixWorldNeedsUpdate = true; }
    const x = this.explode, c = new THREE.Vector3(), q = new THREE.Vector3();
    for (const m of [...this.partMesh.values(), ...this.pieces]) {
      m.position.set(0, 0, 0);
      if (!x) continue;
      if (m.userData.piece) { const s = m.userData.shift; m.position.set(s[0], s[1], s[2]).multiplyScalar(S * x); }
      m.geometry.boundingSphere ?? m.geometry.computeBoundingSphere();
      const g = m.parent as THREE.Group;
      c.copy(m.geometry.boundingSphere!.center).multiplyScalar(S).applyMatrix4(g.matrix);
      q.set(c.x * 0.9, (c.y - 1) * 0.32, c.z * 1.6 + Math.sign(c.z) * 0.06).multiplyScalar(x * 1.1);
      m.position.add(q.applyMatrix3(new THREE.Matrix3().setFromMatrix4(g.matrix).transpose()));
    }
    this.dirty = true;
  }

  select(key: string | null) { this.selected = key; this.mark(); this.dirty = true; }
  private mark() {
    for (const m of [...this.partMesh.values(), ...this.pieces]) {
      const dim = this.selected && m.userData.key !== this.selected && m.userData.part !== this.selected && !String(m.userData.key).startsWith(this.selected + '-');
      const src = this.recipe; if (!src) continue;
      this.dress(m, m.userData.part, src);
      if (dim) m.material = (m.material as THREE.Material[]).map((a) => this.ghost(a as THREE.MeshPhysicalMaterial));
    }
  }
  private ghosts = new Map<THREE.Material, THREE.MeshPhysicalMaterial>();
  private ghost(a: THREE.MeshPhysicalMaterial) {
    let g = this.ghosts.get(a);
    if (!g) { g = a.clone(); g.color.lerp(new THREE.Color(MAT), 0.72); g.emissiveIntensity *= 0.2; g.roughness = 0.8; g.clearcoat = 0; g.metalness = 0; this.ghosts.set(a, g); }
    return g;
  }
  pick(x: number, y: number): string | null {
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.cam);
    const list = this.pieces.length ? this.pieces : [...this.partMesh.values()];
    return (ray.intersectObjects(list, false)[0]?.object.userData.key as string) ?? null;
  }

  /** Move the camera to frame one plate, or the whole suit. */
  frame(key: string | null, animate = true, dirDeg?: number) {
    if (!this.controls) return;
    const box = new THREE.Box3(), H = (this.body?.m.height ?? 1780) * S;
    const hit = key ? [...this.partMesh.values(), ...this.pieces].filter((m) => m.visible && (m.userData.key === key || m.userData.part === key)) : [];
    this.scene.updateMatrixWorld(true);
    if (hit.length) hit.forEach((m) => box.expandByObject(m));
    else box.set(new THREE.Vector3(-0.42, this.controls && this.canvas.isConnected ? -0.13 : 0, -0.2), new THREE.Vector3(0.42, H + 0.08, 0.2));
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const v = Math.tan((this.cam.fov * Math.PI) / 360), d = Math.max(s.y / 2 / v, Math.max(s.x, s.z) / 2 / v / this.cam.aspect) * (hit.length ? 1.45 : 1.1) + s.z / 2;
    const dir = this.cam.position.clone().sub(this.controls.target).normalize();
    if (dirDeg !== undefined) dir.set(Math.sin((dirDeg * Math.PI) / 180), 0.12, Math.cos((dirDeg * Math.PI) / 180)).normalize();
    else if (hit.length) { const o = c.clone().setY(0); if (o.length() > 0.05) dir.lerp(o.normalize().setY(0.18), 0.55).normalize(); }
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
    this.disposed = true; cancelAnimationFrame(this.raf); this.controls?.dispose();
    this.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of [...this.mats.values(), ...this.ghosts.values(), this.bodyMat]) m.dispose();
    if (envFor === this.gl) { envCache?.dispose(); envCache = null; envFor = null; }
    this.gl.dispose();
  }
}

function mixPose(a: Pose, b: Pose, t: number): Pose {
  const m = <T extends object>(p: T, q: T): T => Object.fromEntries(Object.keys(p).map((k) => [k, lerp((p as any)[k], (q as any)[k], t)])) as T;
  return { L: m(a.L, b.L), R: m(a.R, b.R), yaw: lerp(a.yaw, b.yaw, t), nod: lerp(a.nod, b.nod, t), lean: lerp(a.lean, b.lean, t), drop: lerp(a.drop, b.drop, t) };
}
