import { useMemo, useState } from 'react';
import { type FinishId, FINISHES, type Partner, quote } from '../engine/estimate';
import { MATERIALS } from '../engine/printers';
import { online } from '../api';
import { kg, money, uid, useApp } from '../store';
import { Busy, Dialog, Icon, Seg } from './bits';
import { go } from './route';
import { Shapes } from './Shapes';
import { useCutting } from './useCut';
import { usePartners } from './useData';

const BLANK: Partner = { id: '', name: '', place: '', country: 'BE', about: '', bed: [256, 256, 256], machines: 1, materials: ['pla', 'petg'], perGram: 0.05, perHour: 1.2, perPiece: 2, minimum: 25, shipping: 10, finish: { raw: 0 }, queueDays: 3, mine: true };

export function Shops() {
  const shops = usePartners(), { plan, setPlan, recipe, rates, shops: own, set, say } = useApp(), { pieces, ids, busy } = useCutting(), [edit, setEdit] = useState<Partner | null>(null), [scope, setScope] = useState<'all' | 'big' | 'chosen'>('all');
  const mat = MATERIALS.find((m) => m.id === plan.material)!, list = useMemo(() => (scope === 'chosen' ? pieces.filter((p) => plan.assign[p.part]) : scope === 'big' ? pieces.filter((p) => ['helm', 'chest', 'back', 'shin', 'thigh'].includes(p.part)) : pieces), [pieces, scope, plan.assign]);
  const rows = useMemo(() => shops.map((s) => ({ s, q: list.length ? quote(s, list, mat, plan.set, plan.finish) : null })).sort((a, b) => (a.q && b.q ? +!!a.q.problem - +!!b.q.problem || a.q.total - b.q.total : 0)), [shops, list, mat, plan]);
  const send = (s: Partner) => { const parts = [...new Set(list.map((p) => p.part))]; setPlan({ assign: { ...plan.assign, ...Object.fromEntries((parts.length ? parts : ids).map((p) => [p, s.id])) } }); say(`${parts.length} plates set to ${s.name}. They are cut again for its bed.`); go('print'); };
  return (
    <section className="wrap shops">
      <h1>Have it printed</h1><p className="lead">Compare what each shop would charge for {recipe.name}. A bigger bed also means fewer seams to fill.</p>
      {shops.some((s) => s.sample) && <p className="alert soft"><Icon n="warn" />These four shops are examples, to show how quotes work. Add a shop you know, or your own printers, with the button below.</p>}
      <Shapes />
      <div className="feed-tools"><Seg label="Pieces to compare" value={scope} options={[['all', `Whole suit, ${pieces.length} pieces`], ['big', 'Only the big plates'], ['chosen', 'What I marked']]} onChange={setScope} /><Seg label="Finish" value={plan.finish} options={FINISHES as Record<FinishId, string>} onChange={(finish) => setPlan({ finish })} /></div>
      {busy && <Busy>Cutting the suit to get real weights</Busy>}
      {!busy && !list.length && <p className="empty">No pieces marked. Set pieces to a shop on the Print page first.</p>}
      <ul className="shoplist">{rows.map(({ s, q }) => <li key={s.id}><div><h2>{s.name}</h2><p className="note">{s.place}, {s.country}. Bed {s.bed.join(' × ')} mm, {s.machines} {s.machines === 1 ? 'machine' : 'machines'}. {s.materials.map((m) => MATERIALS.find((x) => x.id === m)?.name ?? m).join(', ')}.</p><p>{s.about}</p>{q?.problem && <p className="alert"><Icon n="warn" />{q.problem}</p>}</div>
        <div className="price">{q && !busy ? <><b>{money(q.total, rates.currency)}</b><span>{kg(q.grams)}, about {q.days} days</span><button className="btn main" disabled={!!q.problem} onClick={() => send(s)}>Use this shop</button></> : null}{s.mine && <div className="row"><button className="btn small" onClick={() => setEdit(s)}>Edit</button><button className="btn small" onClick={() => set({ shops: own.filter((x) => x.id !== s.id) })}>Remove</button></div>}</div></li>)}</ul>
      <div className="offer"><div><h2>Do you print for others?</h2><p>Add your machines, prices and materials. Makers near you get a quote straight away, and you receive files that are already cut to your bed.</p></div><button className="btn main" onClick={() => setEdit(BLANK)}><Icon n="plus" />Add a print shop</button></div>
      {edit && <ShopForm s={edit} close={() => setEdit(null)} save={(p) => { set({ shops: p.id ? own.map((x) => (x.id === p.id ? p : x)) : [...own, { ...p, id: uid() }] }); setEdit(null); say(online ? 'Shop saved on this device. Publishing it needs approval on the server.' : 'Shop saved on this device'); }} />}
    </section>
  );
}

