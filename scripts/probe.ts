import { makeBody } from '../src/engine/measures';
import { buildSuit } from '../src/engine/parts';
import { DEFAULT_RECIPE, STYLES, CRESTS, type StyleId, type CrestId } from '../src/engine/recipe';
import { bounds, openEdges, volume, toDraw } from '../src/engine/patch';
const b = makeBody({ id: 'a', name: 'a', height: 1780, weight: 75, frame: 'even' });
console.log(b.m);
for (const s of Object.keys(STYLES) as StyleId[]) {
  const c = (Object.keys(CRESTS) as CrestId[])[1 + (Object.keys(STYLES).indexOf(s) % 4)];
  const t = performance.now(), suit = buildSuit(b, { ...DEFAULT_RECIPE, style: s, crest: c }, 6);
  const t1 = performance.now(); let tris = 0; for (const p of suit) { toDraw(p.solid); tris += p.solid.idx.length / 3; }
  console.log(s, 'gen', (t1 - t).toFixed(0), 'draw', (performance.now() - t1).toFixed(0), 'tris', tris);
  for (const p of suit) if (p.side !== 'R') { const o = openEdges(p.solid); console.log('  ', p.key.padEnd(11), 'open', o, 'cm3', (volume(p.solid) / 1000).toFixed(0), bounds(p.solid.pos).size.map((x) => x.toFixed(0)).join('x')); }
}
