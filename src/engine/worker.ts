import type { Body } from './measures';
import type { PartId, Recipe } from './recipe';
import { type CutOpts, type CutPart, cutPart, keySolid, loopSolid, pinSolid } from './cut';
import { fixMotion, type MoveId, type MoveResult, testMotion } from './motion';
import { buildSuit } from './parts';
import { kernel } from './kernel';
import { addRaw, type Raw } from './import';
import type { Solid } from './patch';

export type Req =
  | { t: 'init'; wasm: string }
  | { t: 'mesh'; raw: Raw }
  | { t: 'cut'; body: Body; recipe: Recipe; parts: { id: PartId; opts: CutOpts }[] }
  | { t: 'motion'; body: Body; recipe: Recipe }
  | { t: 'fix'; body: Body; recipe: Recipe; move: MoveId }
  | { t: 'joint'; kind: 'key' | 'pin' | 'loop25' | 'loop40'; tol: number };
export type Res = { n: number } & ({ part: CutPart; id: PartId } | { motion: MoveResult[]; recipe?: Recipe; solved?: boolean } | { solid: Solid } | { done: true } | { error: string });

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
    const mf = await kernel(bytes);
    if (q.t === 'cut') {
      newest = n;
      for (const p of q.parts) {
        for (const b of buildSuit(q.body, q.recipe, 5, [p.id])) post({ part: cutPart(mf, b, p.opts), id: p.id });
        await new Promise((r) => setTimeout(r)); // let a newer request interrupt this one
        if (newest !== n) return;
      }
    } else if (q.t === 'motion') post({ motion: testMotion(mf, q.body, q.recipe) });
    else if (q.t === 'fix') { const f = fixMotion(mf, q.body, q.recipe, q.move); post({ motion: f.result, recipe: f.recipe, solved: f.solved }); }
    else post({ solid: q.kind === 'key' ? keySolid(mf, q.tol) : q.kind === 'pin' ? pinSolid(mf) : loopSolid(mf, q.kind === 'loop25' ? 25 : 40) });
    post({ done: true });
  } catch (err) { post({ error: err instanceof Error ? err.message : String(err) }); }
};
