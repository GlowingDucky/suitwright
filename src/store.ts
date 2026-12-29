import { create } from 'zustand';
import { type Body, makeBody } from './engine/measures';
import { cleanRecipe, type PartCfg, type PartId, type Recipe } from './engine/recipe';
import type { MyPrinter } from './engine/printers';
import type { FinishId, Partner, PrintSettings, Rates } from './engine/estimate';
import type { JointId } from './engine/cut';
import type { Design } from './data/community';
import { SAMPLES } from './data/community';

export interface Origin { id: string; name: string; by: string; body: Body }
export interface Saved { id: string; recipe: Recipe; origin?: Origin; updated: number }
export type Stage4 = 0 | 1 | 2 | 3; // to print, printed, finished, fitted
export interface PrintPlan { joint: JointId; tol: number; label: boolean; material: string; set: PrintSettings; assign: Partial<Record<PartId, string>>; finish: FinishId; due: string; done: Record<string, Stage4>; /** Walls and infill by what each plate has to take, unless switched off. */ each?: boolean; /** Print strap anchors inside pieces from files, unless switched off. */ anchors?: boolean }

interface Persisted {
  bodies: Body[]; bodyId: string; recipe: Recipe; origin?: Origin; draftId: string; drafts: Saved[];
  liked: string[]; saved: string[]; mine: Design[]; printers: MyPrinter[]; shops: Partner[];
  units: 'cm' | 'in'; rates: Rates; plan: PrintPlan; maker: string;
}
export interface State extends Persisted {
  past: Recipe[]; future: Recipe[]; toast: { text: string; n: number } | null;
  body: () => Body;
  setBody: (b: Body) => void; addBody: (b: Body) => void; removeBody: (id: string) => void; pickBody: (id: string) => void;
  edit: (f: Partial<Recipe> | ((r: Recipe) => Recipe), tag?: string) => void; part: (id: PartId, p: Partial<PartCfg>, tag?: string) => void;
  undo: () => void; redo: () => void; open: (r: Recipe, origin?: Origin, draftId?: string) => void; keep: () => void; dropDraft: (id: string) => void;
  toggle: (k: 'liked' | 'saved', id: string) => void; set: (p: Partial<Persisted>) => void; setPlan: (p: Partial<PrintPlan>) => void; say: (t: string) => void;
}

const KEY = 'suitwright.v1';
/** The first body is called "Me" in lists and "you" in sentences. */
export const whose = (b: Body) => (b.name === 'Me' ? 'you' : b.name || 'this body');
export const uid = () => Math.random().toString(36).slice(2, 10);
const first = SAMPLES[0];
const DEFAULTS: Persisted = {
  bodies: [makeBody({ id: 'me', name: 'Me', height: 1780, weight: 75, frame: 'even' })], bodyId: 'me', recipe: first.recipe, origin: { id: first.id, name: first.name, by: first.by, body: first.body }, draftId: 'd0', drafts: [],
  liked: [], saved: [], mine: [], printers: [{ id: 'p1s', count: 1 }], shops: [], units: 'cm', rates: { kwh: 0.32, wear: 0.12, currency: 'EUR' }, maker: '',
  plan: { joint: 'key', tol: 0.2, label: true, material: 'pla', set: { layer: 0.2, walls: 3, infill: 0.12 }, assign: {}, finish: 'raw', due: '', done: {} },
};
function load(): Persisted {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!j || !Array.isArray(j.bodies) || !j.bodies.length) return DEFAULTS;
    return { ...DEFAULTS, ...j, recipe: cleanRecipe(j.recipe) ?? DEFAULTS.recipe, origin: j.origin, plan: { ...DEFAULTS.plan, ...j.plan }, rates: { ...DEFAULTS.rates, ...j.rates } };
  } catch { return DEFAULTS; }
}
let lastTag = '', lastAt = 0;

