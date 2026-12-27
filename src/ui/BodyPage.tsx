import { useEffect, useMemo, useRef, useState } from 'react';
import { type Body, checkMeasures, estimate, type Frame, makeBody, MEASURE_INFO, MEASURE_KEYS, type MeasureInfo, type MeasureKey, reestimate, type Source } from '../engine/measures';
import { type FitResult, fitPhotos, fitScan, maskBox, type Mask } from '../engine/scan';
import { cm, tall, uid, useApp } from '../store';
import { StageView } from '../three/StageView';
import { Busy, Check, Dialog, Icon, Rule, Seg } from './bits';
import { overlay, personMask, toCanvas } from './capture';
import { readMesh } from './meshfile';
import { go } from './route';

const SRC: Record<Source, string> = { estimate: 'guess', photo: 'photo', scan: 'scan', tape: 'tape' };
const FRAMES: Record<Frame, string> = { broad: 'Broad shoulders', even: 'Even', curved: 'Fuller hips' };

function Num({ k, b, err, focus }: { k: MeasureKey; b: Body; err?: string; focus: (k: MeasureKey | null) => void }) {
  const { units, setBody } = useApp(), i = MEASURE_INFO[k], shown = cm(b.m[k], units, 1), [t, setT] = useState(shown), src = b.src[k] ?? 'estimate';
  useEffect(() => setT(shown), [shown]);
  const commit = () => { const v = parseFloat(t.replace(',', '.')); if (!isFinite(v) || v <= 0) { setT(shown); return; } const mm = Math.round(v * (units === 'cm' ? 10 : 25.4)); if (Math.abs(mm - b.m[k]) < 1) return; if (k === 'height') setBody(reestimate(b, { height: Math.min(2200, Math.max(1200, mm)) })); else setBody({ ...b, m: { ...b.m, [k]: Math.min(2300, Math.max(60, mm)) }, src: { ...b.src, [k]: 'tape' } }); };
  return (
    <div className={`num ${err ? 'bad' : ''}`}>
      <label htmlFor={`m-${k}`}>{i.label}</label>
      <span className={`src s-${src}`}>{SRC[src]}</span>
      <span className="unit"><input id={`m-${k}`} inputMode="decimal" value={t} onFocus={() => focus(k)} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { commit(); } }} />{units}</span>
      {err && <p>{err}</p>}
    </div>
  );
}

