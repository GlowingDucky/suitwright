import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import type { Solid } from './patch';
import type { M4, V3 } from './vec';

export type MF = ManifoldToplevel;
let ready: Promise<MF> | null = null;

/** Loads the solid-geometry kernel once. `bytes` lets the single-file build and Node hand over the wasm. */
export function kernel(bytes?: () => Promise<ArrayBuffer | Uint8Array>): Promise<MF> {
  ready ??= (async () => {
    const init = (await import('manifold-3d')).default as (o?: object) => Promise<MF>;
    const wasmBinary = bytes ? await bytes() : undefined;
    const m = await init(wasmBinary ? { wasmBinary, instantiateWasm: (im: WebAssembly.Imports, ok: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => { WebAssembly.instantiate(wasmBinary as BufferSource, im).then((r) => { const q = r as unknown as WebAssembly.WebAssemblyInstantiatedSource; ok(q.instance, q.module); }); return {}; } } : undefined);
    m.setup();
    return m;
  })();
  return ready;
}

/** Colour zones survive cutting because each zone is its own mesh run. Returns the run ids. */
export function toManifold(mf: MF, s: Solid): { m: Manifold; ids: number[] } {
  const first = mf.Manifold.reserveIDs(4), ids = [0, 1, 2, 3].map((z) => first + z);
  const n = s.idx.length / 3, tri = new Uint32Array(s.idx.length), runIndex: number[] = [], runOriginalID: number[] = [];
  let w = 0;
  for (let z = 0; z < 4; z++) {
    const at = w;
    for (let i = 0; i < n; i++) if (s.zone[i] === z) { tri[w++] = s.idx[i * 3]; tri[w++] = s.idx[i * 3 + 1]; tri[w++] = s.idx[i * 3 + 2]; }
    if (w > at) { runIndex.push(at); runOriginalID.push(ids[z]); }
  }
  runIndex.push(w);
  const mesh = new mf.Mesh({ numProp: 3, vertProperties: s.pos, triVerts: tri, runIndex: new Uint32Array(runIndex), runOriginalID: new Uint32Array(runOriginalID) });
  return { m: new mf.Manifold(mesh), ids };
}

export function fromManifold(m: Manifold, ids: number[]): Solid {
  const g = m.getMesh(), n = g.triVerts.length / 3, zone = new Uint8Array(n).fill(1);
  for (let r = 0; r < g.runOriginalID.length; r++) {
    const z = ids.indexOf(g.runOriginalID[r]);
    zone.fill(z < 0 ? 1 : z, g.runIndex[r] / 3, g.runIndex[r + 1] / 3);
  }
  let pos = g.vertProperties as Float32Array;
  if (g.numProp > 3) { const p = new Float32Array((pos.length / g.numProp) * 3); for (let i = 0; i < p.length / 3; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = pos[i * g.numProp + k]; pos = p; }
  // Runs split vertices; weld them again so the exported file is one closed shell.
  const idx = g.triVerts.slice(), from = g.mergeFromVert, to = g.mergeToVert;
  if (from?.length) { const map = new Map<number, number>(); for (let i = 0; i < from.length; i++) map.set(from[i], to[i]); for (let i = 0; i < idx.length; i++) { let v = idx[i]; while (map.has(v)) v = map.get(v)!; idx[i] = v; } }
  return { pos: pos.slice(), idx, zone };
}

export const mat4 = (m: M4) => m as unknown as Parameters<Manifold['transform']>[0];
export const v3 = (v: V3) => v as [number, number, number];
