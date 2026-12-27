// Renders pictures for the catalogue and the landing page. Dev only, not part of the build.
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import * as THREE from 'three';
import { Stage, type PieceMesh } from '../src/three/stage';
import { makeBody } from '../src/engine/measures';
import { DEFAULT_RECIPE, type PartId } from '../src/engine/recipe';
import { SAMPLES } from '../src/data/community';
import { cutPart, laid, type JointId } from '../src/engine/cut';
import { kernel } from '../src/engine/solid';
import { buildSuit, PARTS } from '../src/engine/parts';
import { toDraw } from '../src/engine/patch';
const c = document.getElementById('c') as HTMLCanvasElement;
const st = new Stage(c, { dpr: 1, preserve: true });
const W = window as any;
const setup = (w: number, h: number, ruler: boolean) => { c.style.width = w + 'px'; c.style.height = h + 'px'; st.resize(w, h); st.setRuler(ruler); };
W.shot = (o: any) => {
  const { w = 900, h = 1100, body = {}, r = {}, pose = 'stand', deg = 20, explode = 0, focus = null, id, sp = 6, ruler = true, shift = 0 } = o;
  st.shift = shift; setup(w, h, ruler);
  const d = SAMPLES.find((s) => s.id === id), b = o.body || !d ? makeBody({ id: 'x', name: 'x', height: 1780, weight: 75, frame: 'even', ...body }) : d.body;
  st.setPieces(null); st.setSuit(b, d?.recipe ?? { ...DEFAULT_RECIPE, ...r, colors: { ...DEFAULT_RECIPE.colors, ...r.colors } }, sp); st.setPose(pose, 0); st.setExplode(explode); st.frame(focus, false, deg); if (o.cam) { st.cam.position.set(...(o.cam as [number, number, number])); st.controls!.target.set(...(o.at as [number, number, number])); st.controls!.update(); } st.draw();
};
/** Lays the pieces of some plates on the mat, or shows one seam from the inside. */
W.pieces = async (o: any) => {
  const mf = await kernel(async () => (await fetch(wasmUrl)).arrayBuffer()), d = SAMPLES.find((s) => s.id === o.id)!, b = d.body;
  setup(o.w, o.h, false); st.shift = 0; st.setSuit(b, d.recipe, 8); st.setPose('stand', 0); st.setExplode(0);
  const list: PieceMesh[] = [];
  for (const s of buildSuit(b, d.recipe, 4, o.parts as PartId[])) for (const p of cutPart(mf, s, { bed: o.bed ?? [256, 256, 256], joint: o.joint as JointId, tol: 0.2, label: true }).pieces) if (!o.only || o.only.includes(p.code)) list.push({ key: p.code, bone: PARTS[p.part].bone + (PARTS[p.part].lr ? p.side : ''), part: p.part, mesh: toDraw(p.solid), shift: p.shift, ...{ p } } as any);
  const bodyHidden = (v: boolean) => st.scene.traverse((q) => { if (q.userData.skin) q.visible = v; });
  bodyHidden(false); st.setPieces(list); st.setExplode(0);
  if (o.inside) {
    st.setPieces([]); const g = new THREE.Group(); st.scene.add(g);
    for (const q of list as any[]) { const m = new THREE.Mesh((st as any).geo(q.mesh), undefined); (st as any).dress(m, q.part, d.recipe); m.scale.setScalar(0.001); m.castShadow = m.receiveShadow = true; const h = new THREE.Group(); h.add(m); m.position.set((q.shift[0] * o.inside) / 1000, -0.42, 0); h.rotation.x = Math.PI / 2; h.position.y = 0.19; g.add(h); }
    st.cam.position.set(...(o.cam as [number, number, number])); st.controls!.target.set(...(o.at as [number, number, number])); st.controls!.minDistance = 0.1; st.controls!.update(); st.draw(); g.removeFromParent();
  } else if (o.flat) {
    st.setPieces([]);
    let x = -o.span / 2, z = -0.3, row = 0; const g = new THREE.Group(); st.scene.add(g);
    for (const q of list as any[]) { const s = { ...q.p.solid, pos: laid(q.p) }, m = new THREE.Mesh((st as any).geo(toDraw(s)), undefined); (st as any).dress(m, q.part, d.recipe); m.scale.setScalar(0.001); m.rotation.x = -Math.PI / 2; const sx = q.p.size[0] / 1000, sy = q.p.size[1] / 1000; if (x + sx > o.span / 2) { x = -o.span / 2; z += row + 0.03; row = 0; } m.position.set(x, 0.001, z + sy); m.castShadow = m.receiveShadow = true; g.add(m); x += sx + 0.03; row = Math.max(row, sy); }
    st.cam.position.set(...(o.cam as [number, number, number])); st.controls!.target.set(...(o.at as [number, number, number])); st.controls!.update(); st.draw(); g.removeFromParent();
  } else { st.cam.position.set(...(o.cam as [number, number, number])); st.controls!.target.set(...(o.at as [number, number, number])); st.controls!.minDistance = 0.1; st.controls!.update(); st.draw(); }
  bodyHidden(true); st.setPieces(null);
};
W.ready = true;
/** Plain-wall photo of a bare mannequin, to test the two-photo measuring. */
W.photo = (o: any) => {
  const b = makeBody({ id: 'x', name: 'x', height: 1780, weight: 88, frame: 'broad' }); setup(720, 1280, false); st.setSuit(b, { ...DEFAULT_RECIPE, colors: { ...DEFAULT_RECIPE.colors, suit: '#3d5a8c' } }, 9); st.clearSuit(); st.shift = 0;
  const rest = { fwd: 0, twist: 0, elbow: 4, hipFlex: 0, knee: 0 }, L = o.side ? { ...rest, raise: 4, hipOut: 0 } : { ...rest, raise: 28, hipOut: 7 };
  st.setPose({ L, R: L, yaw: 0, nod: 0, lean: 0, drop: 0 }, 0);
  st.scene.background = new THREE.Color('#cfcac0'); st.scene.fog = null; st.scene.traverse((q) => { if ((q as THREE.Mesh).geometry instanceof THREE.PlaneGeometry) ((q as THREE.Mesh).material as THREE.MeshStandardMaterial).map = null; });
  const a = o.side ? -Math.PI / 2 : 0; st.cam.position.set(Math.sin(a) * 4.6, 1, Math.cos(a) * 4.6); st.controls!.maxDistance = 9; st.controls!.target.set(0, 0.9, 0); st.controls!.update(); st.draw();
};