function ShopForm({ s, close, save }: { s: Partner; close: () => void; save: (p: Partner) => void }) {
  const [p, setP] = useState(s), [err, setErr] = useState(''), up = (x: Partial<Partner>) => setP({ ...p, ...x });
  const N = (id: string, label: string, v: number, f: (n: number) => void, step = 1) => <label className="field" key={id}>{label}<input id={id} type="number" min={0} step={step} value={v} onChange={(e) => f(Math.max(0, +e.target.value || 0))} /></label>;
  return (
    <Dialog title={s.id ? 'Edit print shop' : 'Add a print shop'} onClose={close} wide>
      <div className="two"><label className="field">Name<input id="f-name" value={p.name} maxLength={50} onChange={(e) => up({ name: e.target.value })} /></label><label className="field">Town<input id="f-place" value={p.place} maxLength={50} onChange={(e) => up({ place: e.target.value })} /></label></div>
      <label className="field">What are you good at?<input id="f-about" value={p.about} maxLength={160} onChange={(e) => up({ about: e.target.value })} /></label>
      <div className="four">{(['Bed width mm', 'Bed depth mm', 'Bed height mm'] as const).map((l, i) => N(`f-bed${i}`, l, p.bed[i], (v) => { const b = [...p.bed] as Partner['bed']; b[i] = v; up({ bed: b }); }))}{N('f-m', 'Machines', p.machines, (machines) => up({ machines }))}</div>
      <fieldset className="mats"><legend>Materials</legend>{MATERIALS.map((m) => <label className="check" key={m.id}><input type="checkbox" checked={p.materials.includes(m.id)} onChange={(e) => up({ materials: e.target.checked ? [...p.materials, m.id] : p.materials.filter((x) => x !== m.id) })} /><span>{m.name}</span></label>)}</fieldset>
      <div className="four">{N('f-g', 'Price per gram', p.perGram, (perGram) => up({ perGram }), 0.005)}{N('f-h', 'Per print hour', p.perHour, (perHour) => up({ perHour }), 0.1)}{N('f-p', 'Setup per piece', p.perPiece, (perPiece) => up({ perPiece }), 0.5)}{N('f-min', 'Minimum order', p.minimum, (minimum) => up({ minimum }))}{N('f-s', 'Shipping', p.shipping, (shipping) => up({ shipping }))}{N('f-q', 'Queue in days', p.queueDays, (queueDays) => up({ queueDays }))}{N('f-f1', 'Sanding per dm²', p.finish.sanded ?? 0, (v) => up({ finish: { ...p.finish, sanded: v || undefined } }), 0.1)}{N('f-f2', 'Primer per dm²', p.finish.primed ?? 0, (v) => up({ finish: { ...p.finish, primed: v || undefined } }), 0.1)}</div>
      {err && <p className="alert"><Icon n="warn" />{err}</p>}
      <button className="btn main full" onClick={() => { if (!p.name.trim()) setErr('Give the shop a name.'); else if (Math.min(...p.bed) < 80) setErr('The bed must be at least 80 mm in every direction.'); else if (!p.materials.length) setErr('Choose at least one material.'); else save({ ...p, name: p.name.trim(), mine: true }); }}>Save shop</button>
    </Dialog>
  );
}
