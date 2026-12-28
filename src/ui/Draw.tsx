import { useMemo, useRef, useState, type PointerEvent as RP } from 'react';
import { rigFor } from '../engine/body';
import { outline, packBits, STAMP, unpackBits } from '../engine/marks';
import { flatFor, PARTS } from '../engine/parts';
import { cfg, isOn, type Mark, PART_IDS, type PartId, STYLES, type StyleId } from '../engine/recipe';
import { rad } from '../engine/vec';
import { setPicture, useFiles } from '../files';
import { useApp } from '../store';
import { Check, Icon, Rule, Seg } from './bits';

const ZERO = [0, 0, 0, 0, 0, 0, 0], base: Omit<Mark, 'k' | 'x' | 'y' | 'w' | 'h'> = { rot: 0, up: 2.4, bevel: 1.6, round: 0.15, zone: 1 };
const NEW: Record<string, [string, (H: number) => Mark]> = {
  panel: ['Panel', () => ({ ...base, k: 'box', x: 0.5, y: 0.55, w: 0.34, h: 0.26 })],
  round: ['Round', () => ({ ...base, k: 'oval', x: 0.5, y: 0.55, w: 0.2, h: 0.2 })],
  groove: ['Groove', () => ({ ...base, k: 'box', x: 0.5, y: 0.45, w: 0.5, h: 0.03, up: -1.4, bevel: 0.8, round: 1, zone: 2 })],
  hole: ['Hole', () => ({ ...base, k: 'box', x: 0.5, y: 0.5, w: 0.16, h: 0.05, hole: true, round: 1, zone: -1 })],
};
const PRE: Partial<Record<PartId, string>> = { chest: 'front, as someone facing you sees it', back: 'back, seen from behind' };

