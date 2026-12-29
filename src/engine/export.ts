import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { FlateError } from 'fflate';
import { type CutPart, laid, type Piece } from './cut';
import type { Solid } from './patch';

/** An STL keeps places, not connections: two corners on exactly the same spot get welded and the surface tears there. This moves such corners a few microns inward. */
export function apart(pos: Float32Array, idx: ArrayLike<number>): Float32Array {
  let out = pos;
  for (let pass = 0; pass < 4; pass++) {
    const word = new Int32Array(out.buffer, out.byteOffset, out.length), first = new Map<number, number[]>(), twin: number[][] = [];
    for (let v = 0; v < out.length / 3; v++) {
      const w = (e: number) => (out[v * 3 + e] === 0 ? 0 : word[v * 3 + e]), k = (Math.imul(w(0), 73856093) ^ Math.imul(w(1), 19349663) ^ Math.imul(w(2), 83492791)) | 0, l = first.get(k); if (!l) { first.set(k, [v]); continue; }
      const same = l.find((q) => out[q * 3] === out[v * 3] && out[q * 3 + 1] === out[v * 3 + 1] && out[q * 3 + 2] === out[v * 3 + 2]); if (same !== undefined) twin.push([v, same]); l.push(v);
    }
    if (!twin.length) break; if (out === pos) out = pos.slice();
    const rank = new Map<number, number>(), many = new Map<number, number>(); for (const [v, q] of twin) { const n = (many.get(q) ?? 0) + 1; many.set(q, n); rank.set(v, n); }
    const nrm = new Map<number, number[]>(); for (const v of rank.keys()) nrm.set(v, [0, 0, 0]);
    for (let i = 0; i < idx.length; i += 3) for (let e = 0; e < 3; e++) { const n = nrm.get(idx[i + e]); if (!n) continue; const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], u = [0, 1, 2].map((d) => pos[b + d] - pos[a + d]), w = [0, 1, 2].map((d) => pos[c + d] - pos[a + d]); n[0] += u[1] * w[2] - u[2] * w[1]; n[1] += u[2] * w[0] - u[0] * w[2]; n[2] += u[0] * w[1] - u[1] * w[0]; }
    for (const [v, n] of nrm) { const l = Math.hypot(...n), d = l > 1e-12 ? n.map((x) => x / l) : [0.6, 0.64, 0.48], by = 0.003 * rank.get(v)! * (pass + 1); for (let e = 0; e < 3; e++) out[v * 3 + e] -= d[e] * by; }
  }
  return out;
}

