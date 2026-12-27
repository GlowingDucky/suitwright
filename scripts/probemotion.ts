import { makeBody } from '../src/engine/measures';
import { DEFAULT_RECIPE, STYLES, type StyleId } from '../src/engine/recipe';
import { kernel } from '../src/engine/solid';
import { testMotion, fixMotion } from '../src/engine/motion';
import { compareFit } from '../src/engine/refit';
import fs from 'node:fs';
const mf = await kernel(async () => fs.readFileSync('node_modules/manifold-3d/manifold.wasm'));
const b = makeBody({ id: 'a', name: 'a', height: 1780, weight: 75, frame: 'even' });
for (const st of Object.keys(STYLES) as StyleId[]) { const t = performance.now(); const r = { ...DEFAULT_RECIPE, style: st };
  const m = testMotion(mf, b, r); console.log(st, (performance.now() - t).toFixed(0) + 'ms', m.map((x) => `${x.id} ${x.reach}/${x.need}${x.ok ? '' : ' FAIL'} ${x.hits ?? ''} r${x.rest}`).join(' | '));
  for (const x of m) if (!x.ok) { const f = fixMotion(mf, b, r, x.id); console.log('   fix', x.id, f.solved, f.result.find((q) => q.id === x.id)!.reach); } }
const c = makeBody({ id: 'c', name: 'c', height: 1880, weight: 98, frame: 'broad' }), d = makeBody({ id: 'd', name: 'd', height: 1650, weight: 62, frame: 'curved' });
console.table(compareFit(c, d, DEFAULT_RECIPE).map((x) => ({ ...x, w: x.w.toFixed(2), d: x.d.toFixed(2), l: x.l.toFixed(2), naive: x.naive.toFixed(1) })));
