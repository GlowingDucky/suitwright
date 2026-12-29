import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import type { PieceCheck } from '../engine/build';
import { ask } from '../engine/client';
import { type Material, MATERIALS } from '../engine/printers';
import type { MoveResult } from '../engine/motion';
import { MOVES } from '../engine/motion';
import { activeParts, PARTS } from '../engine/parts';
import { plastic } from '../engine/estimate';
import { cfg, type PartId } from '../engine/recipe';
import { settingFor } from '../engine/setting';
import { useFiles } from '../files';
import { checkList, halve, toMake } from '../sculpt/carve';
import { type PrintPlan, useApp } from '../store';
import { shapeOf } from '../three/StageView';
import { Busy, Icon } from './bits';
import { Shapes } from './Shapes';

interface S { sig: string; busy: number; of: number; checks: PieceCheck[]; moves: MoveResult[] | null; error: string }
export const useBuild = create<S>(() => ({ sig: '', busy: 0, of: 0, checks: [], moves: null, error: '' }));
let turn = 0;
async function run(sig: string) {
  const s = useApp.getState(), body = s.body(), recipe = s.recipe, list = checkList(recipe), me = ++turn; useBuild.setState({ sig, busy: 1, of: list.length, checks: [], moves: null, error: '' });
  try {
    await ask({ t: 'check', body, recipe, list }, (r) => { if (me === turn && 'check' in r) useBuild.setState((q) => ({ checks: [...q.checks, r.check], busy: q.busy + 1 })); }).done;
    const m = (await ask({ t: 'motion', body, recipe }).done)[0]; if (me === turn && m && 'motion' in m) useBuild.setState({ moves: m.motion });
  } catch (e) { if (me === turn) useBuild.setState({ error: (e as Error).message }); }
  if (me === turn) useBuild.setState({ busy: 0 });
}
/** What a finished piece weighs with its own walls and infill. The surface of a shell is close to twice its volume through its wall. */
export const gramsOf = (c: PieceCheck, plan: PrintPlan, mat: Material) => (plastic({ volume: c.volume, area: (c.volume / Math.max(1.5, c.wall)) * 2, support: 0 }, settingFor(c.id, plan.set, plan.each !== false)) / 1000) * mat.density;
type Mark = 'good' | 'mind' | 'bad';
const ICON = { good: 'check', mind: 'warn', bad: 'warn' } as const;
const name = (c: { id: PartId; side: string }) => `${PARTS[c.id].label}${c.side === 'L' ? ', left' : c.side === 'R' ? ', right' : ''}`;
const l = (x: string[]) => x.map((v, i) => (i ? v.toLowerCase() : v)).join(', ');

