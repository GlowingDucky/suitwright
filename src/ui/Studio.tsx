import { useEffect, useMemo, useRef, useState } from 'react';
import { CLIPS, needs } from '../engine/anim';
import type { PoseId } from '../engine/body';
import { ask } from '../engine/client';
import { JOINTS, type JointId } from '../engine/cut';
import { straps } from '../engine/fasten';
import { MOVES, type MoveId, type MoveResult } from '../engine/motion';
import { activeParts, PARTS, drawn } from '../engine/parts';
import { type Zone, ZONES } from '../engine/patch';
import { CUSTOM, PRINTERS, printerOf } from '../engine/printers';
import { cfg, CRESTS, type CrestId, type Finish, isOn, PART_IDS, type PartId, type Recipe, STYLES, type StyleId } from '../engine/recipe';
import { compareFit } from '../engine/refit';
import { rigFor } from '../engine/body';
import { getRaw } from '../engine/import';
import { useFiles } from '../files';
import { toMake } from '../sculpt/carve';
import { cm, tall, useApp, whose } from '../store';
import { shapeOf, StageView } from '../three/StageView';
import type { Stage, Tag } from '../three/stage';
import { Busy, Icon, Rule, Seg } from './bits';
import { Check } from './Check';
import { Draw, Pinned } from './Draw';
import { FitTable } from './Fit';
import { Moves } from './Moves';
import { go } from './route';
import { ShareDialog } from './Share';
import { Shapes } from './Shapes';
import { pieceMesh, useCutting } from './useCut';

const TABS = { shape: 'Shape', draw: 'Draw', fit: 'Fit', colour: 'Colour', straps: 'Straps', cut: 'Cut', move: 'Move', check: 'Check' } as const;
export type TabId = keyof typeof TABS;
const partOf = (key: string | null): PartId | null => (key ? (PART_IDS.find((p) => key === p || key === p + 'L' || key === p + 'R') ?? null) : null);

