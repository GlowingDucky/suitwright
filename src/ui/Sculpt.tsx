import { useEffect, useRef, useState } from 'react';
import { addCut, addPics, type Cut, crop, engineOf, forget, receive, redraw, relink, cutsOf, drawViews, dropCut, dropPic, type Fig, figShot, find, type Job, jobOf, land, look, pieceWords, sculpt, sculptWhole, setCut, setFig, setShot, stopFind, swapSides, takeSheet, tryExample, useBoard, useCrops, type View, VIEWS } from '../sculpt/board';
import { ADDRESS, NAME, REDRAW } from '../sculpt/fal';
import { viewsPrompt } from '../sculpt/prompt';
import { AI_PIECES } from '../ai/lines';
import { PARTS } from '../engine/parts';
import { cfg, type PartId } from '../engine/recipe';
import { useFiles } from '../files';
import { useApp } from '../store';
import type { Stage } from '../three/stage';
import { StageView } from '../three/StageView';
import { Busy, Check, copy, Icon, saveFile, Seg } from './bits';
import { Moves } from './Moves';
import { openFigure } from './Figure';
import { go } from './route';

const SIDE: Record<View, string> = { front: 'Front', left: 'Their left', back: 'Back', right: 'Their right' };
const euro = (n: number) => `about $${n.toFixed(2)}`;
const pct = (c: Cut) => ({ left: `${c.box[0] * 100}%`, top: `${c.box[1] * 100}%`, width: `${c.box[2] * 100}%`, height: `${c.box[3] * 100}%` });

export function Sculpt() {
  const b = useBoard(), app = useApp(), body = useApp((s) => s.body()), tick = useFiles((s) => s.tick), stage = useRef<Stage | null>(null), parts = AI_PIECES.filter((p) => b.cuts.some((c) => c.part === p) || b.jobs[p]) as PartId[], here = app.draftId === b.draft && b.draft !== '', made = here ? AI_PIECES.filter((p) => cfg(app.recipe, p).file?.from) : [];
  useEffect(look, []);
  const arrived = made.join(), was = useRef(arrived); useEffect(() => { if (arrived.length > was.current.length) stage.current?.suitUp(made.find((p) => !was.current.includes(p))); was.current = arrived; }, [arrived]);
  return (
    <section className="wrap sculpt">
      <a className="link" href="#create">All ways to create</a><h1>Sculpt it from pictures</h1>
      <p className="lead">A 3D generator makes a real model of your pictures, with depth. Suitwright puts it on your body, makes it hollow, cuts it and adds the joints. Is your character on a model site as a 3D file? Then <a href="#create-files">bring that file</a>, it is usually sharper than a sculpt from pictures.</p>
      <div className="sculpt-grid">
        <div>
          <h2>1. Pictures from every side you have</h2>
          <p className="note">Front, back, both sides, close-ups. Sharp and evenly lit works best. Use pictures you made or may use. A design by someone else stays theirs, also as a sculpt, so ask before you share or sell it.</p>
          <Board />
          {b.pics.length > 0 && <div className="row">{b.ai && b.ai.pictures && (b.finding ? <><Busy>Looking for separate pieces</Busy><button className="btn small" onClick={stopFind}>Stop</button></> : <button className={`btn ${b.cuts.length ? '' : 'main'}`} onClick={() => void find()}><Icon n="spark" />Find the pieces for me</button>)}<span className="note">{b.cuts.length ? 'Drag a box or its corners to correct it.' : 'Or drag a box around a piece yourself.'}</span></div>}
          {b.error && <p className="alert"><Icon n="warn" />{b.error}</p>}
          {b.sew.length > 0 && <><h3>Not for the printer</h3><p className="note">To sew or buy: {b.sew.join(', ')}.</p></>}
        </div>
        <div>
          <Ready />{b.figs.length > 0 && <Whole />}
          <h2>{b.figs.length > 0 ? 'Or only the pieces you want' : '2. Only the pieces you want'}</h2>
          {!parts.length && <><p className="note">Every box becomes a piece here. A helmet alone is fine. Several boxes for the same piece count as different sides of it.</p>
            {b.trying ? <Busy>{b.trying}</Busy> : !made.length && <div className="tryit"><p>No pictures at hand? See what happens after the sculpting, with three sculpts we made ourselves.</p><button className="btn" onClick={() => void tryExample()}>Try the example</button></div>}</>}
          {b.shop && parts.length > 0 && <div className="maker"><Seg label="Sculpted by" value={b.engine} options={Object.entries(b.shop.engines).map(([k, e]) => [k, e.name] as [string, string])} onChange={(engine) => useBoard.setState({ engine })} /><Check on={b.fine} onChange={(fine) => useBoard.setState({ fine })}>Finest colours too, {euro(b.shop.engines[b.engine].fine)} a piece instead of {euro(b.shop.engines[b.engine].price)}. The shape is as fine either way.</Check></div>}
          <ul className="jobs">{parts.map((p) => <Card key={p} p={p} next={p === parts.find((q) => !b.jobs[q]?.done)} />)}</ul>
        </div>
      </div>
      {made.length > 0 && <div className="sculpt-body"><StageView ref={stage} key={tick ? 'on' : 'off'} body={body} recipe={app.recipe} alive label="Your sculpted pieces on your body" focus={made.length === 1 ? made[0] : null}><div className="stage-bar"><Moves stage={stage} name={app.recipe.name} /></div></StageView>
        <div><h2>3. On your body</h2><p>{made.map((p) => PARTS[p].label).join(', ')}. Hollow inside, with room for padding.</p><div className="row"><button className="btn main" onClick={() => go('create-files')}>Adjust size and place</button><button className="btn" onClick={() => go('studio-cut')}><Icon n="studio" />Cut and join</button><button className="btn" onClick={() => go('print')}><Icon n="print" />Price and print</button></div></div></div>}
    </section>
  );
}

