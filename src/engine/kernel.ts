import init from 'manifold-3d';
import type { MF } from './solid';

let ready: Promise<MF> | null = null;

/** Loads the solid-geometry kernel once. `bytes` lets the single-file build and Node hand over the wasm. */
export function kernel(bytes?: () => Promise<ArrayBuffer | Uint8Array>): Promise<MF> {
  ready ??= (async () => {
        const wasmBinary = bytes ? await bytes() : undefined;
    const m = await (init as (o?: object) => Promise<MF>)(wasmBinary ? { wasmBinary, instantiateWasm: (im: WebAssembly.Imports, ok: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => { WebAssembly.instantiate(wasmBinary as BufferSource, im).then((r) => { const q = r as unknown as WebAssembly.WebAssemblyInstantiatedSource; ok(q.instance, q.module); }); return {}; } } : undefined);
    m.setup();
    return m;
  })();
  return ready;
}

