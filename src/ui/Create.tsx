import { useEffect, useMemo, useRef, useState } from 'react';
import { SAMPLES } from '../data/community';
import { rigFor } from '../engine/body';
import { bodyKey, getRaw, missing, prepare, type Raw, turnBy, TURNS } from '../engine/import';
import { activeParts, buildPart, PARTS, reportOf } from '../engine/parts';
import { cfg, type FileRef, isOn, PART_IDS, type PartId } from '../engine/recipe';
import { isLump, TUBE } from '../engine/wear';
import { keepRaw, seat, sortOut, takeFile, useFiles } from '../files';
import { skinOf } from '../engine/skins';
import { addPics } from '../sculpt/board';
import { adjust, bare, carve, type From, halve, seatLump, sourceOf } from '../sculpt/carve';
import { Shapes } from './Shapes';
import { tall, useApp } from '../store';
import type { Stage } from '../three/stage';
import { shapeOf, StageView } from '../three/StageView';
import { Prompt } from './Ai';
import { Busy, Check, Dialog, Icon, Rule, Seg } from './bits';
import { Moves } from './Moves';
import { openFigure } from './Figure';
import { isFigure } from './figurefile';
import { unpack } from './pack';
import { go } from './route';

const PIC = import.meta.glob('../assets/create/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const pic = (n: string) => Object.entries(PIC).find(([k]) => k.endsWith(`/${n}.jpg`))?.[1];

/** Takes a pile of files, seats what it recognises and reports the rest. */
export function useAdd() {
  const app = useApp(), body = useApp((s) => s.body()), [busy, setBusy] = useState(''), [errs, setErrs] = useState<string[]>([]), [lost, setLost] = useState<Raw[]>([]);
  const add = async (files: File[], fresh: boolean) => {
    const got: Raw[] = [], bad: string[] = []; setErrs([]);
    for (const f of files) { setBusy(`Reading ${f.name}`); await new Promise((r) => setTimeout(r, 20)); try { got.push(await takeFile(f)); } catch (e) { bad.push((e as Error).message); } }
    setBusy(got.length ? 'Fitting the pieces to your body' : ''); await new Promise((r) => setTimeout(r, 20)); place(got, fresh); setErrs(bad); setBusy('');
  };
  const place = (got: Raw[], fresh: boolean) => { if (!got.length) return; const base = fresh ? bare() : useApp.getState().recipe, s = sortOut(got, body, base); if (fresh) app.open(s.recipe); else app.edit(() => s.recipe); setLost((l) => [...l.filter((q) => !got.includes(q)), ...s.lost]); };
  return { add, place, busy, errs, setErrs, lost, setLost };
}

const example = (): Raw[] => { // armour of our own, exported lying down and made for somebody of 174 cm
  const d = SAMPLES.find((x) => x.id === 'night-ferry')!;
  return (['helm', 'chest', 'back', 'forearm', 'shin'] as PartId[]).map((id, n) => { const s = buildPart(rigFor(d.body), d.recipe, id, 6), R = TURNS[(5 + n * 7) % 24], t: number[] = []; for (const v of s.idx) { const p = [0, 1, 2].map((e) => s.pos[v * 3 + e]); for (let r = 0; r < 3; r++) t.push(R[r * 3] * p[0] + R[r * 3 + 1] * p[1] + R[r * 3 + 2] * p[2]); } return prepare(`e0${n}`.padEnd(32, '0'), `Example ${PARTS[id].label.toLowerCase()}${PARTS[id].lr ? ' left' : ''}.stl`, t, null); });
};

function Drop({ onFiles, children }: { onFiles: (f: File[]) => void; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  return <label className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); onFiles([...e.dataTransfer.files]); }}><Icon n="upload" s={32} />{children}<input type="file" multiple accept=".zip,.glb,.gltf,.fbx,.dae,.stl,.obj,.3mf,.ply,.blend,.png,.jpg,.jpeg,.tga,.mtl,.bin" onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = ''; }} /></label>;
}

