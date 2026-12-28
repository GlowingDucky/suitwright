import { type Mark, cfg, cleanRecipe, CRESTS, DEFAULT_RECIPE, isOn, PART_IDS, type PartCfg, type PartId, type Recipe, STYLES } from '../engine/recipe';
import { ZONES } from '../engine/patch';
import { SHEET } from '../../supabase/functions/_shared/ask';

/** Pieces the AI can draw on. The visor follows the helmet, the crest is a setting. */
export const AI_PIECES = Object.keys(SHEET) as (keyof typeof SHEET)[];
type Obj = Record<string, any>;
export interface Done { note: string; sew: string[] }
export interface Step { recipe: Recipe; piece?: PartId; done?: Done; no?: string }

const num = (v: unknown, d: number) => { const n = typeof v === 'string' ? parseFloat(v) : v; return typeof n === 'number' && isFinite(n) ? n : d; };
const hex = (v: unknown) => { const m = typeof v === 'string' && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim()); return m ? '#' + (m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]).toLowerCase() : undefined; };
const text = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const has = (o: object, k: string) => Object.hasOwn(o, k);
const key = (v: unknown) => (typeof v === 'string' ? v.toLowerCase().trim() : '');

function toMark(o: Obj, id: keyof typeof SHEET, old: Mark[]): Mark | null {
  if (!o || typeof o !== 'object') return null;
  const [W, H] = SHEET[id], k = key(o.shape ?? o.kind ?? o.type), hole = o.cut === true, zone = (ZONES as readonly string[]).indexOf(key(o.paint)), up = num(o.up, zone >= 0 ? 0 : 2);
  const base = { rot: num(o.turn, 0), up, bevel: num(o.edge, Math.max(1, Math.abs(up))), round: num(o.round, 0), zone: hole ? -1 : zone, ...(hole ? { hole: true, up: 2, bevel: 1.5 } : {}), ...(o.mirror === true ? { twin: true } : {}), ...(o.dome === true ? { dome: true } : {}) };
  if (k === 'logo') { const m = old.filter((q) => q.k === 'stamp')[Math.round(num(o.n, 0))]; return m ? { ...m, x: 0.5 + num(o.x, (m.x - 0.5) * W) / W, y: num(o.y, m.y * H) / H, w: num(o.w, m.w * W) / W, h: num(o.h, m.h * W) / W } : null; }
  if (k === 'poly' || Array.isArray(o.at)) {
    const p = (Array.isArray(o.at) ? o.at : []).filter((q: unknown): q is number[] => Array.isArray(q) && q.length >= 2).map((q: number[]) => [num(q[0], NaN), num(q[1], NaN)]).filter((q: number[]) => isFinite(q[0]) && isFinite(q[1])).slice(0, 60);
    if (p.length < 3) return null;
    const c = [0, 1].map((e) => (Math.min(...p.map((q: number[]) => q[e])) + Math.max(...p.map((q: number[]) => q[e]))) / 2);
    return { k: 'poly', ...base, x: 0.5 + c[0] / W, y: c[1] / H, w: 1, h: 1, pts: p.map((q: number[]) => [(q[0] - c[0]) / W, (q[1] - c[1]) / W] as [number, number]), ...(o.soft === true ? { soft: true } : {}) };
  }
  const w = num(o.w, 0), h = num(o.h, w); if (!(w > 0 && h > 0)) return null;
  const oval = k === 'oval' || k === 'circle' || k === 'ellipse'; if (!oval && k !== 'box' && k !== 'rect') return null;
  return { k: oval ? 'oval' : 'box', ...base, x: 0.5 + num(o.x, 0) / W, y: num(o.y, H / 2) / H, w: w / W, h: h / W };
}

