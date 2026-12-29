import { strToU8, zipSync } from 'fflate';
import { type CutPart, laid, type Piece } from './cut';
import type { Solid } from './patch';

/** Binary STL, flat on the bed, millimetres. */
export function stl(pos: Float32Array, idx: ArrayLike<number>, name = 'Suitwright'): Uint8Array {
  const n = idx.length / 3, b = new ArrayBuffer(84 + n * 50), d = new DataView(b), u = new Uint8Array(b);
  u.set(strToU8(`${name} millimetres`.slice(0, 79)), 0); d.setUint32(80, n, true);
  let o = 84;
  for (let i = 0; i < n; i++) {
    const a = idx[i * 3] * 3, q = idx[i * 3 + 1] * 3, c = idx[i * 3 + 2] * 3;
    const ux = pos[q] - pos[a], uy = pos[q + 1] - pos[a + 1], uz = pos[q + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    for (const v of [x / l, y / l, z / l]) { d.setFloat32(o, v, true); o += 4; }
    for (const k of [a, q, c]) for (let e = 0; e < 3; e++) { d.setFloat32(o, pos[k + e], true); o += 4; }
    d.setUint16(o, 0, true); o += 2;
  }
  return u;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export interface Item { name: string; pos: Float32Array; idx: ArrayLike<number>; zone: ArrayLike<number>; /** Walls and infill for this piece alone. */ set?: { walls: number; infill: number } }

/** One 3MF with every piece as a named object in the suit's colours, spread out so nothing overlaps. */
export function threeMf(items: Item[], colors: string[], title: string): Uint8Array {
  const f = (v: number) => String(Math.round(v * 1000) / 1000), out: string[] = [];
  out.push(`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><metadata name="Application">Suitwright</metadata><resources><basematerials id="1">${['Primary', 'Secondary', 'Trim', 'Glow'].map((n, i) => `<base name="${n}" displaycolor="${colors[i].toUpperCase()}FF"/>`).join('')}</basematerials>`);
  const build: string[] = [];
  let x = 0, y = 0, row = 0;
  items.forEach((it, k) => {
    const id = k + 2, v: string[] = [], t: string[] = [];
    let sx = 0, sy = 0;
    for (let i = 0; i < it.pos.length; i += 3) { v.push(`<vertex x="${f(it.pos[i])}" y="${f(it.pos[i + 1])}" z="${f(it.pos[i + 2])}"/>`); sx = Math.max(sx, it.pos[i]); sy = Math.max(sy, it.pos[i + 1]); }
    for (let i = 0; i < it.idx.length; i += 3) t.push(`<triangle v1="${it.idx[i]}" v2="${it.idx[i + 1]}" v3="${it.idx[i + 2]}" pid="1" p1="${it.zone[i / 3]}"/>`);
    out.push(`<object id="${id}" type="model" name="${esc(it.name)}" pid="1" pindex="0"><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`);
    if (x + sx > 1500 && x) { x = 0; y += row + 15; row = 0; }
    build.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f(x)} ${f(y)} 0"/>`);
    x += sx + 15; row = Math.max(row, sy);
  });
  out.push(`</resources><build>${build.join('')}</build></model>`);
  // PrusaSlicer reads settings per object from this part. Other slicers ignore it.
  const own: Record<string, Uint8Array> = items.some((i) => i.set) ? { 'Metadata/Slic3r_PE_model.config': strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${items.map((it, k) => ` <object id="${k + 2}" instances_count="1">\n  <metadata type="object" key="name" value="${esc(it.name)}"/>\n${it.set ? `  <metadata type="object" key="perimeters" value="${it.set.walls}"/>\n  <metadata type="object" key="fill_density" value="${Math.round(it.set.infill * 100)}%"/>\n` : ''}  <volume firstid="0" lastid="${it.idx.length / 3 - 1}">\n   <metadata type="volume" key="name" value="${esc(it.name)}"/>\n   <metadata type="volume" key="volume_type" value="ModelPart"/>\n  </volume>\n </object>`).join('\n')}\n</config>`) } : {};
  return zipSync({
    ...own,
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(out.join('')),
  }, { level: 6 });
}

export const pieceItem = (p: Piece): Item => ({ name: p.code, pos: laid(p), idx: p.solid.idx, zone: p.solid.zone });
export const spare = (name: string, s: Solid): Item => ({ name, pos: s.pos, idx: s.idx, zone: s.zone });

/** The whole kit: one STL per piece in folders per plate, a coloured 3MF, a parts list and the build guide. */
export function kitZip(o: { title: string; cut: CutPart[]; colors: string[]; guide: string; csv: string; extras: Item[]; folder?: (p: Piece) => string; set?: (p: Piece) => { walls: number; infill: number } }): Uint8Array {
  const files: Record<string, Uint8Array> = {}, items = o.cut.flatMap((c) => c.pieces.map((p) => ({ ...pieceItem(p), ...(o.set ? { set: o.set(p) } : {}) }))), all = o.cut.flatMap((c) => c.pieces);
  items.forEach((it, i) => { files[`${o.folder?.(all[i]) ?? 'STL'}/${it.name}.stl`] = stl(it.pos, it.idx, it.name); });
  for (const e of o.extras) files[`Joints/${e.name}.stl`] = stl(e.pos, e.idx, e.name);
  files['All pieces in colour.3mf'] = threeMf([...items, ...o.extras], o.colors, o.title);
  files['Build guide.html'] = strToU8(o.guide);
  files['Parts list.csv'] = strToU8('\ufeff' + o.csv);
  return zipSync(files, { level: 5 });
}
export { esc };
