import type { Manifold } from 'manifold-3d';
import type { MF } from '../src/engine/solid';
import { prepare, type Raw, TURNS } from '../src/engine/import';

/**
 * Stand-ins for what an image-to-3D generator returns: solid, dense, covered in relief and spikes, in no known unit,
 * lying on some side. All made up here.
 */
export type Kind = 'helm' | 'pauldron' | 'forearm' | 'chest' | 'shin' | 'knee';
export function lump(mf: MF, kind: Kind, o: { turn?: number; scale?: number; dense?: number; leak?: boolean } = {}): Raw {
  const { Manifold: M } = mf, n = o.dense ?? 90, junk: Manifold[] = [], t = <T extends Manifold>(m: T) => { junk.push(m); return m; };
  const bumps = (m: Manifold, a: number, f: number) => t(m.warp((v) => { const r = Math.hypot(v[0], v[1], v[2]) || 1, h = a * Math.sin(v[0] * f) * Math.sin(v[1] * f * 1.3) * Math.cos(v[2] * f * 0.9) + a * 0.7 * Math.sign(Math.sin(v[1] * f * 0.7)) * Math.min(1, Math.abs(Math.sin(v[1] * f * 0.7)) * 5); for (let k = 0; k < 3; k++) v[k] += (v[k] / r) * h; }));
  const spike = (p: number[], d: number[], h: number, w: number) => { const l = Math.hypot(d[0], d[1], d[2]), pitch = (Math.acos(d[2] / l) * 180) / Math.PI, yaw = (Math.atan2(d[1], d[0]) * 180) / Math.PI; return t(t(M.cylinder(h, w, 0.6, 24)).rotate([0, pitch, yaw]).translate(p as [number, number, number])); };
  const ball = (x: number, y: number, z: number) => t(t(M.sphere(1, n * 4)).scale([x, y, z])), add = (l: Manifold[]) => t(M.union(l));
  let m: Manifold;
  if (kind === 'helm') { const s = bumps(ball(118, 158, 138), 1.6, 0.13); m = add([s, t(ball(60, 34, 60).translate([0, -62, 96])), t(ball(98, 18, 40).translate([0, 28, 108])), ...[-1, 1].flatMap((q) => [spike([q * 104, 40, 0], [q, 0.5, -0.2], 46, 13), spike([q * 80, 104, -30], [q * 0.7, 1, -0.4], 52, 14)])]); }
  else if (kind === 'pauldron') { const s = bumps(ball(104, 92, 104), 1.4, 0.16); m = add([t(s.trimByPlane([0, 1, 0], -40)), ...[0, 1, 2, 3, 4].map((i) => { const a = -0.9 + i * 0.45; return spike([Math.cos(a) * 82, 40, Math.sin(a) * 82], [Math.cos(a), 0.7, Math.sin(a)], 40, 10); })]); }
  else if (kind === 'chest') { const s = bumps(ball(215, 205, 150), 1.8, 0.09); m = add([t(s.trimByPlane([0, 0, 1], 8)), t(ball(44, 44, 26).translate([70, 60, 122]))]); }
  else { const [r, h] = kind === 'forearm' ? [62, 118] : kind === 'shin' ? [82, 190] : [74, 70]; const s = bumps(kind === 'knee' ? ball(r, h, 78) : t(t(t(M.cylinder(h * 2, r * 0.78, r, n * 2, true)).rotate([-90, 0, 0])).refineToLength(4)), 1.5, 0.15); m = add([s, ...[-0.5, 0, 0.5].map((q) => spike(kind === 'knee' ? [q * 60, 10, 66] : [r * 0.82, q * h, 0], kind === 'knee' ? [q, 0, 1] : [1, 0.3, 0], 34, 9))]); }
  const g = m.getMesh(), R = TURNS[o.turn ?? 0], k = o.scale ?? 1, p = new Float32Array((g.vertProperties.length / g.numProp) * 3), rgb = new Uint8Array(p.length);
  for (let i = 0; i < p.length / 3; i++) { const v = [0, 1, 2].map((e) => g.vertProperties[i * g.numProp + e]); for (let e = 0; e < 3; e++) p[i * 3 + e] = (R[e] * v[0] + R[3 + e] * v[1] + R[6 + e] * v[2]) * k; rgb.set(v[1] > 20 ? [150, 60, 40] : [90, 96, 104], i * 3); }
  const idx = o.leak ? g.triVerts.filter((_, i) => Math.floor(i / 3) % 211 !== 7) : g.triVerts, id = [...(kind + (o.turn ?? 0) + (o.leak ? 'x' : ''))].map((c) => c.charCodeAt(0).toString(16)).join('').padEnd(16, '0').slice(0, 40);
  const raw = prepare(id, `${kind}.glb`, p, idx, rgb); for (const q of junk) try { q.delete(); } catch { /* already gone */ } return raw;
}