/** Spells out a repeated shape. */
function rows(m: Obj): Obj[] {
  const q = m?.row; if (!q || typeof q !== 'object') return [m];
  const n = Math.max(1, Math.min(24, Math.round(num(q.n, 1)))), dx = num(q.dx, 0), dy = num(q.dy, 0), t = num(q.turn, 0), z = Math.max(0.5, Math.min(1.6, num(q.size, 1)));
  return Array.from({ length: n }, (_, i) => {
    const k = z ** i, o: Obj = { ...m, row: undefined };
    if (Array.isArray(m.at)) { const p = m.at.filter((v: unknown) => Array.isArray(v)) as number[][], cx = p.reduce((a, v) => a + num(v[0], 0), 0) / (p.length || 1), cy = p.reduce((a, v) => a + num(v[1], 0), 0) / (p.length || 1), a = (t * i * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); o.at = p.map((v) => { const x = (num(v[0], 0) - cx) * k, y = (num(v[1], 0) - cy) * k; return [cx + dx * i + x * c - y * s, cy + dy * i + x * s + y * c]; }); }
    else { o.x = num(m.x, 0) + dx * i; o.y = num(m.y, 0) + dy * i; o.w = num(m.w, 0) * k; if (m.h !== undefined) o.h = num(m.h, 0) * k; o.turn = num(m.turn, 0) + t * i; }
    return o;
  });
}

/** One line from the AI applied to a suit. Anything odd is ignored, and the result passes the same check as a stranger's share code. */
export function applyLine(r: Recipe, line: string): Step | null {
  const s = line.trim().replace(/^```\w*|```$/g, '').replace(/,\s*$/, ''); if (!s.startsWith('{')) return null;
  let o: Obj; try { o = JSON.parse(s); } catch { return null; }
  if (typeof o.no === 'string') return { recipe: r, no: text(o.no, 240) };
  if (o.done) return { recipe: r, done: { note: text(o.done.note ?? o.done, 420), sew: (Array.isArray(o.done.sew) ? o.done.sew : []).map((q: unknown) => text(q, 90)).filter(Boolean).slice(0, 5) } };
  if (o.suit && typeof o.suit === 'object') {
    const q = o.suit as Obj, c = (q.colors ?? {}) as Obj, off = Array.isArray(q.off) ? q.off.map(key) : null;
    const n: Obj = {
      ...r, name: text(q.name, 40) || r.name, style: has(STYLES, key(q.style)) ? key(q.style) : r.style, finish: key(q.finish) || r.finish, crest: has(CRESTS, key(q.crest)) ? key(q.crest) : r.crest,
      bulk: num(q.volume, r.bulk), relief: num(q.detail, r.relief), point: num(q.point, r.point), wear: num(q.wear, r.wear),
      colors: { primary: hex(c.primary) ?? r.colors.primary, secondary: hex(c.secondary) ?? r.colors.secondary, trim: hex(c.trim) ?? r.colors.trim, glow: hex(c.glow) ?? r.colors.glow, suit: hex(c.undersuit ?? c.suit) ?? r.colors.suit },
    };
    if (off) { n.parts = { ...r.parts }; for (const p of AI_PIECES) if (off.includes(p)) n.parts[p] = { ...cfg(r, p), on: false }; }
    if (!['matte', 'satin', 'gloss', 'metal'].includes(n.finish)) n.finish = r.finish;
    const ok = cleanRecipe(n); return ok && { recipe: ok };
  }
  const id = key(o.piece) as keyof typeof SHEET; if (!has(SHEET, id)) return null;
  const was = cfg(r, id); if (was.file) return { recipe: r }; // somebody's own model stays as it is
  const [, H] = SHEET[id], c: PartCfg = { on: o.off !== true }, tint: Obj = {}, st = key(o.style), sz = Array.isArray(o.stretch) ? o.stretch : [];
  if (has(STYLES, st)) c.style = st as PartCfg['style'];
  for (const z of ZONES) { const v = hex(o.colors?.[z]); if (v) tint[z] = v; } if (Object.keys(tint).length) c.tint = tint;
  (['w', 'd', 'l'] as const).forEach((k, i) => { const v = num(sz[i], 1); if (Math.abs(v - 1) > 0.004) c[k] = v; });
  if (num(o.room, 0)) c.room = num(o.room, 0);
  for (const [k, v] of [['top', o.top], ['low', o.bottom]] as const) if (Array.isArray(v) && v.length === 7) { const l = v.map((q: unknown) => Math.max(-H * 0.3, Math.min(H * 0.3, num(q, 0)))); if (l.some((q) => q)) c[k] = l; }
  const marks = (Array.isArray(o.shapes) ? o.shapes : []).slice(0, 64).flatMap(rows).slice(0, 64).map((m: Obj) => toMark(m, id, was.marks ?? [])).filter((m: Mark | null): m is Mark => !!m); if (marks.length) c.marks = marks;
  if (id === 'helm' && key(o.eyes) === 'own') c.slit = false;
  const parts: Obj = { ...r.parts, [id]: c }; if (id === 'helm') parts.visor = { ...cfg(r, 'visor'), on: c.on };
  const ok = cleanRecipe({ ...r, parts }); return ok && { recipe: ok, piece: id };
}