export const useApp = create<State>((set, get) => ({
  ...load(), past: [], future: [], toast: null,
  body: () => get().bodies.find((b) => b.id === get().bodyId) ?? get().bodies[0],
  setBody: (b) => set((s) => ({ bodies: s.bodies.map((q) => (q.id === b.id ? b : q)) })),
  addBody: (b) => set((s) => ({ bodies: [...s.bodies, b], bodyId: b.id })),
  removeBody: (id) => set((s) => { const l = s.bodies.filter((b) => b.id !== id); return l.length ? { bodies: l, bodyId: s.bodyId === id ? l[0].id : s.bodyId } : {}; }),
  pickBody: (bodyId) => set({ bodyId }),
  // Dragging a slider is one undo step, not two hundred.
  edit: (f, tag = '') => set((s) => {
    const recipe = typeof f === 'function' ? f(s.recipe) : { ...s.recipe, ...f }, now = Date.now(), merge = tag && tag === lastTag && now - lastAt < 1200;
    lastTag = tag; lastAt = now;
    return { recipe, past: merge ? s.past : [...s.past.slice(-60), s.recipe], future: [] };
  }),
  part: (id, p, tag) => get().edit((r) => ({ ...r, parts: { ...r.parts, [id]: { ...(r.parts[id] ?? { on: true }), ...p } } }), tag),
  undo: () => set((s) => (s.past.length ? { recipe: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.recipe, ...s.future] } : {})),
  redo: () => set((s) => (s.future.length ? { recipe: s.future[0], future: s.future.slice(1), past: [...s.past, s.recipe] } : {})),
  open: (recipe, origin, draftId) => set((s) => ({ recipe, origin, draftId: draftId ?? uid(), past: [], future: [], plan: { ...s.plan, assign: {}, done: {} } })),
  keep: () => set((s) => ({ drafts: [{ id: s.draftId, recipe: s.recipe, origin: s.origin, updated: Date.now() }, ...s.drafts.filter((d) => d.id !== s.draftId)] })),
  dropDraft: (id) => set((s) => ({ drafts: s.drafts.filter((d) => d.id !== id) })),
  toggle: (k, id) => set((s) => ({ [k]: s[k].includes(id) ? s[k].filter((x) => x !== id) : [...s[k], id] }) as Partial<State>),
  set: (p) => set(p), setPlan: (p) => set((s) => ({ plan: { ...s.plan, ...p } })),
  say: (text) => { const n = Date.now(); set({ toast: { text, n } }); setTimeout(() => { if (get().toast?.n === n) set({ toast: null }); }, 3200); },
}));

let timer = 0;
useApp.subscribe((s) => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const o: Persisted = { bodies: s.bodies, bodyId: s.bodyId, recipe: s.recipe, origin: s.origin, draftId: s.draftId, drafts: s.drafts, liked: s.liked, saved: s.saved, mine: s.mine, printers: s.printers, shops: s.shops, units: s.units, rates: s.rates, plan: s.plan, maker: s.maker };
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* private mode or full: the app keeps working without memory */ }
  }, 400) as unknown as number;
});

// ---- units and money ----
export const cm = (mm: number, u: 'cm' | 'in', digits = 0) => (u === 'cm' ? (mm / 10).toFixed(digits) : (mm / 25.4).toFixed(digits ? digits : 1));
export const tall = (mm: number, u: 'cm' | 'in') => { if (u === 'cm') return `${Math.round(mm / 10)} cm`; const i = Math.round(mm / 25.4); return `${Math.floor(i / 12)}′${i % 12}″`; };
export const money = (v: number, c: Rates['currency'], whole = v >= 100) => new Intl.NumberFormat(undefined, { style: 'currency', currency: c, maximumFractionDigits: whole ? 0 : 2, minimumFractionDigits: whole ? 0 : 2 }).format(v);
export const hrs = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 10 ? `${Math.floor(h)} h ${Math.round((h % 1) * 60)} min` : `${Math.round(h)} h`);
export const kg = (g: number) => (g < 1000 ? `${Math.round(g)} g` : `${(g / 1000).toFixed(1)} kg`);
