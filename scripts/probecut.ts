import { makeBody } from '../src/engine/measures';
import { buildSuit } from '../src/engine/parts';
import { DEFAULT_RECIPE } from '../src/engine/recipe';
import { kernel } from '../src/engine/solid';
import { cutPart, type JointId } from '../src/engine/cut';
import fs from 'node:fs';
const b = makeBody({ id: 'a', name: 'a', height: 1830, weight: 80, frame: 'even' });
const mf = await kernel(async () => fs.readFileSync('node_modules/manifold-3d/manifold.wasm'));
const joint = (process.argv[2] ?? 'key') as JointId, bed = JSON.parse(process.argv[3] ?? '[256,256,256]');
const suit = buildSuit(b, { ...DEFAULT_RECIPE, crest: 'fin' }, 5);
const t0 = performance.now(); let n = 0, bad = 0;
for (const p of suit) { if (p.side === 'R') continue; const t = performance.now(), r = cutPart(mf, p, { bed, joint, tol: 0.2, label: true }); n += r.pieces.length;
  if (!r.closed) bad++;
  console.log(p.key.padEnd(10), r.pieces.length, 'joints', r.joints, 'closed', r.closed, (performance.now() - t).toFixed(0) + 'ms', r.pieces.map((q) => `${q.code}:${(q.volume / 1000).toFixed(0)}cm3 ${q.size.map((x) => x.toFixed(0)).join('x')} s${(q.support / 1000).toFixed(0)}${q.fits ? '' : ' NOFIT'}`).join(' | ')); }
console.log(n, 'pieces', bad, 'bad', (performance.now() - t0).toFixed(0));
