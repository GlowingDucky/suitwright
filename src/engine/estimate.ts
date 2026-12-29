import type { Piece } from './cut';
import type { Material, Printer } from './printers';

export interface PrintSettings { layer: 0.2 | 0.28; walls: number; infill: number }
export interface Rates { kwh: number; wear: number; currency: 'EUR' | 'USD' | 'GBP' }
export interface Estimate { grams: number; hours: number; material: number; power: number; wear: number; total: number }
export const zero = (): Estimate => ({ grams: 0, hours: 0, material: 0, power: 0, wear: 0, total: 0 });

/** Plastic in mm3: outer walls on both faces, sparse infill between them, plus support. */
export function plastic(p: { volume: number; area: number; support: number }, s: PrintSettings) {
  const shell = Math.min(p.volume, p.area * s.walls * 0.45 * 0.92);
  return shell + (p.volume - shell) * s.infill + p.support;
}

/** An estimate, not a slicer. The support part was set against PrusaSlicer's tree supports on two helmet pieces and a collar. */
export function estimatePiece(p: Pick<Piece, 'volume' | 'area' | 'support' | 'size'>, pr: Printer, mat: Material, s: PrintSettings, r: Rates): Estimate {
  const v = plastic(p, s), flow = pr.flow * 0.82 * Math.pow(s.layer / 0.2, 0.75);
  const hours = (v / flow + (p.size[2] / s.layer) * 2.2 + 420) / 3600, grams = (v / 1000) * mat.density;
  const material = (grams * 1.05 * mat.perKg) / 1000, power = (hours * pr.watts * r.kwh) / 1000, wear = hours * r.wear;
  return { grams, hours, material, power, wear, total: material + power + wear };
}
export const sum = (l: Estimate[]) => l.reduce((a, e) => { for (const k in a) a[k as keyof Estimate] += e[k as keyof Estimate]; return a; }, zero());

/** Days until the last piece is off the bed: longest jobs first, each to the printer that is free soonest. */
export function schedule(hours: number[], machines: number, perDay = 18) {
  const m = new Array(Math.max(1, machines)).fill(0);
  for (const h of [...hours].sort((a, b) => b - a)) { const i = m.indexOf(Math.min(...m)); m[i] += h; }
  return Math.max(0, ...m) / perDay;
}

export type FinishId = 'raw' | 'sanded' | 'primed';
export const FINISHES: Record<FinishId, string> = { raw: 'As printed', sanded: 'Sanded', primed: 'Sanded and primed' };
export interface Partner {
  id: string; name: string; place: string; country: string; about: string; bed: [number, number, number]; machines: number;
  materials: string[]; perGram: number; perHour: number; perPiece: number; minimum: number; shipping: number;
  /** Extra per dm2 of outside surface. */
  finish: Partial<Record<FinishId, number>>;
  queueDays: number; sample?: boolean; mine?: boolean;
}
export interface Quote { pieces: number; grams: number; hours: number; print: number; setup: number; finishing: number; shipping: number; topUp: number; total: number; days: number; problem?: string }

export function quote(p: Partner, pieces: Piece[], mat: Material, s: PrintSettings, fin: FinishId): Quote {
  const pr: Printer = { id: p.id, maker: '', name: p.name, bed: p.bed, flow: 9.5, watts: 0, kind: 'fdm' };
  const e = pieces.map((q) => estimatePiece(q, pr, mat, s, { kwh: 0, wear: 0, currency: 'EUR' })), t = sum(e);
  const print = t.grams * p.perGram + t.hours * p.perHour, setup = pieces.length * p.perPiece;
  const finishing = pieces.reduce((a, q) => a + (q.area / 2 / 1e4) * (p.finish[fin] ?? 0), 0), sub = print + setup + finishing, topUp = Math.max(0, p.minimum - sub);
  const problem = !p.materials.includes(mat.id) ? `Does not print ${mat.name}` : fin !== 'raw' && p.finish[fin] === undefined ? `Does not offer "${FINISHES[fin].toLowerCase()}"` : pieces.some((q) => !q.fits) ? 'Some pieces do not fit their printer' : undefined;
  return { pieces: pieces.length, grams: t.grams, hours: t.hours, print, setup, finishing, shipping: p.shipping, topUp, total: sub + topUp + p.shipping, days: Math.ceil(p.queueDays + schedule(e.map((x) => x.hours), p.machines, 20) + (fin === 'raw' ? 1 : 3)), problem };
}