/** The whole character in one go, from the figures on a sheet or from one picture. It then goes through the same door as a model file. */
function Whole() {
  const b = useBoard(), { figs, shop, whole, link, redrawn } = b, say = useApp((s) => s.say), used = figs.filter((f) => f.view !== 'skip'), front = used.some((f) => f.view === 'front'), views = redrawn ? (['front', 'back'] as View[]) : used.map((f) => f.view as View), engine = engineOf(b, views), fal = shop?.via === 'fal', rough = used.length < 2 || used.some((f) => f.loose);
  const save = async () => { for (const f of used) await saveFile(`Figure ${f.view}.jpg`, new Uint8Array(await (await figShot(f)).arrayBuffer()), 'image/jpeg'); say(`${used.length} ${used.length === 1 ? 'picture' : 'pictures'} saved`); };
  const make = shop && <button className={`btn ${fal && rough && !redrawn ? '' : 'main'}`} disabled={!front && !redrawn} onClick={() => void sculptWhole()}><Icon n="spark" />{redrawn ? 'Sculpt it' : fal && rough ? 'Sculpt my picture as it is' : 'Sculpt the figure'}, {euro(shop.engines[engine].fine)}</button>;
  return <><h2>2. The whole figure at once</h2>
    <p className="note">{figs.length === 1 ? 'One figure.' : `${figs.length} figures.`} Say from which side you see each one. A 3D generator makes one model of them, and Suitwright takes that apart into pieces on your body.</p>
    <div className="shots four figs">{figs.map((f) => <FigCard key={f.id} f={f} />)}</div>
    {figs.length > 1 && <p className="note">Sides must be straight from the side. Leave out a view that is turned halfway, or it bends the model.</p>}
    {shop && b.engine !== engine && <p className="note">{shop.engines[engine].name} makes this one, because {shop.engines[b.engine].name} ignores a back view when there is no side view.</p>}
    {whole.step ? <Busy>{whole.note}</Busy> : <>{whole.error && <p className="alert"><Icon n="warn" />{whole.error}</p>}
      {fal && (redrawn ? <div className="redrawn"><h3>Check the drawings first</h3>{redrawn.look.length > 0 && <div className="shots">{redrawn.look.map((u, i) => <figure key={i}><img src={u} alt={i ? 'Drawn from the back' : 'Drawn from the front'} /></figure>)}</div>}<p className="note">Open the <a href={redrawn.front} target="_blank" rel="noreferrer">front</a> and the <a href={redrawn.back} target="_blank" rel="noreferrer">back</a>. What is wrong there ends up in the model.</p></div>
        : rough && <p className="note">A generator needs a figure that stands straight, with free arms and empty hands. With one picture, or a pose with a weapon, have it drawn again first.</p>)}
      {shop && <div className="row">{fal && !redrawn && rough && <button className="btn main" disabled={!used.length} onClick={() => void redraw()}>Draw it straight first, {euro(REDRAW)}</button>}{make}{redrawn && <><button className="btn" onClick={() => void redraw()}>Draw again, {euro(REDRAW)}</button><button className="link" onClick={() => useBoard.setState({ redrawn: null })}>Use my own pictures</button></>}</div>}
      {(link === 'add' || link === 'again') && <Connect />}
      {shop === null && <details className="hand" open={link === 'none'}><summary>{link === 'none' ? 'Make the model in Tripo Studio or Meshy' : 'Or carry the pictures over yourself'}</summary><ol><li><button className="btn small" disabled={!front} onClick={() => void save()}><Icon n="down" s={16} />Save {used.length === 1 ? 'the picture' : `the ${used.length} pictures`}</button></li><li>Open <a href={STUDIO} target="_blank" rel="noreferrer">Tripo Studio</a> or <a href="https://www.meshy.ai" target="_blank" rel="noreferrer">Meshy</a>, choose several views, and put each picture on its side. Take the most detailed setting with textures. Free accounts limit views and detail.</li><li>Download it as GLB, then <label className="btn small">Open it here<input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFigure(f); e.target.value = ''; }} /></label></li></ol></details>}</>}
    <p className="note">Leather, fur, cloth and rope come out as hard shapes. Click them away in the next step and sew them, or print them in TPU and paint them.</p></>;
}