export function BodyPage() {
  const { bodies, addBody, removeBody, pickBody, setBody, units, recipe, say } = useApp(), b = useApp((s) => s.body()), [focus, setFocus] = useState<MeasureKey | null>('chest'), [suit, setSuit] = useState(false), [scan, setScan] = useState<Float32Array | null>(null), [notes, setNotes] = useState<string[]>([]), [open, setOpen] = useState<'photo' | 'scan' | null>(null);
  const errs = useMemo(() => checkMeasures(b.m), [b.m]), real = MEASURE_KEYS.filter((k) => b.src[k] && b.src[k] !== 'estimate').length;
  useEffect(() => { setScan(null); setNotes([]); }, [b.id]);
  const done = (nb: Body, f: FitResult, tris?: Float32Array) => { setBody(nb); setNotes(f.notes); setScan(tris ?? null); setOpen(null); say(`${Object.keys(f.m).length - 1} measurements taken from your ${tris ? 'scan' : 'photos'}`); };
  const groups = [...new Set(MEASURE_KEYS.map((k) => MEASURE_INFO[k].group))] as MeasureInfo['group'][];
  return (
    <section className="split">
      <StageView body={b} recipe={suit ? recipe : null} measure={focus} scan={scan} label={`Mannequin with the measurements of ${b.name}`} angle={28}>
        {focus && <div className="how-to"><b>{MEASURE_INFO[focus].label}</b> {MEASURE_INFO[focus].how}</div>}
        <div className="stage-bar"><Check on={suit} onChange={setSuit}>Show the suit</Check>{scan && <button className="btn small" onClick={() => setScan(null)}>Hide the scan</button>}</div>
      </StageView>
      <div className="panel">
        <div className="who"><label className="field">Measurements of<select id="who" value={b.id} onChange={(e) => pickBody(e.target.value)}>{bodies.map((x) => <option key={x.id} value={x.id}>{x.name}, {tall(x.m.height, units)}</option>)}</select></label>
          <button className="btn small" onClick={() => addBody(makeBody({ id: uid(), name: `Person ${bodies.length + 1}`, height: 1720, weight: 68, frame: 'even' }))}><Icon n="plus" s={18} />Someone else</button>
          {bodies.length > 1 && <button className="icon" aria-label={`Delete ${b.name}`} onClick={() => removeBody(b.id)}><Icon n="trash" /></button>}</div>
        <div className="methods">
          <button onClick={() => setOpen('photo')}><Icon n="camera" s={28} /><b>Two photos</b><span>Phone camera, front and side. About a minute.</span></button>
          <button onClick={() => setOpen('scan')}><Icon n="cube" s={28} /><b>3D scan</b><span>A file from any scanning app. Best fit.</span></button>
          <button onClick={() => { document.getElementById('m-chest')?.focus(); }}><Icon n="tape" s={28} /><b>Tape measure</b><span>Type what you measure. Always wins.</span></button>
        </div>
        {notes.map((n) => <p className="alert soft" key={n}><Icon n="warn" />{n}</p>)}
        <label className="field">Name<input id="b-name" value={b.name} maxLength={30} onChange={(e) => setBody({ ...b, name: e.target.value })} /></label>
        <Rule label="Height" value={b.m.height} min={1300} max={2150} step={5} major={20} show={tall(b.m.height, units)} onChange={(height) => setBody(reestimate(b, { height }))} />
        <Rule label="Weight" value={b.weight} min={38} max={180} show={units === 'cm' ? `${b.weight} kg` : `${Math.round(b.weight * 2.205)} lb`} onChange={(weight) => setBody(reestimate(b, { weight }))} note="Only used to guess the sizes you have not measured." />
        <Seg label="Build" value={b.frame} options={FRAMES} onChange={(frame) => setBody(reestimate(b, { frame }))} />
        <div className="meter"><b>{real} of {MEASURE_KEYS.length} measured</b><span style={{ width: `${(real / MEASURE_KEYS.length) * 100}%` }} /></div>
        <p className="note">Guesses are good enough to design with. Before you print, measure at least chest, waist, thigh, calf and forearm by tape.</p>
        {groups.map((g) => <fieldset key={g}><legend>{g}</legend>{MEASURE_KEYS.filter((k) => MEASURE_INFO[k].group === g).map((k) => <Num key={k} k={k} b={b} err={errs[k]} focus={setFocus} />)}</fieldset>)}
        <button className="btn" onClick={() => setBody({ ...b, m: { ...estimate(b.m.height, b.weight, b.frame) }, src: { height: 'tape' }, scan: undefined })}>Clear all measurements</button>
        <p className="note">Photos, scans and measurements stay on this device. They are never uploaded, also not when you share a suit, unless you tick the box for your proportions.</p>
        <button className="btn main full" onClick={() => go('studio')}><Icon n="studio" />Use this body in the studio</button>
      </div>
      {open === 'photo' && <PhotoFlow b={b} close={() => setOpen(null)} done={done} />}
      {open === 'scan' && <ScanFlow b={b} close={() => setOpen(null)} done={done} />}
    </section>
  );
}

