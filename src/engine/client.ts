import EngineWorker from './worker?worker&inline';
import type { Req, Res } from './worker';
import { getRaw, type Raw, refsOf } from './import';
import { unmade } from './skins';
import wasm from 'manifold-3d/manifold.wasm?url';

let w: Worker | null = null, seq = 0;
/** Files the worker already has a copy of. */
const sent = new Set<string>();
const open = new Map<number, { on?: (r: Res) => void; ok: (r: Res[]) => void; no: (e: Error) => void; got: Res[] }>();
function start(onfail: () => void) {
  const k = new EngineWorker(); k.postMessage({ n: 0, q: { t: 'init', wasm: wasm.startsWith('data:') ? wasm : new URL(wasm, document.baseURI).href } });
  k.onmessage = (e: MessageEvent<Res>) => {
    const r = e.data, o = open.get(r.n); if (!o) return;
    if ('error' in r) { open.delete(r.n); o.no(new Error(r.error)); } else if ('done' in r) { open.delete(r.n); o.ok(o.got); } else { o.got.push(r); o.on?.(r); }
  };
  k.onerror = (e) => { for (const o of open.values()) o.no(new Error(e.message || 'The geometry engine stopped.')); open.clear(); onfail(); }; return k;
}
const worker = () => (w ??= start(() => { sent.clear(); w = null; }));
/** Starts the main worker afresh when it is idle. The geometry engine keeps all memory it ever used. */
export function renew() { if (!w || open.size) return; w.terminate(); w = null; sent.clear(); }
/** Extra workers for the heavy, independent job of making print shapes. They are closed afterwards, because each holds a lot of memory. */
export function crew(n: number): { lanes: number; ask: (lane: number, q: Req) => Promise<Res[]>; close: () => void } {
  const l = Array.from({ length: n }, () => start(() => undefined));
  return { lanes: n, ask: (lane, q) => { const id = ++seq; return new Promise<Res[]>((ok, no) => { open.set(id, { ok, no, got: [] }); l[lane].postMessage({ n: id, q }); }); }, close: () => l.forEach((k) => k.terminate()) };
}
/** Welds and measures a file in the background. */
export async function makeExample(kind: Extract<Req, { t: 'example' }>['kind']): Promise<Raw> { const r = (await ask({ t: 'example', kind }).done)[0]; if (!r || !('raw' in r)) throw new Error('The example could not be made.'); return r.raw; }
export async function prep(id: string, name: string, pos: Float32Array, rgb?: Uint8Array): Promise<Raw> {
  const r = (await ask({ t: 'prep', id, name, pos, rgb }).done)[0]; if (!r || !('raw' in r)) throw new Error('This file could not be read.');
  sent.add(id); return r.raw;
}
/** Runs geometry work off the main thread. Call `cancel` to ignore a result that is no longer wanted. */
export function ask(q: Req, on?: (r: Res) => void): { done: Promise<Res[]>; cancel: () => void } {
  const n = ++seq, done = new Promise<Res[]>((ok, no) => open.set(n, { on, ok, no, got: [] }));
  const w0 = worker();
  if ('recipe' in q) for (const f of refsOf(q.recipe)) { if (unmade(f)) continue; const raw = getRaw(f.id); if (raw && !sent.has(f.id)) { sent.add(f.id); w0.postMessage({ n: 0, q: { t: 'mesh', raw } }); } }
  if (q.t === 'wear' && !sent.has(q.src)) { const raw = getRaw(q.src); if (raw) { sent.add(q.src); w0.postMessage({ n: 0, q: { t: 'mesh', raw } }); } }
  w0.postMessage({ n, q });
  return { done, cancel: () => open.delete(n) };
}
