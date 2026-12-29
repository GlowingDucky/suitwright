import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { ask } from '../engine/client';
import type { CutOpts, CutPart, Piece } from '../engine/cut';
import type { Body } from '../engine/measures';
import { activeParts } from '../engine/parts';
import { printerOf } from '../engine/printers';
import { cfg, type PartId, type Recipe } from '../engine/recipe';
import { toDraw } from '../engine/patch';
import type { PieceMesh } from '../three/stage';
import type { Partner } from '../engine/estimate';
import { type PrintPlan, useApp } from '../store';
import { getRaw } from '../engine/import';
import { useFiles } from '../files';
import { toMake } from '../sculpt/carve';
import { usePartners } from './useData';

interface Cuts { parts: Partial<Record<PartId, { sig: string; cut: CutPart[] }>>; left: number; error: string }
export const useCuts = create<Cuts>(() => ({ parts: {}, left: 0, error: '' }));
const beds = (l: [number, number, number][]) => [...l].sort((a, b) => b[0] * b[1] * b[2] - a[0] * a[1] * a[2])[0];

export function optsFor(id: PartId, plan: PrintPlan, printers: { id: string; count: number; bed?: [number, number, number] }[], shops: Partner[]): CutOpts & { anchors: boolean } {
  const s = shops.find((p) => p.id === plan.assign[id]);
  return { bed: s?.bed ?? beds(printers.map((p) => printerOf(p).bed)), joint: plan.joint, tol: plan.tol, label: plan.label, anchors: plan.anchors !== false };
}
const sigOf = (body: Body, r: Recipe, id: PartId, o: CutOpts) => { const c = (p: PartId) => ({ ...cfg(r, p), tint: 0 }); const f = cfg(r, id); return JSON.stringify([f.file && getRaw(f.file.id) ? 1 : 0, f.fileR && getRaw(f.fileR.id) ? 1 : 0, body.m, body.depth, body.scan ? 1 : 0, r.style, r.crest, r.bulk, r.relief, r.point, r.wall, r.pad, c(id), id === 'visor' || id === 'crest' ? c('helm') : 0, o]); };

/** Keeps the cut pieces in step with the suit. Only plates whose shape or printer changed are cut again. */
export function useCutting() {
  const { recipe, plan, printers } = useApp(), body = useApp((s) => s.body()), shops = usePartners(), st = useCuts(), tick = useFiles((s) => s.tick);
  const ids = useMemo(() => activeParts(recipe), [recipe]);
  const lack = useMemo(() => new Set(toMake(recipe, body).map((q) => q.id)), [recipe, body, tick]); // shown, but without a shape for the printer yet
  const want = useMemo(() => ids.filter((id) => !lack.has(id)).map((id) => { const opts = optsFor(id, plan, printers, shops); return { id, opts, sig: sigOf(body, recipe, id, opts) }; }), [ids, lack, body, recipe, plan.joint, plan.tol, plan.label, plan.anchors, plan.assign, printers, shops, tick]);
  const todo = want.filter((w) => st.parts[w.id]?.sig !== w.sig), key = todo.map((t) => t.id + t.sig).join();
  useEffect(() => {
    if (!todo.length) { useCuts.setState({ left: 0 }); return; }
    let job: { cancel: () => void } | null = null;
    useCuts.setState({ left: todo.length, error: '' });
    const t = setTimeout(() => {
      const got = new Map<PartId, CutPart[]>(), j = ask({ t: 'cut', body, recipe, parts: todo.map(({ id, opts }) => ({ id, opts })) }, (r) => {
        if (!('part' in r)) return;
        const l = [...(got.get(r.id) ?? []), r.part]; got.set(r.id, l);
        const w = todo.find((q) => q.id === r.id)!, sides = r.part.side === 'C' ? 1 : 2;
        if (l.length === sides) useCuts.setState((s) => ({ parts: { ...s.parts, [r.id]: { sig: w.sig, cut: l } }, left: Math.max(0, s.left - 1) }));
      });
      job = j; j.done.catch((e: Error) => useCuts.setState({ error: e.message, left: 0 }));
    }, 350);
    return () => { clearTimeout(t); job?.cancel(); };
  }, [key]);
  const fresh = want.filter((w) => st.parts[w.id]?.sig === w.sig), cuts = useMemo(() => fresh.flatMap((w) => st.parts[w.id]!.cut), [fresh.map((f) => f.sig).join(), st.parts]);
  return { cuts, ids, lack: lack.size, busy: todo.length > 0 && !st.error, left: todo.length, total: ids.length, error: st.error, pieces: useMemo(() => cuts.flatMap((c) => c.pieces), [cuts]) };
}
const meshCache = new WeakMap<Piece, PieceMesh>();
export const pieceMesh = (p: Piece, bone: string): PieceMesh => { let m = meshCache.get(p); if (!m) meshCache.set(p, (m = { key: p.code, bone, part: p.part, mesh: toDraw(p.solid), shift: p.shift })); return m; };
