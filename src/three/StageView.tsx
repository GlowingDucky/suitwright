import { forwardRef, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Body, MeasureKey } from '../engine/measures';
import type { PoseId } from '../engine/body';
import type { Recipe } from '../engine/recipe';
import { useFiles } from '../files';
import { type PieceMesh, Stage, type Tag } from './stage';

export interface StageProps {
  body: Body; recipe: Recipe | null; pose?: PoseId; explode?: number; pieces?: PieceMesh[] | null; tags?: Tag[]; selected?: string | null; onPick?: (key: string | null) => void; /** Gets the exact spot instead, when set. */ onFace?: (hit: { key: string; tri: number } | null) => void;
  spin?: number; ruler?: boolean; className?: string; label: string; measure?: MeasureKey | null; scan?: Float32Array | null; focus?: string | null; angle?: number; shift?: number; /** Breathes instead of standing frozen. */ alive?: boolean; /** Plates fly in whenever this changes. */ entrance?: string; children?: ReactNode;
}
export const shapeOf = (r: Recipe | null) => r && JSON.stringify({ ...r, name: 0, colors: 0, finish: 0, wear: 0, parts: Object.fromEntries(Object.entries(r.parts).map(([k, c]) => [k, { ...c, tint: 0, file: c.file && { ...c.file, url: 0, name: 0 } }])) });

export const StageView = forwardRef<Stage | null, StageProps>(function StageView(p, ref) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), stage = useRef<Stage | null>(null), els = useRef(new Map<string, HTMLElement>());
  const [failed, setFailed] = useState(false);
  const hand = (st: Stage | null) => { if (typeof ref === 'function') ref(st); else if (ref) ref.current = st; };

  useEffect(() => {
    let st: Stage;
    try { st = new Stage(canvas.current!, { ruler: p.ruler }); } catch { setFailed(true); return; }
    stage.current = st; hand(st); st.shift = p.shift ?? 0;
    if (p.shift) canvas.current!.style.touchAction = 'pan-y'; // the landing page must still scroll under a thumb
    const fit = () => st.resize(host.current!.clientWidth, host.current!.clientHeight), ro = new ResizeObserver(fit);
    ro.observe(host.current!); fit(); st.start();
    return () => { ro.disconnect(); st.dispose(); stage.current = null; hand(null); };
  }, []);

  // Coarse plates while a slider moves, fine ones as soon as it rests.
  const tick = useFiles((s) => s.tick), shape = useMemo(() => shapeOf(p.recipe) + '|' + tick, [p.recipe, tick]), first = useRef(true), lastBody = useRef(p.body);
  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    if (!p.recipe) { st.setBody(p.body); st.clearSuit(); if (first.current) { st.frame(null, false, p.angle ?? 22); first.current = false; } return; }
    const go = (q: number) => { try { st.setSuit(p.body, p.recipe!, q); } catch (e) { console.error(e); } };
    if (first.current) { go(8); st.frame(null, false, p.angle ?? 22); first.current = false; lastBody.current = p.body; return; }
    const raf = requestAnimationFrame(() => go(16)), t = setTimeout(() => go(7), 260);
    lastBody.current = p.body;
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [p.body, shape]);
  useEffect(() => { if (p.recipe) stage.current?.recolor(p.recipe); }, [p.recipe]);
  useEffect(() => { if (p.pose || !p.alive) stage.current?.setPose(p.pose ?? 'stand', first.current ? 0 : undefined); }, [p.pose]);
  useEffect(() => { stage.current?.setPieces(p.pieces ?? null); }, [p.pieces, p.body, shape]);
  useEffect(() => { stage.current?.setExplode(p.explode ?? 0); }, [p.explode]);
  useEffect(() => { stage.current?.select(p.selected ?? null); }, [p.selected, p.pieces, shape]);
  useEffect(() => { stage.current?.autoSpin(p.spin ?? 0); }, [p.spin]);
  useEffect(() => { stage.current?.setRuler(p.ruler ?? true); }, [p.ruler]);
  useEffect(() => { stage.current?.showMeasure(p.measure ?? null); }, [p.measure, p.body]);
  useEffect(() => { stage.current?.showScan(p.scan ?? null); }, [p.scan]);
  const seen = useRef('');
  useEffect(() => {
    const st = stage.current; if (!st || p.entrance === undefined || seen.current === p.entrance) return;
    seen.current = p.entrance; st.suitUp();
  }, [p.entrance, shape]);
  useEffect(() => { if (p.alive && !matchMedia('(prefers-reduced-motion: reduce)').matches) { const t = setTimeout(() => { if (!stage.current?.playing) stage.current?.play('idle'); }, 60); return () => clearTimeout(t); } }, [p.alive]);
  const f0 = useRef(true);
  useEffect(() => { if (f0.current) { f0.current = false; if (!p.focus) return; } stage.current?.frame(p.focus ?? null); }, [p.focus]);
  useEffect(() => { stage.current?.setTags(p.tags ?? [], els.current); }, [p.tags]);

  const down = useRef<[number, number] | null>(null);
  return (
    <div ref={host} className={`stage ${p.className ?? ''}`}>
      <canvas ref={canvas} role="img" aria-label={p.label}
        onPointerDown={(e) => { down.current = [e.clientX, e.clientY]; }}
        onPointerUp={(e) => { const d = down.current; down.current = null; if (d && p.onFace && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 6) p.onFace(stage.current?.pickFace(e.clientX, e.clientY) ?? null); else if (d && p.onPick && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 6) p.onPick(stage.current?.pick(e.clientX, e.clientY) ?? null); }} />
      {failed && <p className="stage-fail">This browser cannot draw 3D. Turn on hardware acceleration, or open Suitwright in Chrome, Firefox or Safari.</p>}
      <div className="tags" aria-hidden="true">{(p.tags ?? []).map((t) => <button tabIndex={-1} key={t.id} ref={(e) => { e ? els.current.set(t.id, e) : els.current.delete(t.id); }} className={`tape tag ${t.tone ?? ''}`} onClick={() => p.onPick?.(t.id)}>{t.text}</button>)}</div>
      {p.children}
    </div>
  );
});