/** Binary STL, flat on the bed, millimetres. */
export function stl(pos: Float32Array, idx: ArrayLike<number>, name = 'Suitwright'): Uint8Array {
  pos = apart(pos, idx);
  const n = idx.length / 3, b = new ArrayBuffer(84 + n * 50), d = new DataView(b), u = new Uint8Array(b);
  u.set(strToU8(`${name} millimetres`.slice(0, 79)), 0); d.setUint32(80, n, true);
  let o = 84;
  for (let i = 0; i < n; i++) {
    const a = idx[i * 3] * 3, q = idx[i * 3 + 1] * 3, c = idx[i * 3 + 2] * 3;
    const ux = pos[q] - pos[a], uy = pos[q + 1] - pos[a + 1], uz = pos[q + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    for (const v of [x / l, y / l, z / l]) { d.setFloat32(o, v, true); o += 4; }
    for (const k of [a, q, c]) for (let e = 0; e < 3; e++) { d.setFloat32(o, pos[k + e] + 0, true); o += 4; }
    d.setUint16(o, 0, true); o += 2;
  }
  return u;
}

/** Packs files one after the other. A full suit in one go would not fit in memory, nor in a single text. */
export function packer(): { add: (name: string, parts: Iterable<Uint8Array>, level?: 0 | 1 | 6) => void; done: () => Uint8Array } {
  const out: Uint8Array[] = []; let bad: FlateError | null = null; const z = new Zip((e, d) => { if (e) bad = e; else out.push(d); });
  return {
    add: (name, parts, level = 6) => { const f = level ? new ZipDeflate(name, { level }) : new ZipPassThrough(name); z.add(f); for (const p of parts) f.push(p); f.push(new Uint8Array(0), true); if (bad) throw bad; },
    done: () => { z.end(); if (bad) throw bad; const o = new Uint8Array(out.reduce((a, p) => a + p.length, 0)); let at = 0; for (const p of out) { o.set(p, at); at += p.length; } return o; },
  };
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export interface Item { name: string; pos: Float32Array; idx: ArrayLike<number>; zone: ArrayLike<number>; /** Walls and infill for this piece alone. */ set?: { walls: number; infill: number } }

/** One 3MF with every piece as a named object in the suit's colours, spread out so nothing overlaps. */
export function threeMf(items: Item[], colors: string[], title: string): Uint8Array {
  const f = (v: number) => String(Math.round(v * 1000) / 1000), z = packer();
  z.add('[Content_Types].xml', [strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>')]);
  z.add('_rels/.rels', [strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')]);
  z.add('3D/3dmodel.model', (function* () {
    let t = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><metadata name="Application">Suitwright</metadata><resources><basematerials id="1">${['Primary', 'Secondary', 'Trim', 'Glow'].map((n, i) => `<base name="${n}" displaycolor="${colors[i].toUpperCase()}FF"/>`).join('')}</basematerials>`;
    const build: string[] = []; let x = 0, y = 0, row = 0;
    for (const [k, it] of items.entries()) {
      const id = k + 2; let sx = 0, sy = 0; t += `<object id="${id}" type="model" name="${esc(it.name)}" pid="1" pindex="0"><mesh><vertices>`;
      for (let i = 0; i < it.pos.length; i += 3) { t += `<vertex x="${f(it.pos[i])}" y="${f(it.pos[i + 1])}" z="${f(it.pos[i + 2])}"/>`; sx = Math.max(sx, it.pos[i]); sy = Math.max(sy, it.pos[i + 1]); if (t.length > 4e5) { yield strToU8(t); t = ''; } }
      t += '</vertices><triangles>'; for (let i = 0; i < it.idx.length; i += 3) { t += `<triangle v1="${it.idx[i]}" v2="${it.idx[i + 1]}" v3="${it.idx[i + 2]}" pid="1" p1="${it.zone[i / 3]}"/>`; if (t.length > 4e5) { yield strToU8(t); t = ''; } }
      t += '</triangles></mesh></object>'; if (x + sx > 1500 && x) { x = 0; y += row + 15; row = 0; } build.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f(x)} ${f(y)} 0"/>`); x += sx + 15; row = Math.max(row, sy);
    }
    yield strToU8(`${t}</resources><build>${build.join('')}</build></model>`);
  })());
  // PrusaSlicer reads settings per object from this part. Other slicers ignore it.
  if (items.some((i) => i.set)) z.add('Metadata/Slic3r_PE_model.config', [strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${items.map((it, k) => ` <object id="${k + 2}" instances_count="1">\n  <metadata type="object" key="name" value="${esc(it.name)}"/>\n${it.set ? `  <metadata type="object" key="perimeters" value="${it.set.walls}"/>\n  <metadata type="object" key="fill_density" value="${Math.round(it.set.infill * 100)}%"/>\n` : ''}  <volume firstid="0" lastid="${it.idx.length / 3 - 1}">\n   <metadata type="volume" key="name" value="${esc(it.name)}"/>\n   <metadata type="volume" key="volume_type" value="ModelPart"/>\n  </volume>\n </object>`).join('\n')}\n</config>`)]);
  return z.done();
}

export const pieceItem = (p: Piece): Item => ({ name: p.code, pos: laid(p), idx: p.solid.idx, zone: p.solid.zone });
export const spare = (name: string, s: Solid): Item => ({ name, pos: s.pos, idx: s.idx, zone: s.zone });

/** The whole kit: one STL per piece in folders per plate, a coloured 3MF, a parts list and the build guide. */
export function kitZip(o: { title: string; cut: CutPart[]; colors: string[]; guide: string; csv: string; extras: Item[]; folder?: (p: Piece) => string; set?: (p: Piece) => { walls: number; infill: number } }): Uint8Array {
  const all = o.cut.flatMap((c) => c.pieces), item = (p: Piece): Item => ({ ...pieceItem(p), ...(o.set ? { set: o.set(p) } : {}) }), z = packer();
  for (const p of all) { const it = item(p); z.add(`${o.folder?.(p) ?? 'STL'}/${it.name}.stl`, [stl(it.pos, it.idx, it.name)], all.length > 40 ? 1 : 6); }
  for (const e of o.extras) z.add(`Joints/${e.name}.stl`, [stl(e.pos, e.idx, e.name)]);
  z.add('Build guide.html', [strToU8(o.guide)]); z.add('Parts list.csv', [strToU8('\ufeff' + o.csv)]);
  z.add('All pieces in colour.3mf', [threeMf([...all.map(item), ...o.extras], o.colors, o.title)], 0);
  return z.done();
}
export { esc };