function ScanFlow({ b, close, done }: { b: Body; close: () => void; done: (b: Body, f: FitResult, t?: Float32Array) => void }) {
  const { units } = useApp(), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const take = async (f?: File) => { if (!f) return; setBusy(true); setErr(''); await new Promise((r) => setTimeout(r, 40)); try { const m = await readMesh(f), r = fitScan(b, m.pos, m.idx); done(r.body, r.fit, r.tris); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <Dialog title="Use a 3D scan" onClose={close}>
      <ol className="steps"><li>Have someone walk around you with a scanning app that exports a mesh. Wear tight clothes and tie up long hair.</li><li>Stand in an A-pose: feet apart, arms about 30° away from your body, hands open.</li><li>Export as OBJ, STL, PLY or GLB. Any orientation or unit is fine, the scan is scaled to your height of {tall(b.m.height, units)}.</li></ol>
      <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void take(e.dataTransfer.files[0]); }}><Icon n="cube" s={32} /><b>Choose a scan file</b><span>or drop it here</span><input type="file" accept=".obj,.stl,.ply,.glb,.gltf" onChange={(e) => void take(e.target.files?.[0])} /></label>
      {busy && <Busy>Slicing the scan and measuring it</Busy>}{err && <p className="alert"><Icon n="warn" />{err}</p>}
    </Dialog>
  );
}

