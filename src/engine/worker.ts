import type { Body } from './measures';
import type { PartId, Recipe } from './recipe';
import { type CutOpts, type CutPart, cutPart, keySolid, loopSolid, pinSolid } from './cut';
import { fixMotion, type MoveId, type MoveResult, testMotion } from './motion';
import { buildSuit, plainPlate } from './parts';
import { kernel } from './kernel';
import { addRaw, prepare, type Raw } from './import';
import { bounds, type Solid } from './patch';
import { rigFor } from './body';
import { getRaw } from './import';
import { type Seat, tint, TUBE, wearable, type Worn } from './wear';
import { type Frame, solidPiece, splitFigure } from './figure';
import { example, EXAMPLE, type Example } from '../sculpt/example';

export type Req =
  | { t: 'init'; wasm: string }
  | { t: 'mesh'; raw: Raw }
  | { t: 'cut'; body: Body; recipe: Recipe; parts: { id: PartId; opts: CutOpts }[] }
  | { t: 'motion'; body: Body; recipe: Recipe }
  | { t: 'fix'; body: Body; recipe: Recipe; move: MoveId }
  | { t: 'wear'; body: Body; recipe: Recipe; id: PartId; src: string; seat: Seat; how: Parameters<typeof wearable>[6]; name: string; as: string }
  | { t: 'prep'; id: string; name: string; pos: Float32Array; rgb?: Uint8Array }
  | { t: 'example'; kind: Example }
  | { t: 'split'; pos: Float32Array; code: Uint8Array; layer: Uint8Array; frame: Frame }
  | { t: 'print'; body: Body; recipe: Recipe; id: PartId; pos: Float32Array; line: [number, number, number][]; how: Parameters<typeof wearable>[6]; name: string; as: string; most: number }
  | { t: 'joint'; kind: 'key' | 'pin' | 'loop25' | 'loop40'; tol: number };
export type Res = { n: number } & ({ part: CutPart; id: PartId } | { motion: MoveResult[]; recipe?: Recipe; solved?: boolean } | { solid: Solid } | { worn: Worn } | { split: Uint8Array; shells: Int32Array } | { raw: Raw } | { done: true } | { error: string });

// The worker is inlined as a blob, so it cannot resolve files next to the page. The page tells it where the wasm is.
let wasmUrl = '';
const bytes = async () => {
  if (wasmUrl.startsWith('data:')) { const b = atob(wasmUrl.slice(wasmUrl.indexOf(',') + 1)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); }
  const r = await fetch(wasmUrl);
  if (!r.ok) throw new Error('The geometry engine did not load. Check your connection and reload.');
  return r.arrayBuffer();
};
let newest = 0;
self.onmessage = async (e: MessageEvent<{ n: number; q: Req }>) => {
  const { n, q } = e.data, post = (r: object) => (self as unknown as Worker).postMessage({ n, ...r });
  if (q.t === 'init') { wasmUrl = q.wasm; return; }
  if (q.t === 'mesh') { addRaw(q.raw); return; }
  try {
    if (q.t === 'prep') { const raw = prepare(q.id, q.name, q.pos, null, q.rgb); addRaw(raw); post({ raw }); post({ done: true }); return; }
    if (q.t === 'split') { const shells = new Int32Array(q.code.length); post({ split: splitFigure(q.pos, q.code, q.layer, q.frame, shells), shells }); post({ done: true }); return; }
    if (q.t === 'example') { const m = example(q.kind), raw = prepare(EXAMPLE[q.kind], `Reef ${q.kind === 'helm' ? 'helmet' : q.kind === 'pauldron' ? 'shoulder' : 'forearm'}`, m.pos, null, m.rgb); addRaw(raw); post({ raw }); post({ done: true }); return; }
    const mf = await kernel(bytes);
    if (q.t === 'cut') {
      newest = n;
      for (const p of q.parts) {
        for (const b of buildSuit(q.body, q.recipe, 5, [p.id])) { const c0 = q.recipe.parts[p.id], own = b.side === 'R' && c0?.fileR ? c0.fileR : c0?.file, tube = TUBE[p.id], y = bounds(b.solid.pos), halves = own?.from?.halves && tube ? rigFor(q.body).seg[tube].at(p.id === 'helm' ? rigFor(q.body).headH * 0.5 : (y.lo[1] + y.hi[1]) / 2).cz : undefined, part = cutPart(mf, b, { ...p.opts, halves }), c = b.solid.rgb; if (c) for (const x of part.pieces) x.solid.rgb ??= tint(b.solid.pos, c, x.solid.pos); post({ part, id: p.id }); }
        await new Promise((r) => setTimeout(r)); // let a newer request interrupt this one
        if (newest !== n) return;
      }
    } else if (q.t === 'motion') post({ motion: testMotion(mf, q.body, q.recipe) });
    else if (q.t === 'fix') { const f = fixMotion(mf, q.body, q.recipe, q.move); post({ motion: f.result, recipe: f.recipe, solved: f.solved }); }
    else if (q.t === 'print') { const rig = rigFor(q.body), { raw, middle } = solidPiece(q.pos, q.line, q.as, q.name, q.most), b = bounds(plainPlate(rig, q.recipe, q.id).pos), w = wearable(mf, rig, q.recipe, q.id, raw, { rot: 0, unit: 1, size: 1, flip: false, pos: middle.map((v, n) => v - (b.lo[n] + b.hi[n]) / 2) as Seat['pos'] }, { ...q.how, open: true }, q.name, q.as); addRaw(w.raw); post({ worn: w }); }
    else if (q.t === 'wear') { const raw = getRaw(q.src); if (!raw) throw new Error('This file is not on this device.'); const w = wearable(mf, rigFor(q.body), q.recipe, q.id, raw, q.seat, q.how, q.name, q.as); addRaw(w.raw); post({ worn: w }); }
    else post({ solid: q.kind === 'key' ? keySolid(mf, q.tol) : q.kind === 'pin' ? pinSolid(mf) : loopSolid(mf, q.kind === 'loop25' ? 25 : 40) });
    post({ done: true });
  } catch (err) { post({ error: err instanceof Error ? err.message : String(err) }); }
};