/** Flat pattern of one plate. Shapes drawn here are raised, sunk or cut out of the real plate. */
export function Draw({ sel, setSel }: { sel: PartId | null; setSel: (p: PartId | null) => void }) {
  const { recipe: r, part, edit, say } = useApp(), body = useApp((s) => s.body()), list = PART_IDS.filter((p) => isOn(r, p) && p !== 'visor' && p !== 'crest'), id = sel && list.includes(sel) ? sel : (list.find((p) => p === 'chest') ?? list[0]);
  const c = id ? cfg(r, id) : null, marks = c?.marks ?? [], [on, setOn] = useState<number | null>(null), [free, setFree] = useState<[number, number][] | null>(null), [even, setEven] = useState(true), svg = useRef<SVGSVGElement>(null), drag = useRef<{ k: string; i: number; sx: number; sy: number; m?: Mark; v?: number; px?: [number, number] }>(undefined), pic = useFiles((s) => s.picture), [fade, setFade] = useState(45), [zoom, setZoom] = useState(100);
  const need = [id, body, r.style, r.bulk, r.point, r.pad, c?.style, c?.w, c?.d, c?.l], flat = useMemo(() => (id ? flatFor(rigFor(body), r, id) : null), [...need, c?.top, c?.low]), whole = useMemo(() => (id ? flatFor(rigFor(body), { ...r, parts: { ...r.parts, [id]: { ...cfg(r, id), top: undefined, low: undefined } } }, id).box : null), need), [shift, setShift] = useState<[number, number]>([0, 0]);
  if (!id || !c || !flat || !whole) return <p className="note">Switch on a piece under Shape first.</p>;
  if (c.file) return <><Pick list={list} id={id} pick={(p) => { setSel(p); setOn(null); }} /><p className="note">This piece comes from a file, so its surface is already finished. Use a Suitwright plate here if you want to draw.</p><button className="btn" onClick={() => part(id, { file: undefined, fileR: undefined, style: 'plain' })}>Swap it for a blank plate</button></>;
  const top = c.top ?? ZERO, low = c.low ?? ZERO, { W, H } = flat, pad = 26, m = on !== null ? marks[on] : null;
  const map = (u: number, v: number): [number, number] => [u * W, H * (1 - v)], inv = (x: number, y: number): [number, number] => [x / W, 1 - y / H], edge = (s: number, t: number) => map(...flat.at(s, t)), [bx, by, bw, bh] = [whole[0] * W, H * (1 - whole[3]), (whole[1] - whole[0]) * W, (whole[3] - whole[2]) * H];
  const at = (e: { clientX: number; clientY: number }): [number, number] => { const q = svg.current!, p = new DOMPoint(e.clientX, e.clientY).matrixTransform(q.getScreenCTM()!.inverse()); return [p.x, p.y]; };
  const save = (l: Mark[], tag?: string) => part(id, { marks: l.length ? l : undefined }, tag), set = (p: Partial<Mark>, tag?: string) => on !== null && save(marks.map((q, i) => (i === on ? { ...q, ...p } : q)), tag && tag + on);
  const add = (q: Mark) => { if (marks.length >= 40) { say('40 shapes per piece is the limit'); return; } save([...marks, q]); setOn(marks.length); };
  const ring = (q: Mark, twin = false): string => {
    const pts: [number, number][] = q.k === 'poly' ? outline(q).map(([x, y]) => [x * q.w, y * q.w]) : q.k === 'oval' ? Array.from({ length: 40 }, (_, i) => [(Math.cos((i / 40) * Math.PI * 2) * q.w) / 2, (Math.sin((i / 40) * Math.PI * 2) * q.h) / 2]) : (() => { const a = q.w / 2, b = q.h / 2, k = q.k === 'stamp' ? 0 : q.round * Math.min(a, b), o: [number, number][] = []; for (const [sx, sy, st] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) for (let n = 0; n <= 6; n++) { const g = ((st + n / 6) * Math.PI) / 2; o.push([sx * (a - k) + Math.cos(g) * k, sy * (b - k) + Math.sin(g) * k]); } return o; })();
    const cs = Math.cos(rad(q.rot)), sn = Math.sin(rad(q.rot));
    return pts.map(([x, y]) => { const s = q.x + x * cs - y * sn, t = q.y + ((x * sn + y * cs) * W) / H, p = map(twin ? 1 - s : s, t); return p.map((v) => v.toFixed(1)).join(','); }).join(' ');
  };
  const down = (e: RP, k: string, i: number) => { e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId); const [x, y] = at(e); drag.current = { k, i, sx: x, sy: y, px: shift, m: marks[i], v: k === 'top' ? top[i] : k === 'low' ? low[i] : 0 }; if (k === 'move') setOn(i); };
  const move = (e: RP) => {
    const d = drag.current; if (!d) return; const [x, y] = at(e);
    if (d.k === 'top' || d.k === 'low') { const l = [...(d.k === 'top' ? top : low)], v = Math.max(-80, Math.min(80, d.v! + (d.k === 'top' ? d.sy - y : y - d.sy))); l[d.i] = Math.round(v); if (even) l[6 - d.i] = Math.round(v); part(id, { [d.k]: l.some((q) => q) ? l : undefined }, d.k + d.i); return; }
    if (d.k === 'pic') { setShift([d.px![0] + x - d.sx, d.px![1] + y - d.sy]); return; }
    const q = d.m!; if (d.k === 'move') { const [a, b] = inv(d.sx, d.sy), [s, t] = inv(x, y); let nx = q.x + s - a; if (Math.abs(nx - 0.5) < 0.012) nx = 0.5; save(marks.map((z, i) => (i === d.i ? { ...z, x: +nx.toFixed(4), y: +(q.y + t - b).toFixed(4) } : z)), 'mv' + d.i); return; }
    const [cx, cy] = map(q.x, q.y), a0 = Math.atan2(d.sy - cy, d.sx - cx), a1 = Math.atan2(y - cy, x - cx);
    if (d.k === 'spin') { let g = q.rot - ((a1 - a0) * 180) / Math.PI; g = Math.abs(g % 15) < 3 || Math.abs(g % 15) > 12 ? Math.round(g / 15) * 15 : Math.round(g); save(marks.map((z, i) => (i === d.i ? { ...z, rot: ((g % 360) + 360) % 360 } : z)), 'sp' + d.i); return; }
    const cs = Math.cos(rad(q.rot)), sn = Math.sin(rad(q.rot)), dx = x - cx, dy = -(y - cy), u = Math.abs(dx * cs + dy * sn), v = Math.abs(-dx * sn + dy * cs), ox = d.sx - cx, oy = -(d.sy - cy), u0 = Math.abs(ox * cs + oy * sn), v0 = Math.abs(-ox * sn + oy * cs);
    if (q.k === 'poly' || q.k === 'stamp') { const f = Math.max(0.1, Math.hypot(u, v) / Math.hypot(u0, v0)); save(marks.map((z, i) => (i === d.i ? { ...z, w: +(q.w * f).toFixed(4), h: +(q.h * f).toFixed(4) } : z)), 'sz' + d.i); } else save(marks.map((z, i) => (i === d.i ? { ...z, w: +Math.max(0.01, (2 * u) / W).toFixed(4), h: +Math.max(0.01, (2 * v) / W).toFixed(4) } : z)), 'sz' + d.i);
  };
  const close = () => { if (!free || free.length < 3) { setFree(null); return; } const cx = free.reduce((a, p) => a + p[0], 0) / free.length, cy = free.reduce((a, p) => a + p[1], 0) / free.length; add({ ...base, k: 'poly', x: cx, y: cy, w: 1, h: 1, pts: free.map(([s, t]) => [+(s - cx).toFixed(4), +(((t - cy) * H) / W).toFixed(4)]) }); setFree(null); };
  const logo = async (f?: File) => { if (!f) return; try { add({ ...base, k: 'stamp', x: 0.5, y: 0.6, w: 0.3, h: 0.3, bevel: 1.1, bits: await stamp(f) }); } catch { say('This picture cannot be used. Try a PNG or SVG with one clear shape.'); } };
  const edgeH = (k: 'top' | 'low') => (k === 'top' ? top : low).map((_, i) => { const [x, y] = edge(i / 6, k === 'top' ? 1 : 0); return <circle key={k + i} className="edge" cx={x} cy={y} r={W / 46} onPointerDown={(e) => down(e, k, i)} />; });
  const go = (f: (k: number) => [number, number]) => Array.from({ length: 41 }, (_, i) => f(i / 40)), border = [...go((k) => edge(k, 1)), ...go((k) => edge(1, 1 - k)), ...go((k) => edge(1 - k, 0)), ...go((k) => edge(0, k))].map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
  const corner = m && (() => { const cs = Math.cos(rad(m.rot)), sn = Math.sin(rad(m.rot)), e = m.k === 'poly' ? Math.max(...(m.pts ?? []).map((p) => Math.abs(p[0]))) * m.w : m.w / 2, g = m.k === 'poly' ? Math.max(...(m.pts ?? []).map((p) => Math.abs(p[1]))) * m.w : m.h / 2, f = (x: number, y: number) => map(m.x + x * cs - y * sn, m.y + ((x * sn + y * cs) * W) / H); return { size: f(e, -g), spin: f(0, g + 0.075), top: f(0, g) }; })();
  const lim = Math.max(...top.map(Math.abs), ...low.map(Math.abs), 0);
  return (
    <>
      <Pick list={list} id={id} pick={(p) => { setSel(p); setOn(null); setFree(null); }} />
      <div className="tools">{Object.entries(NEW).map(([k, [t, f]]) => <button key={k} className="btn small" onClick={() => { setFree(null); add(f(H)); }}>{t}</button>)}<button className="btn small" aria-pressed={!!free} onClick={() => { setOn(null); setFree(free ? null : []); }}>Free shape</button><label className="btn small">Logo<input type="file" hidden accept="image/*" onChange={(e) => { void logo(e.target.files?.[0]); e.target.value = ''; }} /></label></div>
      <svg ref={svg} className="pattern" viewBox={`${bx - pad} ${by - pad - lim} ${bw + pad * 2} ${bh + pad * 2 + lim * 2}`} role="group" aria-label={`Pattern of the ${PARTS[id].label.toLowerCase()}`} onPointerMove={move} onPointerUp={() => { drag.current = undefined; }} onPointerCancel={() => { drag.current = undefined; }}
        onPointerDown={(e) => { if (free) { const [s, t] = inv(...at(e)); setFree([...free, [+s.toFixed(4), +t.toFixed(4)]]); } else { setOn(null); if (pic) down(e, 'pic', -1); } }}>
        <defs><pattern id="cmgrid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="var(--mat-line)" strokeWidth=".5" /></pattern><clipPath id="plate"><polygon points={border} /></clipPath></defs>
        <rect x={bx - pad} y={by - pad - lim} width={bw + pad * 2} height={bh + pad * 2 + lim * 2} fill="url(#cmgrid)" />
        <polygon points={border} fill={r.colors.primary} stroke="#fff" strokeWidth={W / 220} />
        {pic && <image href={pic} x={bx + bw / 2 - (bw * zoom) / 200 + shift[0]} y={by + bh / 2 - (bh * zoom) / 200 + shift[1]} width={(bw * zoom) / 100} height={(bh * zoom) / 100} opacity={fade / 100} preserveAspectRatio="xMidYMid meet" clipPath="url(#plate)" />}
        <line x1={W / 2} x2={W / 2} y1={edge(0.5, 1)[1]} y2={edge(0.5, 0)[1]} stroke="#10302c" strokeOpacity=".3" strokeWidth={W / 400} strokeDasharray={`${W / 60}`} />
        <g clipPath="url(#plate)">{marks.map((q, i) => { const col = q.hole ? 'var(--mat-2)' : q.zone >= 0 ? r.colors[(['primary', 'secondary', 'trim', 'glow'] as const)[q.zone]] : r.colors.primary; return <g key={i} className={`mark ${on === i ? 'on' : ''}`} fill={col} stroke={q.up > 0 ? '#fff' : '#10302c'} strokeOpacity={0.75} strokeWidth={W / 260}>{q.twin && <polygon points={ring(q, true)} opacity=".75" />}{q.k === 'stamp' ? <StampPic m={q} map={map} W={W} H={H} col={col} grab={(e) => down(e, 'move', i)} /> : <polygon points={ring(q)} onPointerDown={(e) => { if (!free) down(e, 'move', i); }} />}</g>; })}</g>
        {free && <><polyline points={free.map(([s, t]) => map(s, t).join(',')).join(' ')} fill="none" stroke="var(--tape)" strokeWidth={W / 130} />{free.map(([s, t], i) => { const [x, y] = map(s, t); return <circle key={i} cx={x} cy={y} r={W / (i ? 100 : 48)} fill="var(--tape)" onPointerDown={(e) => { if (i === 0 && free.length > 2) { e.stopPropagation(); close(); } }} />; })}</>}
        {!free && on === null && <>{edgeH('top')}{edgeH('low')}</>}
        {m && corner && <g className="handles"><polygon points={ring(m)} fill="none" stroke="var(--tape)" strokeWidth={W / 170} pointerEvents="none" /><line x1={corner.top[0]} y1={corner.top[1]} x2={corner.spin[0]} y2={corner.spin[1]} stroke="var(--tape)" strokeWidth={W / 260} /><circle cx={corner.spin[0]} cy={corner.spin[1]} r={W / 44} onPointerDown={(e) => down(e, 'spin', on!)} /><rect x={corner.size[0] - W / 50} y={corner.size[1] - W / 50} width={W / 25} height={W / 25} onPointerDown={(e) => down(e, 'size', on!)} /></g>}
      </svg>
      <p className="note">{free ? (free.length < 3 ? 'Tap the corners of your shape one by one.' : <>Tap the big first dot to close it, or <button className="link" onClick={close}>close it here</button>.</>) : m ? 'Drag to move, the square to resize, the dot to turn.' : `${Math.round(bw / 10)} × ${Math.round(bh / 10)} cm, ${PRE[id] ?? 'laid flat, seen from outside'}. Drag the dots on the edge to change the outline${pic ? ', and the picture itself to line it up' : ''}.`}</p>
      {!m && !free && <div className="row"><Check on={even} onChange={setEven}>Same on both sides</Check>{(c.top || c.low) && <button className="btn small" onClick={() => part(id, { top: undefined, low: undefined })}>Straighten the edges</button>}</div>}
      {m && on !== null && <div className="props">
        {!m.hole && <Rule label="Height" min={-30} max={400} value={Math.round(m.up * 10)} show={m.up === 0 ? 'flat, colour only' : `${m.up > 0 ? '+' : '−'}${Math.abs(m.up).toFixed(1)} mm`} onChange={(v) => set({ up: v / 10 }, 'up')} note={m.up < 0 && r.wall + m.up < 1.6 ? 'The wall keeps at least 1.6 mm, so it will not get this deep. Make the wall thicker under Shape.' : undefined} />}
        {!m.hole && m.up !== 0 && <Rule label="Slope of the edge" min={4} max={400} value={Math.round(m.bevel * 10)} show={`${m.bevel.toFixed(1)} mm`} onChange={(v) => set({ bevel: v / 10 }, 'bevel')} />}
        {m.k === 'box' && <Rule label="Rounded corners" min={0} max={100} value={Math.round(m.round * 100)} show={`${Math.round(m.round * 100)}%`} onChange={(v) => set({ round: v / 100 }, 'round')} />}
        {!m.hole && <div className="paints">{(['primary', 'secondary', 'trim', 'glow'] as const).map((z, i) => <button key={z} aria-pressed={m.zone === i} onClick={() => set({ zone: i })}><i style={{ background: r.colors[z] }} />{['Plates', 'Panels', 'Edges', 'Lights'][i]}</button>)}</div>}
        <Check on={!!m.twin} onChange={(v) => set({ twin: v || undefined })}>Mirror to the other side</Check>{!m.hole && m.up > 0 && <Check on={!!m.dome} onChange={(v) => set({ dome: v || undefined })}>Round it like a pebble</Check>}{m.k === 'poly' && <Check on={!!m.soft} onChange={(v) => set({ soft: v || undefined })}>Soft curves</Check>}
        <div className="row"><button className="btn small" onClick={() => add({ ...m, x: m.x + 0.04, y: m.y - 0.04 })}><Icon n="copy" s={16} />Copy</button><button className="btn small" disabled={on === marks.length - 1} onClick={() => { save([...marks.filter((_, i) => i !== on), m]); setOn(marks.length - 1); }}><Icon n="up" s={16} />To the top</button><button className="btn small" onClick={() => { save(marks.filter((_, i) => i !== on)); setOn(null); }}><Icon n="trash" s={16} />Delete</button><button className="btn small" onClick={() => setOn(null)}>Done</button></div>
      </div>}
      {id === 'helm' && (c.style ?? r.style) === 'plain' && !m && !free && <Check on={c.slit !== false} onChange={(v) => part(id, { slit: v ? undefined : false })}>Standard eye slit. Switch it off once you have cut eyes of your own.</Check>}
      <h2>Start from</h2><Seg wrap label="Base style" value={c.style ?? r.style} options={Object.fromEntries(Object.entries(STYLES).map(([k, s]) => [k, s.label])) as Record<StyleId, string>} onChange={(k) => part(id, { style: k })} />
      {marks.length > 0 && <div className="row"><button className="btn small" onClick={() => { const to = list.filter((p) => p !== id && PARTS[p].group === PARTS[id].group && !cfg(r, p).file); edit((q) => ({ ...q, parts: { ...q.parts, ...Object.fromEntries(to.map((p) => [p, { ...cfg(q, p), marks }])) } })); say(`Shapes copied to ${to.length} pieces`); }}>Use these shapes on all {PARTS[id].group.toLowerCase()} pieces</button><button className="btn small" onClick={() => { save([]); setOn(null); }}>Clear this piece</button></div>}
      <h2>Picture to work from</h2><Picture />{pic && <><Rule label="Show it on the pattern" min={0} max={100} value={fade} show={`${fade}%`} onChange={setFade} /><Rule label="Size of the picture" min={40} max={500} step={5} major={10} value={zoom} show={`${zoom}%`} onChange={setZoom} /></>}
    </>
  );
}
const Pick = ({ list, id, pick }: { list: PartId[]; id: PartId; pick: (p: PartId) => void }) => <label className="field">Piece<select id="draw-piece" value={id} onChange={(e) => pick(e.target.value as PartId)}>{list.map((p) => <option key={p} value={p}>{PARTS[p].label}{PARTS[p].lr ? ', both sides' : ''}</option>)}</select></label>;

