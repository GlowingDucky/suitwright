import EngineWorker from './worker?worker&inline';
import type { Req, Res } from './worker';
import { getRaw, refsOf } from './import';
import wasm from 'manifold-3d/manifold.wasm?url';

let w: Worker | null = null, seq = 0;
/** Files the worker already has a copy of. */
const sent = new Set<string>();
const open = new Map<number, { on?: (r: Res) => void; ok: (r: Res[]) => void; no: (e: Error) => void; got: Res[] }>();
function worker() {
  if (!w) {
    w = new EngineWorker();
    w.postMessage({ n: 0, q: { t: 'init', wasm: wasm.startsWith('data:') ? wasm : new URL(wasm, document.baseURI).href } });
    w.onmessage = (e: MessageEvent<Res>) => {
      const r = e.data, o = open.get(r.n);
      if (!o) return;
      if ('error' in r) { open.delete(r.n); o.no(new Error(r.error)); } else if ('done' in r) { open.delete(r.n); o.ok(o.got); } else { o.got.push(r); o.on?.(r); }
    };
    w.onerror = (e) => { for (const o of open.values()) o.no(new Error(e.message || 'The geometry engine stopped.')); open.clear(); sent.clear(); w = null; };
  }
  return w;
}
/** Runs geometry work off the main thread. Call `cancel` to ignore a result that is no longer wanted. */
export function ask(q: Req, on?: (r: Res) => void): { done: Promise<Res[]>; cancel: () => void } {
  const n = ++seq, done = new Promise<Res[]>((ok, no) => open.set(n, { on, ok, no, got: [] }));
  const w0 = worker();
  if ('recipe' in q) for (const f of refsOf(q.recipe)) { const raw = getRaw(f.id); if (raw && !sent.has(f.id)) { sent.add(f.id); w0.postMessage({ n: 0, q: { t: 'mesh', raw } }); } }
  w0.postMessage({ n, q });
  return { done, cancel: () => open.delete(n) };
}