function PhotoFlow({ b, close, done }: { b: Body; close: () => void; done: (b: Body, f: FitResult) => void }) {
  const { units } = useApp(), [step, setStep] = useState<0 | 1 | 2>(0), [shots, setShots] = useState<(HTMLCanvasElement | null)[]>([null, null]), [cam, setCam] = useState(false), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [res, setRes] = useState<{ body: Body; fit: FitResult; pics: string[]; how: string } | null>(null);
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), [count, setCount] = useState(0), timer = useRef(0);
  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; clearInterval(timer.current); setCount(0); setCam(false); };
  useEffect(() => stop, []);
  const start = async (face: 'user' | 'environment') => { setErr(''); try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: face, width: { ideal: 1080 }, height: { ideal: 1920 } } }); stream.current = s; setCam(true); setTimeout(() => { if (video.current) { video.current.srcObject = s; void video.current.play(); } }); } catch { setErr('The camera is blocked or missing. Choose a photo instead.'); } };
  const got = (c: HTMLCanvasElement) => { const n = [...shots]; n[step] = c; setShots(n); stop(); if (step === 0) setStep(1); else void work(n as HTMLCanvasElement[]); };
  const beep = (f: number) => { try { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.value = 0.15; o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.12); setTimeout(() => void a.close(), 300); } catch { /* silent */ } };
  const shoot = () => { let n = 10; setCount(n); clearInterval(timer.current); timer.current = setInterval(() => { n--; setCount(n); if (n <= 3 && n > 0) beep(660); if (n <= 0) { clearInterval(timer.current); beep(1040); if (video.current) void toCanvas(video.current).then(got); } }, 1000) as unknown as number; };
  const work = async (s: HTMLCanvasElement[]) => {
    setStep(2); setErr(''); setBusy('Cutting you out of the photos');
    try {
      const f = await personMask(s[0]), q = await personMask(s[1]); setBusy('Measuring'); await new Promise((r) => setTimeout(r, 20));
      const r = fitPhotos(b, f.mask, q.mask);
      const lines = (m: Mask, front: boolean) => { const x = maskBox(m), k = (x.bot - x.top) / b.m.height; return r.fit.levels.filter((l) => ['chest', 'waist', 'hip'].includes(l.key)).map((l) => { const y = x.bot - l.y * k; let a = m.w, c = 0; const o = Math.round(y) * m.w; for (let i = 0; i < m.w; i++) if (m.a[o + i]) { a = Math.min(a, i); c = Math.max(c, i); } return front ? { y, x: (x.x0 + x.x1) / 2 + l.cx * k, w: l.w * k } : { y, x: (a + c) / 2, w: c - a }; }); };
      setRes({ ...r, pics: [overlay(s[0], f.mask, lines(f.mask, true)), overlay(s[1], q.mask, lines(q.mask, false))], how: f.how });
    } catch (e) { setErr((e as Error).message); } setBusy('');
  };
  const again = () => { setShots([null, null]); setRes(null); setErr(''); setStep(0); };
  const T = step === 0 ? { h: 'Front photo', t: 'Face the camera. Feet apart, arms about 30° away from your body, hands open.' } : { h: 'Side photo', t: 'Turn a quarter to your left. Feet together, arms straight down along your body.' };
  return (
    <Dialog title={step === 2 ? 'Check the outline' : T.h} onClose={close}>
      {step < 2 && !cam && <>
        <div className="posebox"><Figure side={step === 1} /><div><p>{T.t}</p><ul><li>Phone upright at hip height, about 3 metres away.</li><li>Tight clothes, a plain background, light from the front.</li><li>Head and feet both in the picture.</li></ul></div></div>
        <div className="row"><button className="btn main" onClick={() => void start('user')}><Icon n="camera" />Use the camera</button><button className="btn" onClick={() => void start('environment')}>Back camera</button><label className="btn">Choose a photo<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void toCanvas(f).then(got, () => setErr('This photo cannot be opened. Use a JPG or PNG.')); e.target.value = ''; }} /></label></div>
        <p className="note">Scaled to your height of {tall(b.m.height, units)}, so check that first. Photos stay on this device.</p></>}
      {cam && <div className="camera"><video ref={video} playsInline muted /><Figure side={step === 1} />{count > 0 && <strong aria-live="assertive">{count}</strong>}<div className="row"><button className="btn main" disabled={count > 0} onClick={shoot}>{count ? 'Get into position' : 'Start the 10 second timer'}</button><button className="btn" onClick={stop}>Cancel</button></div></div>}
      {busy && <Busy>{busy}</Busy>}{err && <p className="alert"><Icon n="warn" />{err}</p>}
      {step === 2 && err && <button className="btn main" onClick={again}>Take the photos again</button>}
      {res && <><div className="two pics">{res.pics.map((p, i) => <img key={i} src={p} alt={i ? 'Side outline' : 'Front outline'} />)}</div>
        <p>Does the bright area match your body, and do the yellow lines sit at chest, waist and hips?{res.how === 'background' && ' The outline was found by comparing with the background, so look closely.'}</p>
        <table className="fit"><tbody>{(['chest', 'waist', 'hip', 'thigh', 'calf'] as MeasureKey[]).filter((k) => res.fit.m[k]).map((k) => <tr key={k}><th scope="row">{MEASURE_INFO[k].label}</th><td>{cm(res.fit.m[k]!, units, 1)} {units}</td></tr>)}</tbody></table>
        <p className="note">Photos are usually within a few centimetres. Tape sizes you typed are kept.</p>
        <div className="row"><button className="btn main" onClick={() => done(res.body, res.fit)}>Use these</button><button className="btn" onClick={again}>Try again</button></div></>}
    </Dialog>
  );
}
const Figure = ({ side }: { side: boolean }) => <svg className="figure" viewBox="0 0 100 200" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeDasharray="6 4" d={side ? 'M50 8c8 0 11 6 11 13s-3 11-6 13v6c6 3 8 12 8 24s-4 18-3 28 3 14 2 26-4 26-4 40l-1 26 9 6v3H45l1-9c0-20-2-30-3-46s-4-24-4-38 1-20 1-32-1-22 4-28v-6c-4-3-6-8-6-14 0-7 5-12 12-12z' : 'M50 8c8 0 11 6 11 13s-3 11-6 13v5c12 2 18 5 20 14l14 42 3 14-5 2-7-13-13-32-1 22c3 10 4 20 4 32l3 38 2 28 4 7H66l-6-46-8-36h-4l-8 36-6 46H21l4-7 2-28 3-38c0-12 1-22 4-32l-1-22-13 32-7 13-5-2 3-14 14-42c2-9 8-12 20-14v-5c-3-2-6-6-6-13s3-13 11-13z'} /></svg>;