const R = (v: number, n = 1) => +v.toFixed(n);
/** The current suit in the AI's own words, so it can change what is there. */
export function toLines(r: Recipe): string {
  const out: Obj[] = [{ suit: { name: r.name, style: r.style, finish: r.finish, crest: r.crest, volume: R(r.bulk, 2), detail: R(r.relief, 2), point: R(r.point, 2), wear: R(r.wear, 2), colors: { primary: r.colors.primary, secondary: r.colors.secondary, trim: r.colors.trim, glow: r.colors.glow, undersuit: r.colors.suit }, off: AI_PIECES.filter((p) => !isOn(r, p)) } }];
  for (const id of AI_PIECES) {
    const c = cfg(r, id), [W, H] = SHEET[id]; if (!isOn(r, id)) continue;
    if (c.file) { out.push({ piece: id, fixed: 'comes from a model file, cannot be changed' }); continue; }
    const o: Obj = { piece: id, style: c.style ?? r.style };
    if (c.tint) o.colors = c.tint; if (c.w || c.d || c.l) o.stretch = [c.w ?? 1, c.d ?? 1, c.l ?? 1]; if (c.room) o.room = c.room; if (c.top) o.top = c.top; if (c.low) o.bottom = c.low; if (c.slit === false) o.eyes = 'own';
    let n = 0; o.shapes = (c.marks ?? []).map((m) => {
      const X = (m.x - 0.5) * W, Y = m.y * H, look = m.hole ? { cut: true } : { up: R(m.up), edge: R(m.bevel), ...(m.dome ? { dome: true } : {}), ...(m.zone >= 0 ? { paint: ZONES[m.zone] } : {}) }, twin = m.twin ? { mirror: true } : {};
      if (m.k === 'stamp') return { shape: 'logo', n: n++, x: R(X), y: R(Y), w: R(m.w * W), h: R(m.h * W) };
      if (m.k === 'poly') { const a = (m.rot * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a); return { shape: 'poly', at: (m.pts ?? []).map(([x, y]) => [R(X + (x * cs - y * sn) * W * m.w, 0), R(Y + (x * sn + y * cs) * W * m.w, 0)]), ...(m.soft ? { soft: true } : {}), ...look, ...twin }; }
      return { shape: m.k, x: R(X), y: R(Y), w: R(m.w * W), h: R(m.h * W), ...(m.rot ? { turn: R(m.rot) } : {}), ...(m.k === 'box' ? { round: R(m.round, 2) } : {}), ...look, ...twin };
    });
    out.push(o);
  }
  return out.map((o) => JSON.stringify(o)).join('\n');
}
/** Nothing on yet: plates appear one by one while the design comes in. */
export const empty = (): Recipe => ({ ...DEFAULT_RECIPE, name: 'New design', style: 'plain', crest: 'none', parts: Object.fromEntries(PART_IDS.map((p) => [p, { on: false }])) as Recipe['parts'] });