/** One time only: the viewer adds fal to their own Claude. */
function Connect() {
  const { link } = useBoard(), say = useApp((s) => s.say), [busy, setBusy] = useState(false);
  const again = async () => { setBusy(true); const l = await relink(); setBusy(false); say(l === 'ready' ? 'fal is connected' : 'Not there yet. Reload this page after you add it.'); };
  return <div className="connect"><h3>{link === 'again' ? 'Sign in to fal again' : 'Connect a real 3D generator, once'}</h3>
    {link === 'again' ? <p>Your sign-in has ended. Open <a href="https://claude.ai/plugins" target="_blank" rel="noreferrer">Plugins in Claude</a>, choose fal and reconnect.</p> : <>
      <p>This page cannot sculpt by itself. fal offers Tripo and Meshy through Claude, with your own account.</p>
      <ol><li>Open <a href="https://claude.ai/plugins" target="_blank" rel="noreferrer">Plugins in Claude</a>, choose Add, then "Add custom connector".</li>
        <li>Name it <b>{NAME}</b>, in small letters, and paste this address: <button className="link" onClick={async () => say((await copy(ADDRESS)) ? 'Address copied' : 'Copying is blocked here')}>{ADDRESS}</button></li>
        <li>Sign in to fal and add some credit there. A figure costs about $0.75 to $2.</li><li>Reload this page.</li></ol></>}
    {busy ? <Busy>Looking for fal</Busy> : <button className="btn" onClick={() => void again()}>I did this, check again</button>}</div>;
}

/** Models that are finished. This page may not fetch them, so the viewer saves and opens them. */
function Ready() {
  const { ready, jobs } = useBoard(); if (!ready.length) return null;
  return <div className="connect ready">{ready.map((k) => <div key={k.id}><h3>{k.kind === 'whole' ? 'Your figure is sculpted' : `${PARTS[k.part].label} is sculpted`}</h3>
    {jobs[k.part]?.step === 'carve' ? <Busy>{jobs[k.part]!.note}</Busy> : <ol><li><a className="btn small main" href={k.file} target="_blank" rel="noreferrer"><Icon n="down" s={16} />Save the model</a></li><li><label className="btn small"><Icon n="upload" s={16} />Open it here<input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void receive(k, f); e.target.value = ''; }} /></label></li></ol>}
    <button className="link" onClick={() => forget(k)}>Remove from this list</button></div>)}</div>;
}
const SEEN: Record<Fig['view'], string> = { ...SIDE, skip: 'Leave out' };
function FigCard({ f }: { f: Fig }) {
  const [src, setSrc] = useState(''); useEffect(() => { let u = '', on = true; void figShot(f).then((b) => { if (on) setSrc((u = URL.createObjectURL(b))); }, () => undefined); return () => { on = false; if (u) URL.revokeObjectURL(u); }; }, [f.id]);
  return <figure className={f.view === 'skip' ? 'out' : ''}>{src ? <img src={src} alt="" /> : <span className="ph" />}<select aria-label="Seen from" value={f.view} onChange={(e) => setFig(f.id, e.target.value as Fig['view'])}>{(Object.keys(SEEN) as Fig['view'][]).map((v) => <option key={v} value={v}>{SEEN[v]}</option>)}</select></figure>;
}