function StampPic({ m, map, W, H, col, grab }: { m: Mark; map: (s: number, t: number) => [number, number]; W: number; H: number; col: string; grab: (e: RP) => void }) {
  const url = useMemo(() => { const c = document.createElement('canvas'); c.width = c.height = STAMP; const x = c.getContext('2d')!, d = x.createImageData(STAMP, STAMP), b = unpackBits(m.bits!), v = document.createElement('i'); v.style.color = col; const n = parseInt(col.startsWith('#') ? col.slice(1) : '0d443f', 16); for (let i = 0; i < b.length; i++) d.data.set([n >> 16, (n >> 8) & 255, n & 255, b[i] ? 255 : 0], i * 4); x.putImageData(d, 0, 0); return c.toDataURL(); }, [m.bits, col]);
  void H; const [x, y] = map(m.x, m.y), w = m.w * W, h = m.h * W, one = (cx: number, f: number) => <image href={url} x={-w / 2} y={-h / 2} width={w} height={h} preserveAspectRatio="none" transform={`translate(${cx} ${y}) rotate(${-m.rot * f}) scale(${f} 1)`} onPointerDown={grab} />;
  return <>{one(x, 1)}{m.twin && one(W - x, -1)}</>;
}
async function stamp(f: File): Promise<string> {
  const url = URL.createObjectURL(f), img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
  const n = STAMP * 4, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true })!, iw = img.naturalWidth || 300, ih = img.naturalHeight || 300, k = (n * 0.94) / Math.max(iw, ih); x.drawImage(img, (n - iw * k) / 2, (n - ih * k) / 2, iw * k, ih * k); URL.revokeObjectURL(url);
  const d = x.getImageData(0, 0, n, n).data; let clear = 0, dark = 0, all = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 100) clear++; else { all++; dark += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 128 ? 1 : 0; } }
  const flat = clear < n * n * 0.25, light = dark > all / 2; // on an opaque picture the smaller tone is the drawing
  const bits = packBits((a, b) => { let s = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const q = ((b * 4 + j) * n + a * 4 + i) * 4, l = d[q] * 0.3 + d[q + 1] * 0.59 + d[q + 2] * 0.11; s += d[q + 3] > 100 && (!flat || (light ? l > 128 : l < 128)) ? 1 : 0; } return s >= 8; }), on = unpackBits(bits).reduce((a, v) => a + v, 0);
  if (on < 30 || on > STAMP * STAMP * 0.97) throw new Error('empty'); return bits;
}