/** A strict look at the whole build: can you get in, move, see, and will it hold. */
export function Check() {
  const { recipe, plan } = useApp(), body = useApp((s) => s.body()), tick = useFiles((s) => s.tick), b = useBuild(), left = useMemo(() => toMake(recipe, body).length, [recipe, body, tick]), files = checkList(recipe).length, sig = JSON.stringify([shapeOf(recipe), body.m, tick]);
  useEffect(() => { if (!left && files && b.sig !== sig) { const t = setTimeout(() => void run(sig), 200); return () => clearTimeout(t); } }, [sig, left, files]);
  if (!files) return <><h2>Will it work as a costume?</h2><p className="note">This check is for pieces made from files and characters. Suits from Suitwright's own plates are designed to fit. Look at Move and Straps for those.</p></>;
  if (left) return <><h2>Will it work as a costume?</h2><Shapes /><p className="note">With the print shapes, Suitwright checks if you can get in, move, see and breathe, how thick the walls are, and where padding goes.</p></>;
  const mat = MATERIALS.find((m) => m.id === plan.material) ?? MATERIALS[0], grams = new Map(b.checks.map((c) => [c.id + c.side, gramsOf(c, plan, mat)])), mirrored = (id: PartId) => PARTS[id].lr && !cfg(recipe, id).fileR && !cfg(recipe, id).one, total = b.checks.reduce((a, c) => a + grams.get(c.id + c.side)! * (mirrored(c.id) ? 2 : 1), 0), helm = b.checks.find((c) => c.id === 'helm'), S = helm?.sight, file = (c: PieceCheck) => (c.side === 'R' && cfg(recipe, c.id).fileR) || cfg(recipe, c.id).file!;
  const stuck = b.checks.filter((c) => c.on.how === 'halves' && !file(c).from?.halves), halves = b.checks.filter((c) => file(c).from?.halves), thin = b.checks.filter((c) => c.thin < 1.6), tight = b.checks.filter((c) => c.tight < 2), slow = b.moves?.filter((m) => !m.ok) ?? [], head = helm ? grams.get('helmC')! : 0, wide = b.checks.filter((c) => c.gap > 45), loose = b.checks.filter((c) => c.parts > 1);
  const rows: [string, Mark, React.ReactNode][] = [];
  if (b.checks.length && !b.busy) {
    rows.push(['Getting in', stuck.length ? 'bad' : 'good', stuck.length ? <>{l(stuck.map(name))} {stuck.length === 1 ? 'closes' : 'close'} too tightly to go on. <button className="link" onClick={() => stuck.forEach((c) => halve(c.id, c.side === 'R' && cfg(recipe, c.id).fileR ? 'fileR' : 'file', true))}>Open {stuck.length === 1 ? 'it' : 'them'} in two halves</button></> : halves.length ? `Everything goes on. ${l(halves.map(name))} ${halves.length === 1 ? 'opens' : 'open'} in two halves with magnets and straps.` : 'Everything slides on or closes with straps.']);
    if (b.moves) rows.push(['Moving', slow.length ? (slow.length > 1 ? 'bad' : 'mind') : 'good', slow.length ? <>{slow.map((m) => { const q = MOVES.find((x) => x.id === m.id)!; return <span key={m.id}>{q.label}: {m.skipped ? 'not tested' : `stops at ${m.reach}°, daily life needs ${m.need}°`}{m.hits ? `. ${PARTS[m.hits[0]].label} meets ${PARTS[m.hits[1]].label.toLowerCase()}. ` : '. '}</span>; })}<a href="#studio-move">Look at the moves</a></> : 'Sitting, drinking, looking down and lifting your arms all work, plate against plate.']);
    if (S) rows.push(['Seeing', S.ahead < 0.35 || S.down < 12 ? 'bad' : S.wide < 35 || S.down < 25 ? 'mind' : 'good', `${S.wide}° to each side, ${S.up}° up and ${S.down}° down. ${S.down < 25 ? 'You will not see steps in front of your feet, so walk with a friend.' : S.wide < 35 ? 'Turn your head before you cross a road.' : 'Enough to walk around alone.'}`], ['Breathing', S.air < 0.03 ? 'bad' : S.air < 0.12 ? 'mind' : 'good', S.air < 0.03 ? 'Nothing is open near your mouth and nose. Drill holes in dark spots, or build in a 40 mm fan. Take it off when you get short of breath.' : S.air < 0.12 ? 'Little air comes in. Fine for photos, too warm for hours. A 40 mm fan helps.' : 'Air gets in freely.']);
    rows.push(['In one piece', loose.length ? 'mind' : 'good', loose.length ? `${loose.map((c) => `${name(c)} falls into ${c.parts} loose parts`).join('. ')}. Glue them onto a strip of webbing or TPU from the inside, or leave out the smallest under Create.` : 'Every plate hangs together, and every cut has joints.']);
    rows.push(['Walls', thin.length ? 'mind' : 'good', thin.length ? `${l(thin.map(name))} ${thin.length === 1 ? 'has' : 'have'} edges under 1.6 mm. They print, but chip first. Brush resin or glue on the inside there.` : `At least ${Math.min(...b.checks.map((c) => c.thin)).toFixed(1)} mm nearly everywhere.`]);
    rows.push(['Close to your skin', tight.length ? 'mind' : 'good', tight.length ? `${l(tight.map(name))} ${tight.length === 1 ? 'comes' : 'come'} within 2 mm somewhere. Move or enlarge ${tight.length === 1 ? 'it' : 'them'} a little under Create.` : wide.length ? `Nothing pinches. ${l(wide.map(name))} ${wide.length === 1 ? 'hangs' : 'hang'} more than 4.5 cm off your body, so ${wide.length === 1 ? 'it needs' : 'they need'} two layers of foam.` : 'Nothing pinches, and the gaps suit ordinary foam.']);
    rows.push(['Weight', total > 14000 || head > 2000 ? 'bad' : total > 9000 || head > 1500 ? 'mind' : 'good', `${(total / 1000).toFixed(1)} kg in ${mat.name}${helm ? `, of which ${Math.round(head / 10) * 10} g on your head` : ''}. ${head > 1500 ? 'Above 1.5 kg a helmet tires your neck within the hour. Foaming PLA saves about 40%.' : total > 14000 ? 'That is too much to walk around in for long. Foaming PLA saves about 40%. Leaving out the back of the legs, or sewing the parts you hardly see, saves more.' : total > 9000 ? 'That is a heavy day. Foaming PLA for shoulders and chest saves the most.' : 'Fine for a day.'}`]);
  }
  const bad = rows.filter((r) => r[1] === 'bad').length, mind = rows.filter((r) => r[1] === 'mind').length;
  return <>
    <h2>Will it work as a costume?</h2>{b.busy > 0 && <Busy>{b.busy <= b.of ? `Measuring piece ${b.busy} of ${b.of}` : 'Bending the joints'}</Busy>}{b.error && <p className="alert"><Icon n="warn" />{b.error}</p>}
    {rows.length > 0 && !b.busy && <p className="lead small">{bad ? `${bad} ${bad === 1 ? 'thing has' : 'things have'} to change before you print.` : mind ? `Ready to print a test piece. ${mind} ${mind === 1 ? 'thing' : 'things'} to keep in mind.` : 'Ready to print a test piece.'}</p>}
    <ul className="score">{rows.map(([h, m, t]) => <li key={h} className={m}><Icon n={ICON[m]} s={20} /><div><b>{h}</b><p>{t}</p></div></li>)}</ul>
    {b.checks.length > 0 && <><h2>Piece by piece</h2>{b.checks.map((c) => { const f = file(c), set = settingFor(c.id, plan.set, plan.each !== false); return <details key={c.id + c.side} className="pc"><summary>{name(c)}{mirrored(c.id) ? ' and right' : ''}<span>{Math.round(grams.get(c.id + c.side)! / 5) * 5} g</span></summary><dl>
      <div><dt>Goes on</dt><dd>{f.from?.halves ? 'In two halves' : c.on.how === 'side' ? 'From the side, it is open there' : c.on.how === 'slides' ? `Slides over your ${c.on.what}: ${Math.round(c.on.have / 10)} cm around, ${Math.round(c.on.need / 10)} needed` : c.on.how === 'halves' ? `Too narrow for your ${c.on.what}: ${Math.round(c.on.have / 10)} cm around, ${Math.round(c.on.need / 10)} needed` : 'Strapped on'}</dd></div>
      <div><dt>Walls</dt><dd>{c.wall.toFixed(1)} mm, thinnest edges {c.thin.toFixed(1)} mm</dd></div><div><dt>Print with</dt><dd>{set.walls} walls, {Math.round(set.infill * 100)}% infill</dd></div>
      {isFinite(c.gap) && <div><dt>Room inside</dt><dd>{Math.max(0, Math.round(c.gap))} mm, at least {Math.max(0, Math.round(c.tight))} mm</dd></div>}{f.from?.lost ? <div><dt>Cut away to move</dt><dd>{f.from.lost}%</dd></div> : null}
      {c.pads.length > 0 && <div><dt>Foam pads</dt><dd>{[...new Set(c.pads.map((p) => p.mm))].sort((x, y) => x - y).map((mm) => `${mm} mm ${c.pads.filter((p) => p.mm === mm).map((p) => p.where).join(', ')}`).join('. ')}</dd></div>}</dl></details>; })}</>}
    <p className="note">Measured on your body model with rays through the print shapes. The wall and infill advice comes from experience rules, not from a strength calculation. Print one forearm first and wear it.</p>
  </>;
}
export const hasFiles = (r: Parameters<typeof activeParts>[0]) => checkList(r).length > 0;