/** The picture with a box per piece. Drag on an empty spot for a new one. */
function Board() {
  const { pics, cuts, on, sel } = useBoard(), p = pics.find((q) => q.id === on) ?? pics[0], box = useRef<HTMLDivElement>(null), drag = useRef<{ id: string; k: string; x: number; y: number; box: Cut['box'] } | null>(null), [over, setOver] = useState(false), c = cuts.find((q) => q.id === sel);
  const at = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  const down = (e: React.PointerEvent, k: string, q?: Cut) => {
    if (e.button) return; e.stopPropagation(); e.preventDefault(); const [x, y] = at(e); box.current!.setPointerCapture(e.pointerId);
    if (q) { useBoard.setState({ sel: q.id }); drag.current = { id: q.id, k, x, y, box: q.box }; } else drag.current = { id: '', k: 'new', x, y, box: [x, y, 0, 0] };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || !p) return; const [x, y] = at(e), dx = x - d.x, dy = y - d.y; let [a, t, w, h] = d.box;
    if (d.k === 'new') { if (!d.id) { if (Math.hypot(dx, dy) < 0.02) return; d.id = addCut(p.id, [d.x, d.y, 0.01, 0.01]); } setCut(d.id, { box: [Math.min(d.x, x), Math.min(d.y, y), Math.max(0.015, Math.abs(dx)), Math.max(0.015, Math.abs(dy))] }); return; }
    if (d.k === 'move') { a = Math.min(1 - w, Math.max(0, a + dx)); t = Math.min(1 - h, Math.max(0, t + dy)); }
    else { if (d.k.includes('w')) { const r = a + w; a = Math.min(r - 0.015, Math.max(0, a + dx)); w = r - a; } else w = Math.min(1 - a, Math.max(0.015, w + dx)); if (d.k.includes('n')) { const r = t + h; t = Math.min(r - 0.015, Math.max(0, t + dy)); h = r - t; } else h = Math.min(1 - t, Math.max(0.015, h + dy)); }
    setCut(d.id, { box: [a, t, w, h] });
  };
  const up = () => { const d = drag.current; drag.current = null; if (d?.k === 'new' && !d.id) useBoard.setState({ sel: '' }); };
  const take = (l?: FileList | null) => { if (l?.length) void addPics([...l]); };
  return (
    <div className={`board ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
      {p && <div className="photo" ref={box} style={{ aspectRatio: `${p.w} / ${p.h}`, maxWidth: `min(100%, ${((68 * p.w) / p.h).toFixed(1)}vh)` }} onPointerDown={(e) => down(e, 'new')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <img src={p.url} alt="Your picture" draggable={false} />
        {cuts.filter((q) => q.pic === p.id).map((q) => <div key={q.id} className={`cutbox ${q.id === sel ? 'on' : ''}`} style={pct(q)} onPointerDown={(e) => down(e, 'move', q)}><span>{PARTS[q.part].label}</span>{q.id === sel && ['nw', 'ne', 'sw', 'se'].map((k) => <i key={k} className={k} onPointerDown={(e) => down(e, k, q)} />)}</div>)}
      </div>}
      {c && <div className="cutedit"><label>Piece<select value={c.part} onChange={(e) => { const part = e.target.value as PartId; setCut(c.id, { part, side: PARTS[part].lr ? (c.side === 'C' ? (c.box[0] + c.box[2] / 2 < 0.5 ? 'R' : 'L') : c.side) : 'C' }); }}>{AI_PIECES.map((k) => <option key={k} value={k}>{PARTS[k].label}</option>)}</select></label>
        <label>Seen from<select value={c.view} onChange={(e) => setCut(c.id, { view: e.target.value as View })}>{VIEWS.map((v) => <option key={v} value={v}>{SIDE[v]}</option>)}</select></label>
        {c.side !== 'C' && <label>Worn on<select value={c.side} onChange={(e) => setCut(c.id, { side: e.target.value as Cut['side'] })}><option value="L">Their left</option><option value="R">Their right</option></select></label>}
        <button className="btn small" onClick={() => dropCut(c.id)}>Delete box</button></div>}
      <div className="reel">{pics.map((q, i) => <span key={q.id}><button aria-pressed={q.id === p?.id} aria-label={`Picture ${i + 1}`} onClick={() => useBoard.setState({ on: q.id, sel: '' })}><img src={q.url} alt="" /></button><button className="x" aria-label={`Remove picture ${i + 1}`} onClick={() => dropPic(q.id)}><Icon n="close" s={14} /></button></span>)}
        {pics.length < 6 && <label className={pics.length ? 'more' : 'drop'}><Icon n="pic" s={pics.length ? 22 : 32} />{pics.length ? <span>Add</span> : <><b>Add pictures</b><span>Up to six at once.</span></>}<input type="file" multiple hidden={pics.length > 0} accept="image/png,image/jpeg,image/webp" onChange={(e) => { take(e.target.files); e.target.value = ''; }} /></label>}</div>
    </div>
  );
}

function Crop({ c }: { c: Cut }) {
  const [src, setSrc] = useState(''), key = c.box.map((v) => v.toFixed(3)).join() + c.pic;
  useEffect(() => { let live = true, u = ''; const t = setTimeout(() => void crop(c).then((b) => { if (live) setSrc((u = URL.createObjectURL(b))); }, () => undefined), 160); return () => { live = false; clearTimeout(t); if (u) setTimeout(() => URL.revokeObjectURL(u), 500); }; }, [key]);
  return <figure>{src ? <img src={src} alt="" /> : <span className="ph" />}<figcaption>{SIDE[c.view]}</figcaption></figure>;
}

function Card({ p, next }: { p: PartId; next: boolean }) {
  const s = useBoard(), j = jobOf(s, p), cuts = cutsOf(s, p), shots = VIEWS.filter((v) => j.sheet[v]), E = s.shop?.engines[engineOf(s, shots)], [note, setNote] = useState('');
  return (
    <li><h3>{PARTS[p].label}{PARTS[p].lr && <small>pair, the other side is mirrored</small>}</h3>
      {cuts.length > 0 && !shots.length && <div className="shots">{cuts.map((c) => <Crop key={c.id} c={c} />)}</div>}
      {shots.length > 0 && <Sheet p={p} j={j} />}
      {j.step && <Busy>{j.note}</Busy>}{j.error && <p className="alert"><Icon n="warn" />{j.error}</p>}
      {j.done && !j.step && <p className="fine-line"><Icon n="check" s={18} />On your body, {j.done.grams} g if printed solid.{j.done.pokes ? ' Your body still pokes through somewhere. Make it a little larger under Adjust.' : ''}{p === 'helm' && !cfg(useApp.getState().recipe, 'helm').file?.from?.eyes ? ' You cannot see out yet: cut the eyes under Adjust.' : ''}</p>}
      {!j.step && s.shop && <>
        {!shots.length && cuts.length > 0 && <>{s.shop.views > 0 && <label className="field">Anything the pictures do not show<input value={note} maxLength={300} placeholder="Flat back, two buckles inside" onChange={(e) => setNote(e.target.value)} /></label>}<div className="row">{s.shop.views > 0 && <button className="btn main" onClick={() => void drawViews(p, note)}>Draw it from four sides, {euro(s.shop.views)}</button>}<button className={`btn ${s.shop.views ? '' : 'main'}`} onClick={() => void useCrops(p)}>Use my pictures as they are</button></div></>}
        {shots.length > 0 && <div className="row"><button className={`btn ${j.done ? '' : 'main'}`} disabled={!j.sheet.front} onClick={() => void sculpt(p)}><Icon n="spark" />{j.done ? 'Sculpt again' : 'Sculpt it'}, {euro(s.fine ? E!.fine : E!.price)}</button>{cuts.length > 0 && <button className="btn" onClick={() => useBoard.setState((q) => ({ jobs: { ...q.jobs, [p]: { ...j, sheet: {} } } }))}>Start over</button>}</div>}
      </>}
      {!j.step && s.shop === null && <Hand key={next ? 'next' : 'later'} p={p} j={j} cuts={cuts} open={next} />}
    </li>
  );
}

/** The four sides, to check before anything is sculpted. */
function Sheet({ p, j }: { p: PartId; j: Job }) {
  return <><div className="shots four">{VIEWS.map((v) => <figure key={v}><label>{j.sheet[v] ? <img src={j.sheet[v]!.url} alt={`${PARTS[p].label}, ${SIDE[v].toLowerCase()}`} /> : <span className="ph"><Icon n="plus" /></span>}<input type="file" hidden accept="image/*" onChange={(e) => { void setShot(p, v, e.target.files?.[0] ?? null); e.target.value = ''; }} /></label><figcaption>{SIDE[v]}{j.sheet[v] && v !== 'front' && <button className="link" onClick={() => void setShot(p, v, null)}>Remove</button>}</figcaption></figure>)}</div>
    <p className="note">Check them now. Whatever is wrong here ends up in the sculpt. Click a side to put your own picture there.{j.sheet.left && j.sheet.right && <> <button className="link" onClick={() => swapSides(p)}>Swap left and right</button></>}</p></>;
}

const STUDIO = 'https://studio.tripo3d.ai';
/** Without a connected generator you carry the pictures over yourself. Everything after that is the same. */
function Hand({ p, j, cuts, open }: { p: PartId; j: Job; cuts: Cut[]; open: boolean }) {
  const say = useApp((s) => s.say), right = cuts[0]?.side === 'R', upright = useRef(true);
  const save = async () => { for (const [i, c] of cuts.entries()) await saveFile(`${PARTS[p].label} ${c.view}${cuts.filter((q) => q.view === c.view).length > 1 ? ` ${i + 1}` : ''}.jpg`, new Uint8Array(await (await crop(c)).arrayBuffer()), 'image/jpeg'); };
  return <details className="hand" open={open}><summary>{j.done ? 'Bring another version' : 'Sculpt it in four steps'}</summary><ol>
    <li><button className="btn small" disabled={!cuts.length} onClick={() => void save()}><Icon n="down" s={16} />Save {cuts.length > 1 ? `the ${cuts.length} pictures` : 'the picture'}</button></li>
    <li>For the best result, have an image AI such as Gemini draw the piece from four sides first. Give it the picture and <button className="link" onClick={async () => say((await copy(viewsPrompt(pieceWords(p, right), ''))) ? 'Request copied' : 'Copying is blocked here')}>this request</button>. {j.sheet.front ? 'You can drop a new sheet here too.' : <>Then <label className="link">cut the sheet into four<input type="file" hidden accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void takeSheet(p, f); e.target.value = ''; }} /></label>.</>}{j.sheet.front && <> <button className="link" onClick={async () => { for (const v of VIEWS) if (j.sheet[v]) await saveFile(`${PARTS[p].label} ${v}.jpg`, new Uint8Array(await j.sheet[v]!.blob.arrayBuffer()), 'image/jpeg'); }}>Save the four sides</button>.</>}</li>
    <li>Sculpt it in <a href={STUDIO} target="_blank" rel="noreferrer">Tripo Studio</a>: image to 3D, model H3.5, ultra detail. Use multi-view if you have the sides. Download as GLB, which keeps the colours, or STL.</li>
    <li><label className="btn main small"><Icon n="upload" s={16} />Bring the model here<input type="file" hidden accept=".glb,.gltf,.stl,.obj,.3mf,.ply" onChange={(e) => { const f = e.target.files?.[0]; if (f) void land(p, f, right, upright.current && /\.gl(b|tf)$/i.test(f.name)); e.target.value = ''; }} /></label></li></ol></details>;
}