export function Studio({ tab }: { tab: TabId }) {
  const app = useApp(), { recipe, origin, units } = app, body = useApp((s) => s.body()), [sel, setSel] = useState<PartId | null>(null), [pose, setPose] = useState<PoseId>('stand'), [explode, setExplode] = useState(0), [share, setShare] = useState(false), [one, setOne] = useState<string | null>(null), stage = useRef<Stage | null>(null);
  const cutting = tab === 'cut';
  useEffect(() => { setPose(tab === 'move' ? 'sit' : 'stand'); setExplode(cutting ? 0.55 : 0); setOne(null); if (tab === 'move' || cutting) setSel(null); }, [tab]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || /INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'range') return; e.preventDefault(); e.shiftKey ? app.redo() : app.undo(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  return (
    <section className={`split studio${tab === 'draw' ? ' drawing' : ''}`}>
      {cutting ? <CutStage pose={pose} explode={explode} one={one} setOne={setOne}>{bar()}</CutStage>
        : <StageView ref={stage} body={body} recipe={recipe} pose={pose} explode={explode} selected={sel} onPick={(k) => { const p = partOf(k); setSel(p === sel ? null : p); }} label={`${recipe.name} on ${body.name}`} focus={tab === 'draw' ? (sel ?? 'chest') : null}><Pinned />{bar()}</StageView>}
      <div className="panel">
        <header className="suit-head">
          <input id="suit-name" aria-label="Suit name" value={recipe.name} maxLength={60} onChange={(e) => app.edit({ name: e.target.value }, 'name')} />
          <button className="icon" aria-label="Undo" disabled={!app.past.length} onClick={app.undo}><Icon n="undo" /></button><button className="icon" aria-label="Redo" disabled={!app.future.length} onClick={app.redo}><Icon n="redo" /></button>
          <button className="icon" aria-label="Save suit" onClick={() => { app.keep(); app.say('Suit saved on this device'); }}><Icon n="save" /></button><button className="icon" aria-label="Share suit" onClick={() => setShare(true)}><Icon n="share" /></button>
        </header>
        <p className="by">{origin ? <>Based on <a href={`#suit-${origin.id}`}>{origin.name}</a> by {origin.by}. </> : ''}Fitted to {whose(body)}, {tall(body.m.height, units)}. <a href="#body">Change body</a></p>
        <nav className="tabs" aria-label="Studio steps">{(Object.keys(TABS) as TabId[]).map((t) => <a key={t} href={`#studio-${t}`} aria-current={t === tab ? 'page' : undefined}>{TABS[t]}</a>)}</nav>
        {tab === 'shape' && <Shape sel={sel} setSel={setSel} />}
        {tab === 'draw' && <Draw sel={sel} setSel={setSel} />}
        {tab === 'fit' && <Fit sel={sel} setSel={setSel} />}
        {tab === 'colour' && <Colour sel={sel} setSel={setSel} />}
        {tab === 'straps' && <Straps />}
        {tab === 'cut' && <Cut one={one} setOne={setOne} />}
        {tab === 'check' && <Check />}
        {tab === 'move' && <Move setPose={setPose} play={(id) => { setExplode(0); stage.current?.play(id); }} />}
        <button className="btn main full" onClick={() => go('print')}><Icon n="print" />Price and print this suit</button>
      </div>
      {share && <ShareDialog own recipe={recipe} body={body} by={app.maker} close={() => setShare(false)} />}
    </section>
  );
  function bar() { return <div className="stage-bar"><Seg label="Pose" value={pose} options={[['stand', 'Stand'], ['hero', 'Pose'], ['reach', 'Reach'], ['drink', 'Drink'], ['sit', 'Sit'], ['stride', 'Walk']]} onChange={(p) => { if (p === pose) stage.current?.setPose(p); setPose(p); }} />{!cutting && <Moves stage={stage} name={recipe.name} />}<label className="mini">Take apart<input id="explode" type="range" min={0} max={1} step={0.01} value={explode} onChange={(e) => setExplode(+e.target.value)} /></label></div>; }
}

const GROUPS = ['Head', 'Torso', 'Arms', 'Legs'] as const;
function PartPicker({ sel, setSel, toggles }: { sel: PartId | null; setSel: (p: PartId | null) => void; toggles?: boolean }) {
  const { recipe, part, edit } = useApp();
  return <div className="parts">{GROUPS.map((g) => <div key={g}><h3>{g}</h3><ul>{PART_IDS.filter((p) => PARTS[p].group === g && p !== 'crest').map((p) => { const on = isOn(recipe, p); if (!toggles && !on) return null; return <li key={p} className={sel === p ? 'on' : ''}>{toggles && <input type="checkbox" id={`on-${p}`} aria-label={`Wear ${PARTS[p].label.toLowerCase()}`} checked={on} onChange={(e) => part(p, { on: e.target.checked })} />}<button aria-pressed={sel === p} onClick={() => setSel(sel === p ? null : p)}>{PARTS[p].label}{recipe.parts[p]?.file ? <small>your file</small> : recipe.parts[p]?.style && toggles ? <small>{STYLES[recipe.parts[p]!.style!].label}</small> : null}</button></li>; })}</ul></div>)}
    {toggles && <div className="row"><button className="btn small" onClick={() => edit((r) => ({ ...r, parts: { ...r.parts, ...sets(r, () => true) } }))}>Full suit</button><button className="btn small" onClick={() => edit((r) => ({ ...r, parts: { ...r.parts, ...sets(r, (p) => PARTS[p].group !== 'Legs' && p !== 'belt') } }))}>Upper body</button><button className="btn small" onClick={() => edit((r) => ({ ...r, parts: { ...r.parts, ...sets(r, (p) => ['helm', 'visor', 'chest', 'back', 'pauldron', 'forearm'].includes(p)) } }))}>Weekend build</button></div>}</div>;
}
const sets = (r: Recipe, f: (p: PartId) => boolean) => Object.fromEntries(PART_IDS.map((p) => [p, { ...cfg(r, p), on: f(p) }]));

function Shape({ sel, setSel }: { sel: PartId | null; setSel: (p: PartId | null) => void }) {
  const { recipe: r, edit, part } = useApp(), st = sel ? (r.parts[sel]?.style ?? r.style) : r.style;
  return (
    <>
      <h2>{sel ? `Style of the ${PARTS[sel].label.toLowerCase()}` : 'Style'}</h2>
      <div className="styles" role="group" aria-label="Style">{(Object.keys(STYLES) as StyleId[]).map((k) => <button key={k} aria-pressed={st === k} onClick={() => (sel ? part(sel, { style: k === r.style ? undefined : k }) : edit((q) => ({ ...q, style: k })))}><b>{STYLES[k].label}</b><span>{STYLES[k].blurb}</span></button>)}</div>
      {sel ? <p className="note">Only this piece changes. <button className="link" onClick={() => setSel(null)}>Back to the whole suit</button></p> : <p className="note">Click a piece on the suit to give it its own style.</p>}
      {!sel && <><h2>Crest</h2><Seg wrap label="Crest" value={r.crest} options={CRESTS as Record<CrestId, string>} onChange={(crest) => edit({ crest })} />
        <h2>Character</h2>
        <Rule label="Volume" min={0} max={100} value={Math.round(r.bulk * 100)} show={r.bulk < 0.2 ? 'Close to the body' : r.bulk < 0.6 ? 'Heroic' : 'Oversized'} onChange={(v) => edit({ bulk: v / 100 }, 'bulk')} />
        <Rule label="Depth of detail" min={40} max={150} value={Math.round(r.relief * 100)} show={`${Math.round(r.relief * 100)}%`} onChange={(v) => edit({ relief: v / 100 }, 'relief')} />
        <Rule label="Edges" min={0} max={100} value={Math.round(r.point * 100)} show={r.point < 0.25 ? 'Straight' : r.point < 0.7 ? 'Shaped' : 'Pointed'} onChange={(v) => edit({ point: v / 100 }, 'point')} />
        <Rule label="Wall thickness" min={20} max={60} step={2} major={5} value={Math.round(r.wall * 10)} show={`${r.wall.toFixed(1)} mm`} onChange={(v) => edit({ wall: v / 10 }, 'wall')} note={r.wall < 2.6 ? 'Light, but it cracks when you drop it. Use PETG.' : r.wall > 4 ? 'Strong and heavy. Fine for a chest plate, tiring on arms.' : undefined} /></>}
      {!sel && <Rule label="Wear and tear" min={0} max={100} value={Math.round(r.wear * 100)} show={r.wear < 0.06 ? 'Factory fresh' : r.wear < 0.35 ? 'Used' : r.wear < 0.7 ? 'Battle-worn' : 'Wrecked'} onChange={(v) => edit({ wear: v / 100 }, 'wear')} note="Only paint, the printed shape stays the same. Your build guide explains how to do it by hand." />}
      {sel && <div className="row"><a className="btn small" href="#studio-draw">Draw on it</a><a className="btn small" href="#create-files">Use my own file</a></div>}
      <h2>Pieces</h2><PartPicker sel={sel} setSel={setSel} toggles />
    </>
  );
}

function Fit({ sel, setSel }: { sel: PartId | null; setSel: (p: PartId | null) => void }) {
  const { recipe: r, origin, part, edit } = useApp(), body = useApp((s) => s.body()), rows = useMemo(() => (origin ? compareFit(origin.body, body, r) : []), [origin, body, shapeOf(r)]), c = sel ? cfg(r, sel) : null;
  const S = (k: 'w' | 'd' | 'l', label: string) => <Rule label={label} min={80} max={125} major={5} value={Math.round((c![k] ?? 1) * 100)} show={`${Math.round((c![k] ?? 1) * 100)}%`} onChange={(v) => part(sel!, { [k]: v / 100 }, k + sel)} />;
  return (
    <>
      <h2>Room inside</h2>
      <Rule label="Padding all around" min={4} max={20} major={2} value={r.pad} show={`${r.pad} mm`} onChange={(pad) => edit({ pad }, 'pad')} note={r.pad < 7 ? 'Only a thin undersuit fits under this. Joints need 9 mm.' : r.pad > 13 ? 'Room for thick foam or a jacket.' : 'Room for a tight undersuit and 5 mm foam.'} />
      <h2>{sel ? PARTS[sel].label : 'One piece at a time'}</h2>
      {sel && c ? <>{PARTS[sel].lr && !c.fileR && <Seg label="Worn on" value={c.one ?? 'both'} options={{ both: 'Both sides', L: 'Left only', R: 'Right only' }} onChange={(v) => part(sel, { one: v === 'both' ? undefined : v as 'L' | 'R' })} />}{S('w', 'Width')}{S('d', 'Depth')}{S('l', 'Length')}<Rule label="Extra room" min={-6} max={25} value={c.room ?? 0} show={`${(c.room ?? 0) > 0 ? '+' : ''}${c.room ?? 0} mm`} onChange={(room) => part(sel, { room }, 'room' + sel)} /><p className="note">On top of the automatic fit. 100% is your own body. Walls, joints and strap slots do not stretch.</p><div className="row"><button className="btn small" onClick={() => part(sel, { w: 1, d: 1, l: 1, room: 0 })}>Back to automatic</button><button className="btn small" onClick={() => setSel(null)}>Done</button></div></> : <p className="note">Click a piece on the suit or in a list to change its width, depth or length.</p>}
      {origin && rows.length > 0 ? <><h2>{origin.by} and you</h2><FitTable rows={rows} by={origin.by} pick={(p) => setSel(p)} on={sel} /></> : <PartPicker sel={sel} setSel={setSel} />}
    </>
  );
}

const PALETTES: [string, string, string, string, string, string][] = [
  ['Coral', '#ef8d72', '#3d2b46', '#f7ead2', '#ffe08a', '#2a2233'], ['Sea glass', '#7fb7b2', '#2e5f6b', '#e9d9a6', '#fff3c4', '#1f2a30'], ['Lacquer', '#a8322d', '#2a2024', '#e8b64c', '#ffd98a', '#1f1a20'], ['Rig', '#dba32b', '#39444a', '#ece6d6', '#ff9a5c', '#23282b'],
  ['Moth', '#4b3f8f', '#23777f', '#e58ab8', '#c6ff9e', '#1a1726'], ['Bone', '#e9e2cf', '#7a6a55', '#a3472f', '#ffd7a0', '#3a3029'], ['Iron', '#5e666b', '#2f3437', '#c9a24a', '#ffbe55', '#1d2022'], ['Snowfield', '#eef1f2', '#7f9aa8', '#d8452b', '#a9ecff', '#34424b'],
];
const FILAMENT = ['#f4f1ea', '#1d1d1f', '#8a8f93', '#b8bec2', '#c0392b', '#ef7d3b', '#f0c33c', '#5c8a45', '#2e7d6b', '#2f6db3', '#223a6b', '#6a4c93', '#d97fae', '#7a5238', '#c9a24a', '#b3714a'];
const ZN: Record<Zone, [string, string]> = { primary: ['Plates', 'The big surfaces'], secondary: ['Panels', 'Raised and sunken areas'], trim: ['Edges and accents', 'Rims, bands, crest'], glow: ['Lights and visor', 'Clear filament with LEDs, or fluorescent paint'] };
function Colour({ sel, setSel }: { sel: PartId | null; setSel: (p: PartId | null) => void }) {
  const { recipe: r, edit, part } = useApp(), [zone, setZone] = useState<Zone | 'suit'>('primary'), tint = sel ? r.parts[sel]?.tint : undefined;
  const val = (z: Zone | 'suit') => (z === 'suit' ? r.colors.suit : tint?.[z] ?? r.colors[z]);
  const put = (z: Zone | 'suit', c: string) => { if (z === 'suit' || !sel) edit((q) => ({ ...q, colors: { ...q.colors, [z]: c } }), 'c' + z + sel); else part(sel, { tint: { ...tint, [z]: c } }, 'c' + z + sel); };
  return (
    <>
      <h2>{sel ? `Colours of the ${PARTS[sel].label.toLowerCase()}` : 'Colours of the whole suit'}</h2>
      <div className="zones">{([...ZONES, 'suit'] as const).filter((z) => !sel || z !== 'suit').map((z) => <div key={z} className={zone === z ? 'on' : ''}><input type="color" id={`c-${z}`} aria-label={`Pick a colour for ${z === 'suit' ? 'the undersuit' : ZN[z][0].toLowerCase()}`} value={val(z)} onFocus={() => setZone(z)} onChange={(e) => { setZone(z); put(z, e.target.value); }} /><button onClick={() => setZone(z)} aria-pressed={zone === z}><b>{z === 'suit' ? 'Undersuit' : ZN[z][0]}</b><span>{z === 'suit' ? 'Fabric, not printed' : ZN[z][1]}</span></button></div>)}</div>
      <p className="note">{sel ? <>Only this piece changes. {tint && <button className="link" onClick={() => part(sel, { tint: undefined })}>Use the suit colours again</button>} <button className="link" onClick={() => setSel(null)}>Back to the whole suit</button></> : activeParts(r).some((id) => cfg(r, id).file?.from?.look) ? 'Pieces from your model keep the look of the model.' : 'Click a piece on the suit to colour it on its own.'}</p>
      <h3>Common filament colours</h3><div className="chips">{FILAMENT.map((c) => <button key={c} style={{ background: c }} aria-label={`Use ${c}`} aria-pressed={val(zone) === c} onClick={() => put(zone, c)} />)}</div>
      {!sel && <><h2>Ready-made sets</h2><div className="palettes">{PALETTES.map(([n, ...c]) => <button key={n} onClick={() => edit((q) => ({ ...q, colors: { primary: c[0], secondary: c[1], trim: c[2], glow: c[3], suit: c[4] } }))}><i>{c.slice(0, 4).map((x) => <u key={x} style={{ background: x }} />)}</i>{n}</button>)}</div>
        <h2>Finish</h2><Seg wrap label="Finish" value={r.finish} options={{ matte: 'Matte', satin: 'Satin', gloss: 'Gloss', metal: 'Metallic' } as Record<Finish, string>} onChange={(finish) => edit({ finish })} /></>}
    </>
  );
}

function Straps() {
  const { recipe: r, units } = useApp(), body = useApp((s) => s.body()), rows = useMemo(() => straps(rigFor(body), r), [body, r]), ownFiles = activeParts(r).some((p) => r.parts[p]?.file);
  return (
    <>
      <h2>How it stays on</h2>
      <p className="note">Slots for the webbing are already in the plates, at real size. Lengths are for {whose(body)} and include overlap for the buckle.</p>
      {ownFiles && <p className="note">Pieces from your own files have no slots. The download includes printed loops to glue inside them.</p>}<table className="fit strap"><thead><tr><th scope="col">Piece</th><th scope="col">Straps</th><th scope="col">Width</th><th scope="col">Cut to</th></tr></thead><tbody>{rows.map((s) => <tr key={s.id}><th scope="row">{PARTS[s.id].label}<small>{s.what}</small></th><td>{s.pieces * s.perPiece}</td><td>{s.width} mm</td><td>{cm(s.length, units)} {units}</td></tr>)}</tbody></table>
      <h2>Piece by piece</h2><dl className="worn">{activeParts(r).map((p) => <div key={p}><dt>{PARTS[p].label}</dt><dd>{PARTS[p].worn}</dd></div>)}</dl>
    </>
  );
}

export function PrinterPicker() {
  const { printers, set } = useApp(), up = (i: number, p: Partial<(typeof printers)[number]>) => set({ printers: printers.map((q, k) => (k === i ? { ...q, ...p } : q)) }), makers = [...new Set(PRINTERS.map((p) => p.maker))];
  return (
    <div className="printers">{printers.map((m, i) => { const p = printerOf(m); return <div key={i}><select aria-label="Printer model" id={`pr-${i}`} value={m.id} onChange={(e) => up(i, { id: e.target.value, bed: e.target.value === 'custom' ? CUSTOM.bed : undefined })}>{makers.map((k) => <optgroup key={k} label={k}>{PRINTERS.filter((q) => q.maker === k).map((q) => <option key={q.id} value={q.id}>{q.name}, {q.bed.join(' × ')}</option>)}</optgroup>)}<option value="custom">Other, my own size</option></select>
      <label className="mini">How many<input id={`pn-${i}`} type="number" min={1} max={50} value={m.count} onChange={(e) => up(i, { count: Math.min(50, Math.max(1, +e.target.value || 1)) })} /></label>
      {printers.length > 1 && <button className="icon" aria-label={`Remove ${p.name}`} onClick={() => set({ printers: printers.filter((_, k) => k !== i) })}><Icon n="trash" /></button>}
      {m.id === 'custom' && <div className="bed">{(['Width', 'Depth', 'Height'] as const).map((l, a) => <label key={l} className="mini">{l} mm<input id={`pb-${i}-${a}`} type="number" min={80} max={2000} value={p.bed[a]} onChange={(e) => { const b = [...p.bed] as [number, number, number]; b[a] = Math.min(2000, Math.max(80, +e.target.value || 80)); up(i, { bed: b }); }} /></label>)}</div>}</div>; })}
      <button className="btn small" onClick={() => set({ printers: [...printers, { id: 'a1mini', count: 1 }] })}><Icon n="plus" s={18} />Another printer</button></div>
  );
}

function CutStage({ pose, explode, one, setOne, children }: { pose: PoseId; explode: number; one: string | null; setOne: (k: string | null) => void; children: React.ReactNode }) {
  const { recipe } = useApp(), body = useApp((s) => s.body()), { pieces, busy, left, total } = useCutting();
  const bone = (p: { part: PartId; side: string }) => PARTS[p.part].bone + (PARTS[p.part].lr ? p.side : ''), meshes = useMemo(() => (pieces.length && !busy ? pieces.map((p) => pieceMesh(p, bone(p))) : null), [pieces, busy]);
  const tags = useMemo<Tag[]>(() => (meshes ? pieces.filter((p) => one === p.code || (!one && p.side !== 'R' && !(innerWidth < 860 && ['back', 'visor', 'gorget', 'elbow', 'hand', 'boot'].includes(p.part)))).map((p) => ({ id: p.code, text: p.code, bone: bone(p), at: p.center, tone: p.fits ? undefined : 'pin' })) : []), [meshes, one]);
  return <StageView body={body} recipe={recipe} pose={pose} explode={explode} pieces={meshes} tags={tags} selected={one} focus={one} onPick={(k) => setOne(k === one ? null : k)} label="The suit cut into printable pieces">{busy && <div className="how-to"><Busy>Cutting plate {total - left + 1} of {total}</Busy></div>}{children}</StageView>;
}

function Cut({ one, setOne }: { one: string | null; setOne: (k: string | null) => void }) {
  const { plan, setPlan, printers } = useApp(), { cuts, pieces, busy, error } = useCutting(), joints = cuts.reduce((a, c) => a + c.joints, 0), nofit = pieces.filter((p) => !p.fits), p = pieces.find((q) => q.code === one), seams = p ? cuts.flatMap((c) => c.seams).filter((s) => s.a === one || s.b === one) : [];
  return (
    <>
      <Shapes />
      <h2>Your printers</h2><PrinterPicker /><p className="note">Plates are cut for the largest bed you have{printers.length > 1 ? '. Smaller machines get the pieces that fit them' : ''}. Bambu, Prusa, Creality and other slicers all read the files.</p>
      <h2>Join the pieces with</h2><div className="styles" role="group" aria-label="Joint">{(Object.keys(JOINTS) as JointId[]).map((k) => <button key={k} aria-pressed={plan.joint === k} onClick={() => setPlan({ joint: k })}><b>{JOINTS[k].label}</b><span>{JOINTS[k].blurb}</span></button>)}</div>
      {plan.joint !== 'glue' && <Rule label="Gap around joints" min={5} max={40} step={5} major={1} value={Math.round(plan.tol * 100)} show={`${plan.tol.toFixed(2)} mm`} onChange={(v) => setPlan({ tol: v / 100 })} note="0.2 mm suits most printers. Go up if parts do not slide in." />}
      <label className="check"><input type="checkbox" id="stamp" checked={plan.label} onChange={(e) => setPlan({ label: e.target.checked })} /><span>Engrave the piece code on the inside</span></label>
      {activeParts(useApp.getState().recipe).some((id) => cfg(useApp.getState().recipe, id).file?.from) && <><label className="check"><input type="checkbox" id="anchors" checked={plan.anchors !== false} onChange={(e) => setPlan({ anchors: e.target.checked })} /><span>Print strap anchors inside pieces from files</span></label><p className="note">Bridges for 25 and 40 mm webbing, where each piece hangs or closes. Off means loops you glue in yourself.</p></>}
      <h2>{busy ? 'Cutting' : `${pieces.length} pieces, ${joints} joints`}</h2>{error && <p className="alert"><Icon n="warn" />{error}</p>}
      {[...new Set(cuts.filter((c) => c.problem).map((c) => c.part))].map((q) => <p className="alert" key={q}><Icon n="warn" />{PARTS[q].label}: {cuts.find((c) => c.part === q)!.problem}</p>)}
      {nofit.length > 0 && <p className="alert"><Icon n="warn" />{nofit.map((q) => q.code).join(', ')} {nofit.length === 1 ? 'does' : 'do'} not fit your printer, even cut up. Send {nofit.length === 1 ? 'it' : 'them'} to a print shop.</p>}
      {p && <div className="piece"><b>{p.code}, {PARTS[p.part].label.toLowerCase()}</b><span>{p.size.map((x) => Math.round(x)).join(' × ')} mm on the bed</span>{seams.map((s) => <span key={s.a + s.b}>Joins {s.a === one ? s.b : s.a} with {s.joints} {s.joints === 1 ? 'joint' : 'joints'}</span>)}<button className="btn small" onClick={() => setOne(null)}>Show all</button></div>}
      {!busy && <ul className="codes">{cuts.map((c) => <li key={c.key}><span>{PARTS[c.part].label}{c.side === 'L' ? ', left' : c.side === 'R' ? ', right' : ''}</span>{c.pieces.map((q) => <button key={q.code} className={`tape ${q.fits ? '' : 'pin'}`} aria-pressed={one === q.code} onClick={() => setOne(one === q.code ? null : q.code)}>{q.code}</button>)}</li>)}</ul>}
    </>
  );
}

const SHOW: Record<MoveId, PoseId> = { elbow: 'drink', raise: 'reach', yaw: 'hero', nod: 'stand', hip: 'sit', knee: 'sit' };
const JOINT = { elbow: 'elbow', raise: 'shoulder', knee: 'knee', hip: 'hip', yaw: 'waist' } as const;
/** Holds every animated move against what the plates allow, so a video is not a promise the suit cannot keep. */
function Dances({ res, play }: { res: MoveResult[]; play: (id: string) => void }) {
  const body = useApp((s) => s.body()), rows = useMemo(() => { const rig = rigFor(body); return CLIPS.filter((c) => c.id !== 'idle').map((c) => { const n = needs(rig, c), worst = (Object.keys(JOINT) as (keyof typeof JOINT)[]).map((k) => { const r = res.find((q) => q.id === k); return { k, need: n[k], has: !r || r.reach >= r.max ? 999 : r.reach }; }).sort((a, b) => b.need - b.has - (a.need - a.has))[0]; return { c, worst, ok: worst.need <= worst.has + 2 }; }); }, [res, body]);
  return <><h2>Can you do the moves?</h2><ul className="dances">{rows.map(({ c, worst, ok }) => <li key={c.id}><button className="link" onClick={() => play(c.id)}>{c.name}</button><span className={ok ? 'fine' : 'bad'}>{ok ? 'Yes' : `${JOINT[worst.k]} stops at ${worst.has}°, needs ${worst.need}°`}</span></li>)}</ul></>;
}
function Move({ setPose, play }: { setPose: (p: PoseId) => void; play: (id: string) => void }) {
  const { recipe, edit, say } = useApp(), body = useApp((s) => s.body()), [res, setRes] = useState<MoveResult[] | null>(null), [err, setErr] = useState(''), [fixing, setFixing] = useState<MoveId | null>(null), sig = shapeOf(recipe), tick = useFiles((s) => s.tick);
  // Only closed shapes can touch each other. Calling a joint free because a piece was left out would be wrong.
  const { wait, holes } = useMemo(() => { const make = toMake(recipe, body); return { wait: make.length > 0, holes: activeParts(recipe).filter((id) => [cfg(recipe, id).file, cfg(recipe, id).fileR].some((f) => { const raw = f && !make.some((m) => m.f === f) ? getRaw(f.id) : undefined; return !!raw && raw.open > 0; })).map((id) => PARTS[id].label.toLowerCase()) }; }, [recipe, body, tick]);
  useEffect(() => { let on = true; if (wait) { setRes(null); return; } const t = setTimeout(() => { setErr(''); const j = ask({ t: 'motion', body, recipe: drawn(rigFor(body), recipe) }); j.done.then((l) => { const r = l[0]; if (on && r && 'motion' in r) setRes(r.motion); }, (e: Error) => on && setErr(e.message)); }, 300); return () => { on = false; clearTimeout(t); }; }, [sig, body, wait]);
  const fix = async (id: MoveId) => { setFixing(id); try { const r = (await ask({ t: 'fix', body, recipe: drawn(rigFor(body), recipe), move: id }).done)[0]; if (r && 'motion' in r && r.recipe) { const files = r.recipe.parts; edit(() => ({ ...r.recipe!, parts: Object.fromEntries(Object.entries(files).map(([k, c]) => [k, { ...c!, file: recipe.parts[k as PartId]?.file, fileR: recipe.parts[k as PartId]?.fileR }])) as Recipe['parts'] })); setRes(r.motion); say(r.solved ? 'Trimmed. You can undo this.' : 'Better, but not all the way. Try straighter edges or less volume too.'); } } catch (e) { setErr((e as Error).message); } setFixing(null); };
  return (
    <>
      <h2>Can you live in it?</h2><p className="note">Each joint is bent until two plates touch. Skin, foam and strap slack are not simulated, so see it as the best case and test with a printed piece.</p>
      <Shapes />{wait && <p className="note">The joints are tested with the print shapes. You can pose and play the moves without them.</p>}
      {holes.length > 0 && <p className="alert"><Icon n="warn" />Not tested, because the file has holes: {holes.join(', ')}.</p>}
      {!wait && !res && !err && <Busy>Bending the joints</Busy>}{err && <p className="alert"><Icon n="warn" />{err}</p>}
      {res && <ul className="moves">{MOVES.map((m) => { const r = res.find((q) => q.id === m.id)!; return <li key={m.id} className={r.ok ? '' : 'bad'}><div className="move-top"><button className="link" onClick={() => setPose(SHOW[m.id])}>{m.label}</button><b>{r.skipped ? 'Not tested' : r.reach >= r.max ? `${r.max}°, free` : `${r.reach}°`}</b></div><div className="arc"><span style={{ width: `${(r.reach / r.max) * 100}%` }} /><i style={{ left: `${(r.need / r.max) * 100}%` }} title={`${r.need}° needed`} /></div><p>{r.skipped ? `Without a closed shape there is nothing to test: ${r.skipped.map((p) => PARTS[p].label.toLowerCase()).join(', ')}.` : r.ok ? `${m.act}.` : m.short} {r.hits && `${PARTS[r.hits[0]].label} meets ${PARTS[r.hits[1]].label.toLowerCase()}.`}</p>{!r.ok && !r.skipped && <button className="btn small" disabled={!!fixing} onClick={() => void fix(m.id)}>{fixing === m.id ? 'Trimming' : m.tip}</button>}</li>; })}</ul>}
      <p className="note">The mark on each bar is what you need for daily things.</p>
      {res && <Dances res={res} play={play} />}
    </>
  );
}