export function Create() {
  const app = useApp(), blank = () => { app.open({ ...bare(), name: 'My design', parts: {} }); go('studio-draw'); };
  const R: [string, string, string, string, () => void][] = [
    ['files', 'Bring a 3D model', 'The best result for a character you know. A zip from a model site works as it is: the character is taken apart into pieces that fit you, hollow and with joints.', 'Add files', () => go('create-files')],
    ['draw', 'Draw your own plates', 'Start with smooth armour that already fits. Draw panels, holes and logos on a flat pattern, or trace a picture. The suit changes while you draw.', 'Start with blank plates', blank],
    ['remix', 'Change a finished suit', 'Pick one from the community, swap the style of any piece, recolour it, age it and add your own shapes on top.', 'Pick a suit', () => { go('discover'); setTimeout(() => document.getElementById('suits')?.scrollIntoView(), 120); }],
  ];
  return (
    <div className="create">
      <section className="wrap"><h1>Make your own</h1>
        <div className="ai-row"><div><h2>From pictures of a character</h2><p>A 3D generator makes a real model of them, with depth, scars and worn metal. Suitwright puts it on your body, makes it hollow and cuts it for your printer. A character sheet with front and back works best. One picture works too, with a guessed back.</p><div className="row"><label className="btn main big"><Icon n="pic" />Add pictures<input type="file" hidden multiple accept="image/*" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) { go('create-sculpt'); void addPics(l); } }} /></label><button className="btn" onClick={() => go('create-sculpt')}>See an example first</button></div></div><div className="ai-pic">{pic('sculpt') && <img src={pic('sculpt')} alt="A sculpted helmet, shoulder and forearm on a body" />}</div></div>
        <div className="ai-row"><div><h2>New armour from words</h2><p>AI lays out every plate, draws the details and picks the colours while you watch. The result is clean plate armour of its own, not a copy of a character.</p><Prompt onStart={() => go('create-ai')} /></div><div className="ai-pic">{pic('ai') && <img src={pic('ai')} alt="Example suit for the words lighthouse keeper in a storm" />}</div></div>
        <h2 className="or">Or build it yourself</h2><p className="lead">These mix: a helmet from a file, your own chest plate and shins from the community can be one suit.</p>
        <div className="routes">{R.map(([id, h, t, a, f]) => <article key={id}><div className="route-pic">{pic(id) && <img src={pic(id)} alt="" />}</div><h2>{h}</h2><p>{t}</p><button className="btn" onClick={f}>{a}</button></article>)}</div></section>
      <Known />
    </div>
  );
}

const OFFICIAL: [string, string, string][] = [
  ['Horizon, Aloy and others', 'Guerrilla publishes cosplay guides with every part of the outfit from several sides.', 'https://www.guerrilla-games.com/read/brand-new-cosplay-guides-for-two-of-aloys-new-outfits-in-horizon-forbidden-west'],
  ['DOOM Slayer', 'Bethesda has a reference guide for the DOOM Eternal suit in the Slayers Club.', 'https://slayersclub.bethesda.net/en-US/article/doom-slayer-cosplay-guide'],
  ['Mandalorians', 'The Mandalorian Mercs costume club lists what a kit needs. Members design their own armour.', 'https://sites.google.com/view/joinmpcc/costume-requirements'],
  ['Darksiders', 'The Darksiders Legion is the community site for cosplay of the Horsemen.', 'https://darksiders.com/the-legion/'],
];
function Known() {
  const S: [string, string][] = [
    ['Find the official reference', 'Many studios publish a cosplay guide with colours, materials and close-ups. Search for the name of the game with "cosplay guide" before you trust a screenshot.'],
    ['Get the hard parts as files', 'Look on model sites for armour someone made to be worn, or commission a modeller. Check what the licence allows: often printing for yourself is fine and selling is not.'],
    ['Drop them in here', 'Every piece is turned the right way up and bent to your measurements. Walls keep their thickness. Then you paint the areas, choose joints and print.'],
    ['Fill the gaps yourself', 'Missing a belt or knees? Draw them in the studio, with the guide next to your suit as a picture. Leather, fur and cloth are sewn, so make a list of those too.'],
  ];
  return (
    <section className="known"><div className="wrap">
      <h2>Going as a character you know?</h2><p className="lead">Suitwright does not come with characters from games or films. Those designs belong to the people who made them. It does the part that is hard even when you have the files: making them fit you.</p>
      <ol className="path">{S.map(([h, t]) => <li key={h}><h3>{h}</h3><p>{t}</p></li>)}</ol>
      <h3>Where the makers themselves help</h3><ul className="official">{OFFICIAL.map(([n, t, u]) => <li key={n}><a href={u} target="_blank" rel="noreferrer">{n}</a><span>{t}</span></li>)}</ul>
      <p className="note">When you share such a suit, only how it fits is shared: which file, how it sits, colours and joints. Someone who has the same file gets your setup in one click. The file itself never leaves your device.</p>
    </div></section>
  );
}

