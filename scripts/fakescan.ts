import fs from 'node:fs';
import { makeBody } from '../src/engine/measures';
import { rigFor, solvePose, restPose, skin, type SegId } from '../src/engine/body';
import { kernel } from '../src/engine/solid';
import { mirror, type Solid } from '../src/engine/patch';
import { stl } from '../src/engine/export';
const mf = await kernel(async () => fs.readFileSync('node_modules/manifold-3d/manifold.wasm')), b = makeBody({ id: 't', name: 't', height: 1780, weight: 88, frame: 'broad' }), rig = rigFor(b), pose = restPose();
pose.L.raise = pose.R.raise = 28; pose.L.elbow = pose.R.elbow = 4; pose.L.hipOut = pose.R.hipOut = 7;
const M = solvePose(rig, pose), list: any[] = [];
for (const id of ['torso', 'head', 'arm', 'fore', 'hand', 'thigh', 'shin', 'foot'] as SegId[]) { const t = skin(rig.seg[id], 60, 64), s: Solid = { pos: t.pos, idx: t.idx, zone: new Uint8Array(t.idx.length / 3) }; for (const [k, q] of [['L', s], ['R', mirror(s)]] as const) { list.push(new mf.Manifold(new mf.Mesh({ numProp: 3, vertProperties: q.pos, triVerts: q.idx })).transform(M[M[id] ? id : id + k] as any)); if (M[id]) break; } }
const g = mf.Manifold.union(list).getMesh(); fs.writeFileSync('shots/scan.stl', stl(g.vertProperties as Float32Array, g.triVerts)); console.log(b.m);