/** One picture you keep next to your work: a reference sheet, a sketch, a photo of the material. */
export function Picture() {
  const pic = useFiles((s) => s.picture), { edit, say } = useApp();
  const load = async (f?: File) => { if (!f) return; try { const b = await createImageBitmap(f), k = Math.min(1, 1400 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height); setPicture(c.toDataURL('image/jpeg', 0.85)); } catch { say('This picture cannot be opened. Use a JPG or PNG.'); } };
  const colours = async () => { const l = await pull(pic); edit((q) => ({ ...q, colors: { ...q.colors, primary: l[0], secondary: l[1], trim: l[2], glow: l[3] } })); say('Colours taken from your picture'); };
  return <div className="picbox">{pic && <img src={pic} alt="Your reference" />}<div className="row"><label className="btn small"><Icon n="pic" s={18} />{pic ? 'Another picture' : 'Add a picture'}<input type="file" hidden accept="image/*" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} /></label>{pic && <><button className="btn small" onClick={() => void colours()}>Take its colours</button><button className="btn small" onClick={() => setPicture('')}>Remove</button></>}</div>{!pic && <p className="note">A page from an official cosplay guide, your own sketch or a photo. It stays on this device.</p>}</div>;
}
/** Main colours of a picture: big calm one first, brightest last. */
async function pull(url: string): Promise<string[]> {
  const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
  const c = document.createElement('canvas'); c.width = 90; c.height = 90; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(img, 0, 0, 90, 90); const d = x.getImageData(0, 0, 90, 90).data, P: number[][] = [];
  const edge = [0, 89, 90 * 89, 8099].map((i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]), plain = edge.every((e) => Math.hypot(e[0] - edge[0][0], e[1] - edge[0][1], e[2] - edge[0][2]) < 26);
  for (let i = 0; i < 8100; i++) { const p = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]; if (!plain || Math.hypot(p[0] - edge[0][0], p[1] - edge[0][1], p[2] - edge[0][2]) > 34) P.push(p); } if (P.length < 50) for (let i = 0; i < 8100; i += 9) P.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
  const K = [P[0]]; while (K.length < 6) { let b = P[0], m = -1; for (let i = 0; i < P.length; i += 3) { const q = Math.min(...K.map((k) => Math.hypot(P[i][0] - k[0], P[i][1] - k[1], P[i][2] - k[2]))); if (q > m) { m = q; b = P[i]; } } K.push(b); }
  let n: number[] = []; for (let it = 0; it < 10; it++) { const S = K.map(() => [0, 0, 0, 0]); for (const p of P) { let b = 0, m = 1e9; K.forEach((k, i) => { const q = (p[0] - k[0]) ** 2 + (p[1] - k[1]) ** 2 + (p[2] - k[2]) ** 2; if (q < m) { m = q; b = i; } }); for (let e = 0; e < 3; e++) S[b][e] += p[e]; S[b][3]++; } S.forEach((s, i) => { if (s[3]) K[i] = s.slice(0, 3).map((v) => v / s[3]); }); n = S.map((s) => s[3]); }
  const o = K.map((k, i) => ({ k, n: n[i] })).sort((a, b) => b.n - a.n), glow = [...o].sort((a, b) => Math.max(...b.k) - Math.max(...a.k))[0], rest = o.filter((q) => q !== glow), hex = (k: number[]) => '#' + k.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  return [rest[0], rest[1], rest[2], glow].map((q) => hex(q.k));
}
export function Pinned() {
  const pic = useFiles((s) => s.picture), [big, setBig] = useState(false);
  return pic ? <button className={`pinned ${big ? 'big' : ''}`} aria-label={big ? 'Make the picture smaller' : 'Make the picture bigger'} onClick={() => setBig(!big)}><img src={pic} alt="Your reference picture" /></button> : null;
}