export function Files() {
  const app = useApp(), { recipe, units } = app, body = useApp((s) => s.body()), { add, place, busy, errs, setErrs, lost, setLost } = useAdd(), [sel, setSel] = useState<PartId | null>(null), [paint, setPaint] = useState<number | null>(null), [ask, setAsk] = useState<File[] | null>(null), stage = useRef<Stage | null>(null), tick = useFiles((s) => s.tick);
  const mine = PART_IDS.filter((p) => cfg(recipe, p).file), gone = useMemo(() => missing(recipe), [recipe, tick]);
  const drop = async (all: File[]) => { if (!all.length) return; let f = all; try { const { packs, rest } = await unpack(all); if (packs.length) return void openFigure(packs[0]); f = rest; } catch (e) { setErrs([(e as Error).message]); return; } if (!f.length) return; if (f.length === 1 && (await isFigure(f[0]))) return void openFigure(f[0]); if (mine.length || !activeParts(recipe).length) void add(f, false); else setAsk(f); };
  const face = (h: { key: string; tri: number } | null) => {
    if (!h) return; const right = h.key.endsWith('R'), id = PART_IDS.find((p) => h.key === p || h.key === p + 'L' || h.key === p + 'R')!, c = cfg(recipe, id), slot = right && c.fileR ? 'fileR' : 'file', f = c[slot], raw = f && getRaw(f.id);
    if (!f || !raw || paint === null) { setSel(id); return; }
    app.part(id, { [slot]: { ...f, areas: { ...f.areas, [raw.area[h.tri]]: paint } } });
  };
  return (
    <section className="split">
      <StageView ref={stage} body={body} recipe={recipe} selected={paint === null ? sel : null} onFace={face} pose="stand" label="Your files on your body" focus={null}>
        {paint !== null && <div className="how-to"><b>Painting</b> Click an area on a piece you brought.</div>}
        <div className="stage-bar"><Moves stage={stage} name={recipe.name} /></div>
      </StageView>
      <div className="panel">
        <a className="link" href="#create">All ways to create</a><h1 className="panel-h1">Your model files</h1>
        <p className="by">Fitted to {body.name === 'Me' ? 'you' : body.name}, {tall(body.m.height, units)}. <a href="#body">Change body</a></p>
        <Drop onFiles={(f) => void drop(f)}><b>Add a zip, GLB, FBX, STL, OBJ or 3MF</b><span>A whole character, or single pieces with names like "left forearm". A zip from a model site works as it is.</span></Drop>
        {busy && <Busy>{busy}</Busy>}{errs.map((e) => <p className="alert" key={e}><Icon n="warn" />{e}</p>)}
        {!mine.length && !busy && <p className="note">No files at hand? <button className="link" onClick={() => { const l = example(); l.forEach(keepRaw); place(l, true); }}>Try it with five example files</button>, made for someone of 174 cm.</p>}
        {gone.length > 0 && <div className="alert soft"><Icon n="warn" /><div>This suit uses {gone.length === 1 ? 'a file' : `${gone.length} files`} you do not have on this device. Get your own copy and drop it here, the fit is already set.<ul className="gone">{gone.map((f) => <li key={f.id}>{f.name}{f.url && <>, <a href={f.url} target="_blank" rel="noreferrer">where to get it</a></>}</li>)}</ul></div></div>}
        {lost.length > 0 && <div className="lost"><h2>Which piece is this?</h2>{lost.map((r) => <div key={r.id} className="row"><b>{r.name}</b><select aria-label={`Piece for ${r.name}`} defaultValue="" onChange={(e) => { const [id, side] = e.target.value.split(':') as [PartId, string]; app.part(id, { on: true, ...(side === 'R' && cfg(recipe, id).file ? { fileR: seat(r, body, recipe, id, true) } : { file: seat(r, body, recipe, id, side === 'R') }) }); setLost(lost.filter((x) => x !== r)); setSel(id); }}><option value="" disabled>Choose</option>{PART_IDS.flatMap((p) => (PARTS[p].lr ? [[`${p}:L`, `${PARTS[p].label}, left`], [`${p}:R`, `${PARTS[p].label}, right`]] : [[p, PARTS[p].label]])).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select><button className="btn small" onClick={() => { setLost(lost.filter((x) => x !== r)); void openFigure(r); }}>It is a whole figure</button><button className="icon" aria-label={`Leave out ${r.name}`} onClick={() => setLost(lost.filter((x) => x !== r))}><Icon n="close" s={18} /></button></div>)}</div>}
        {mine.length > 0 && <>
          <h2>Pieces</h2><ul className="filelist">{mine.map((id) => <Piece key={id} id={id} open={sel === id} toggle={() => { setPaint(null); setSel(sel === id ? null : id); }} />)}</ul>
          <Shapes />
          {mine.some((p) => !cfg(recipe, p).file?.from?.look) && <><h2>Paint areas</h2><p className="note">A file has one colour until you say otherwise. Pick a paint, then click areas on the suit.</p>
          <div className="paints">{(['primary', 'secondary', 'trim', 'glow'] as const).map((z, i) => <button key={z} aria-pressed={paint === i} onClick={() => setPaint(paint === i ? null : i)}><i style={{ background: recipe.colors[z] }} />{['Plates', 'Panels', 'Edges', 'Lights'][i]}</button>)}</div>
          <p className="note">Change the colours themselves under <a href="#studio-colour">Colour</a>.</p></>}
          <Fill />
          <div className="row"><button className="btn main" onClick={() => go('studio-cut')}><Icon n="studio" />Cut and join them</button><button className="btn" onClick={() => go('studio-draw')}>Draw missing pieces</button></div></>}
      </div>
      {ask && <Dialog title="Where should these go?" onClose={() => setAsk(null)}><p>You have {recipe.name} open.</p><div className="row"><button className="btn main" onClick={() => { const f = ask; setAsk(null); void add(f, true); }}>Start a new suit</button><button className="btn" onClick={() => { const f = ask; setAsk(null); void add(f, false); }}>Swap pieces of {recipe.name}</button></div></Dialog>}
    </section>
  );
}

function Fill() {
  const { recipe, edit } = useApp(), off = PART_IDS.filter((p) => p !== 'crest' && p !== 'visor' && !isOn(recipe, p));
  if (!off.length) return null;
  return <details className="fill"><summary>Add plates for what is missing</summary><p className="note">Suitwright makes these, so you can restyle them or draw on them.</p><div className="chipset">{off.map((p) => <button key={p} className="btn small" onClick={() => edit((r) => ({ ...r, parts: { ...r.parts, [p]: { ...cfg(r, p), on: true } } }))}><Icon n="plus" s={16} />{PARTS[p].label}</button>)}</div></details>;
}

function Piece({ id, open, toggle }: { id: PartId; open: boolean; toggle: () => void }) {
  const { recipe, part, units } = useApp(), body = useApp((s) => s.body()), tick = useFiles((s) => s.tick), c = cfg(recipe, id), f = c.file!, raw = getRaw(f.id), d = PARTS[id], [side, setSide] = useState<'file' | 'fileR'>('file'), g = (side === 'fileR' && c.fileR) || f;
  const rep = useMemo(() => { if (!raw) return null; try { return reportOf(buildPart(rigFor(body), recipe, id, 8)) ?? null; } catch { return null; } }, [body, shapeOf(recipe), tick]);
  const up = (p: Partial<FileRef>, tag?: string) => part(id, { [side === 'fileR' && c.fileR ? 'fileR' : 'file']: { ...g, ...p } }, tag && tag + id), nudge = (k: number, v: number) => { const pos = [...g.pos] as FileRef['pos']; pos[k] = v; up({ pos }, 'pos' + k); };
  const state = !raw ? 'File missing' : rep && isFinite(rep.min) ? (rep.min < 1 ? 'Touches your skin' : rep.min < 3.5 ? 'Snug' : rep.mid > recipe.pad + 14 ? 'Roomy' : 'Fits') : 'In place', bad = !raw || (rep && rep.min < 1);
  const thin = rep && rep.thin < 1.6 && !g.from?.look;
  const solid = useMemo(() => !!raw && !g.from && raw.open === 0 && isLump(raw), [raw, g.from]);
  return (
    <li className={open ? 'open' : ''}>
      <button className="pname" aria-expanded={open} onClick={toggle}><b>{d.label}{d.lr ? (c.fileR ? ', left and right' : c.one ? `, ${c.one === 'L' ? 'left' : 'right'} only` : ', mirrored pair') : ''}</b><span>{f.name}</span></button>
      <span className={`fitstate ${bad ? 'bad' : ''}`}>{state}</span>
      {open && <div className="tune">
        {d.lr && !c.fileR && <Seg label="Worn on" value={c.one ?? 'both'} options={{ both: 'Both sides', L: 'Left only', R: 'Right only' }} onChange={(v) => part(id, { one: v === 'both' ? undefined : v as 'L' | 'R' })} />}
        {c.fileR && <Seg label="Side" value={side} options={{ file: 'Left', fileR: 'Right' }} onChange={setSide} />}
        {rep && isFinite(rep.min) && <p className="note">Closest to your skin {Math.max(0, rep.min).toFixed(0)} mm, usually {rep.mid.toFixed(0)} mm. {g.from?.look && g.id === g.from.id ? '' : `Walls ${rep.wall.toFixed(1)} mm. `}{rep.size.map((x) => Math.round(x / 10)).join(' × ')} cm.</p>}
        {solid && raw && <Hollow id={id} raw={raw} right={side === 'fileR'} f={g} />}
        {raw?.rgb && <Check on={!!g.own} onChange={(v) => up({ own: v || undefined })}>Show the colours of the file</Check>}
        {thin && <p className="alert"><Icon n="warn" />Some walls are only {rep!.thin.toFixed(1)} mm thick. Print with more walls or thicken the file.</p>}
        {raw && raw.open > 0 && !g.from?.look && <p className="alert"><Icon n="warn" />This file has holes in its surface. It shows and prints, but cannot be cut or joined until you repair it.</p>}
        {g.from?.look ? <Original id={id} f={g} right={side === 'fileR'} /> : g.from ? <Carved key={g.from.id + side} id={id} f={g} right={side === 'fileR'} /> : <><div className="turns"><span>Turn it</span>{(['x', 'y', 'z'] as const).map((a) => <button key={a} className="btn small" onClick={() => up({ rot: turnBy(g.rot, a) })}><Icon n="turn" s={18} />{{ x: 'Forward', y: 'Around', z: 'Sideways' }[a]}</button>)}<button className="btn small" onClick={() => up({ flip: !g.flip })}>Mirror</button></div>
        <Rule label="Follow my body" min={0} max={100} value={Math.round(g.follow * 100)} show={`${Math.round(g.follow * 100)}%`} onChange={(v) => up({ follow: v / 100 }, 'follow')} note="0% leaves the file as it is." />
        <Rule label="Made for someone of" min={1400} max={2100} step={10} value={g.madeFor} show={tall(g.madeFor, units)} onChange={(madeFor) => up({ madeFor }, 'made')} note="Decides the length. Look for it on the page where you got the file." />
        <Rule label="Size of the file" min={60} max={160} value={Math.round(g.size * 100)} show={`${Math.round(g.size * 100)}%`} onChange={(v) => up({ size: v / 100 }, 'size')} />
        <Rule label="Higher or lower" min={-120} max={120} value={g.pos[1]} show={`${g.pos[1]} mm`} onChange={(v) => nudge(1, v)} /><Rule label="Forward or back" min={-80} max={80} value={g.pos[2]} show={`${g.pos[2]} mm`} onChange={(v) => nudge(2, v)} />{d.lr && <Rule label="In or out" min={-80} max={80} value={g.pos[0]} show={`${g.pos[0]} mm`} onChange={(v) => nudge(0, v)} />}</>}
        <label className="field">Page where others can get this file<input id={`url-${id}`} type="url" placeholder="https://" defaultValue={g.url ?? ''} onBlur={(e) => { const v = e.target.value.trim(); up({ url: /^https:\/\/\S+$/.test(v) ? v : undefined }); }} /></label>
        <div className="row">{d.lr && !c.fileR && <label className="btn small">Add a separate right piece<input type="file" hidden accept=".stl,.obj,.3mf,.ply,.glb,.gltf" onChange={async (e) => { const q = e.target.files?.[0]; if (q) try { const r = await takeFile(q); part(id, { fileR: seat(r, body, recipe, id, true), one: undefined }); } catch (x) { useApp.getState().say((x as Error).message); } }} /></label>}{raw && !g.from && <button className="btn small" onClick={() => up(seat(raw, body, recipe, id, side === 'fileR'))}>Seat it again</button>}<button className="btn small" onClick={() => part(id, { file: undefined, fileR: undefined, one: undefined })}>Use a Suitwright plate</button><button className="btn small" onClick={() => part(id, { file: undefined, fileR: undefined, on: false })}><Icon n="trash" s={16} />Remove</button></div>
        {!g.from && <Check on={g.follow > 0} onChange={(v) => up({ follow: v ? 1 : 0 })}>Bend this piece to my body</Check>}
      </div>}
    </li>
  );
}

/** A file that is solid inside, such as a statue or the result of a 3D generator. */
function Hollow({ id, raw, right, f }: { id: PartId; raw: Raw; right: boolean; f: FileRef }) {
  const body = useApp((s) => s.body()), recipe = useApp((s) => s.recipe), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async () => { setBusy(true); setErr(''); try { await carve(id, { ...seatLump(raw, body, recipe, id, right, false), rot: f.rot }, { grow: true, right: right && !!cfg(recipe, id).fileR, was: f }); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  return <div className="alert soft"><Icon n="cube" /><div><p>This file is solid inside, so you cannot get into it yet. Turn it the right way up first if needed.</p>{busy ? <Busy>Carving it to your body</Busy> : <button className="btn small main" onClick={() => void go()}>Hollow it out to fit me</button>}{err && <p>{err}</p>}</div></div>;
}

/** A sculpt has painted or sunken eyes. These are real holes, at the height of your own. */
function Eyes({ d, set }: { d: From; set: (o: Partial<From>) => void }) {
  const e = d.eyes, up = (o: Partial<NonNullable<From['eyes']>>) => set({ eyes: { ...e!, ...o } });
  return <div className="eyes"><Check on={!!e} onChange={(v) => set({ eyes: v ? { two: true, y: 0, h: 22, w: 46 } : undefined })}>Cut openings to see through</Check>
    {!e ? <p className="note">Without them you cannot see out of this helmet.</p> : <><Seg label="Shape of the openings" value={e.two ? 'two' : 'one'} options={{ two: 'Two eyes', one: 'One slit' }} onChange={(v) => up(v === 'two' ? { two: true, w: 46 } : { two: false, w: 110 })} />
      <Rule label="Above or below your eyes" min={-40} max={40} value={e.y} show={`${e.y} mm`} onChange={(y) => up({ y })} /><Rule label="Height of the opening" min={8} max={60} value={e.h} show={`${e.h} mm`} onChange={(h) => up({ h })} /><Rule label="Width" min={20} max={e.two ? 62 : 160} value={e.w} show={`${e.w} mm`} onChange={(w) => up({ w })} /></>}</div>;
}

/** A piece of a character, shown as its maker made it. Every slider shows its effect at once. */
function Original({ id, f, right }: { id: PartId; f: FileRef; right: boolean }) {
  const pad = useApp((s) => s.recipe.pad), d = f.from!, set = (o: Partial<From>) => adjust(id, right ? 'fileR' : 'file', o), move = (k: number, v: number) => { const pos = [...d.pos] as From['pos']; pos[k] = v; set({ pos }); };
  if (!skinOf(f)) return <p className="note">The model this came from is not on this device.</p>;
  return <>
    <Rule label="Size" min={60} max={150} value={Math.round(d.size * 100)} show={`${Math.round(d.size * 100)}%`} onChange={(v) => set({ size: v / 100 })} />
    <Rule label="Higher or lower" min={-120} max={120} value={d.pos[1]} show={`${d.pos[1]} mm`} onChange={(v) => move(1, v)} /><Rule label="Forward or back" min={-80} max={80} value={d.pos[2]} show={`${d.pos[2]} mm`} onChange={(v) => move(2, v)} />{PARTS[id].lr && <Rule label="In or out" min={-80} max={80} value={d.pos[0]} show={`${d.pos[0]} mm`} onChange={(v) => move(0, v)} />}
    <div className="turns"><span>Turn it</span>{(['x', 'y', 'z'] as const).map((a) => <button key={a} className="btn small" onClick={() => set({ rot: turnBy(d.rot, a) })}><Icon n="turn" s={18} />{{ x: 'Forward', y: 'Around', z: 'Sideways' }[a]}</button>)}</div>
    <h3>For the print</h3>
    <Rule label="Room inside" min={0} max={40} value={Math.max(0, Math.round(pad + d.room))} show={`${Math.max(0, Math.round(pad + d.room))} mm`} onChange={(v) => set({ room: v - pad })} note="Between you and the plate, for padding and clothes." />
    <Rule label="Wall" min={2.4} max={10} step={0.2} major={1} value={d.wall} show={`${d.wall.toFixed(1)} mm`} onChange={(wall) => set({ wall })} note="3 mm prints as walls only and is stiff. Thicker mostly adds weight." /><Rule label="Relief from the pictures" min={0} max={200} step={5} major={50} value={Math.round((d.relief ?? 0.85) * 100)} show={`${Math.round((d.relief ?? 0.85) * 100)}%`} onChange={(v) => set({ relief: v / 100 })} note="Scratches, seams and hammer marks that are only painted on the model become real height in the print." />{id === 'helm' && <Eyes d={d} set={set} />}
    {TUBE[id] && id !== 'chest' && id !== 'back' && <><Check on={!!d.halves} onChange={(v) => halve(id, right ? 'fileR' : 'file', v)}>Cut it into a front and a back half</Check><p className="note">{id === 'helm' ? 'For a helmet that closes under your chin.' : 'For a piece that is too narrow at the end for your hand or foot.'} Hold the halves with magnets or straps, not glue.</p></>}
  </>;
}

/** Settings of a carved piece. It is carved again shortly after the last change. */
function Carved({ id, f, right }: { id: PartId; f: FileRef; right: boolean }) {
  const body = useApp((s) => s.body()), pad = useApp((s) => s.recipe.pad), { from } = f, [d, setD] = useState<From>(from!), [state, setState] = useState<'' | 'wait' | 'busy'>(''), [err, setErr] = useState(''), [info, setInfo] = useState<{ grams: number; pokes: boolean } | null>(null), late = useRef(0), turn = useRef(0), have = !!sourceOf(f), stale = from!.body !== bodyKey(rigFor(body));
  useEffect(() => () => { clearTimeout(late.current); }, []);
  const run = async (q: From, grow = false) => { const n = ++turn.current; setState('busy'); setErr(''); try { const r = await carve(id, q, { grow, right }); if (n === turn.current) setInfo(r); } catch (e) { if (n === turn.current) setErr((e as Error).message); } if (n === turn.current) setState(''); };
  const set = (o: Partial<From>) => { const q = { ...d, ...o }; setD(q); setState('wait'); clearTimeout(late.current); late.current = window.setTimeout(() => void run(q), 650); }, move = (k: number, v: number) => { const pos = [...d.pos] as From['pos']; pos[k] = v; set({ pos }); }, base = useRef(from!);
  useEffect(() => { if (!state) setD(from!); }, [from]);
  if (!have) return <p className="note">The sculpt this was carved from is not on this device, so its size cannot change. It still bends to your body.</p>;
  const mm = (k: number) => Math.round(d.pos[k] - base.current.pos[k]);
  return <>
    {stale && !state && <div className="alert soft"><Icon n="body" /><div><p>Carved for other measurements.</p><button className="btn small main" onClick={() => void run(d, true)}>Carve it for this body</button></div></div>}
    <Rule label="Size" min={70} max={150} value={Math.round((d.size / base.current.size) * 100)} show={`${Math.round((d.size / base.current.size) * 100)}%`} onChange={(v) => set({ size: (base.current.size * v) / 100 })} />
    <Rule label="Higher or lower" min={-80} max={80} value={mm(1)} show={`${mm(1)} mm`} onChange={(v) => move(1, base.current.pos[1] + v)} /><Rule label="Forward or back" min={-80} max={80} value={mm(2)} show={`${mm(2)} mm`} onChange={(v) => move(2, base.current.pos[2] + v)} />{PARTS[id].lr && <Rule label="In or out" min={-60} max={60} value={mm(0)} show={`${mm(0)} mm`} onChange={(v) => move(0, base.current.pos[0] + v)} />}
    <Rule label="Room inside" min={0} max={40} value={Math.max(0, Math.round(pad + d.room))} show={`${Math.max(0, Math.round(pad + d.room))} mm`} onChange={(v) => set({ room: v - pad })} note="Between you and the plate, for padding and clothes." />
    <Rule label="Wall" min={3} max={14} value={d.wall} show={`${d.wall} mm`} onChange={(wall) => set({ wall })} note="Deep dents keep at least this much behind them." />
    {id === 'helm' && <Eyes d={d} set={set} />}
    <div className="turns"><span>Turn it</span>{(['x', 'y', 'z'] as const).map((a) => <button key={a} className="btn small" onClick={() => set({ rot: turnBy(d.rot, a) })}><Icon n="turn" s={18} />{{ x: 'Forward', y: 'Around', z: 'Sideways' }[a]}</button>)}<button className="btn small" onClick={() => set({ flip: !d.flip })}>Mirror</button></div>
    {state && <Busy>{state === 'wait' ? 'Carving in a moment' : 'Carving it to your body'}</Busy>}{err && <p className="alert"><Icon n="warn" />{err}</p>}
    {info && !state && <p className="note">{info.grams} g if printed solid.{info.pokes ? ' Your body pokes through somewhere. Make it larger or move it.' : ''}</p>}
  </>;
}
