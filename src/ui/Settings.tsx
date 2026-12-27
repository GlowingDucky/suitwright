import { useState } from 'react';
import { online, signIn } from '../api';
import { decodeRecipe } from '../engine/recipe';
import { type Saved, tall, useApp } from '../store';
import { Icon, Seg } from './bits';
import { go } from './route';
import { usePicture } from './useData';

export function Settings() {
  const { units, rates, drafts, set, open, dropDraft, say, maker } = useApp(), [mail, setMail] = useState(''), [code, setCode] = useState(''), [msg, setMsg] = useState('');
  const N = (k: 'kwh' | 'wear', label: string, note: string) => <label className="field">{label}<input id={`r-${k}`} type="number" min={0} step={0.01} value={rates[k]} onChange={(e) => set({ rates: { ...rates, [k]: Math.max(0, +e.target.value || 0) } })} /><small>{note}</small></label>;
  return (
    <section className="wrap settings">
      <h1>My suits and settings</h1>
      <h2>Saved suits</h2>{drafts.length ? <div className="cards">{drafts.map((d) => <Draft key={d.id + d.updated} d={d} open={() => { open(d.recipe, d.origin, d.id); go('studio'); }} drop={() => dropDraft(d.id)} />)}</div> : <p className="note">Nothing saved yet. Use the bookmark button in the studio.</p>}
      <h2>Open a share code</h2><form className="row" onSubmit={(e) => { e.preventDefault(); const r = decodeRecipe(code); if (r) { open(r); go('studio'); } else setMsg('This code is not complete. Copy it again, from r- to the end.'); }}><input id="open-code" aria-label="Share code or link" placeholder="Paste a link or a code that starts with r-" value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn main">Open suit</button></form>{msg && <p className="alert"><Icon n="warn" />{msg}</p>}
      <h2>Units and prices</h2><Seg label="Units" value={units} options={{ cm: 'Centimetres', in: 'Feet and inches' }} onChange={(u) => set({ units: u })} /><Seg label="Currency" value={rates.currency} options={{ EUR: 'Euro', USD: 'US dollar', GBP: 'Pound' }} onChange={(currency) => set({ rates: { ...rates, currency } })} />
      <div className="two">{N('kwh', 'Electricity per kWh', 'Look at your last bill.')}{N('wear', 'Printer wear per hour', 'Nozzles, belts and the printer itself.')}</div>
      <label className="field">Your maker name<input id="maker" value={maker} maxLength={40} onChange={(e) => set({ maker: e.target.value })} /></label>
      <h2>Community account</h2>{online ? <form className="row" onSubmit={(e) => { e.preventDefault(); signIn(mail).then(() => say('Check your mail for the sign-in link'), (x: Error) => setMsg(x.message)); }}><input id="mail" type="email" aria-label="Email" placeholder="you@example.com" value={mail} onChange={(e) => setMail(e.target.value)} /><button className="btn main">Send me a sign-in link</button></form> : <p className="note">This copy runs on its own, without a server. Everything you make stays in this browser. The README explains how to connect one.</p>}
    </section>
  );
}
function Draft({ d, open, drop }: { d: Saved; open: () => void; drop: () => void }) {
  const body = useApp((s) => s.body()), units = useApp((s) => s.units), src = usePicture(`${d.id}-${d.updated}`, body, d.recipe);
  return <article className="card"><button className="card-open" onClick={open}><div className="card-pic">{src ? <img src={src} alt="" /> : <span className="card-wait" />}</div><span className="tape card-name">{d.recipe.name}</span></button><div className="card-foot"><span>On {tall(body.m.height, units)}</span><button className="icon" aria-label={`Delete ${d.recipe.name}`} onClick={drop}><Icon n="trash" s={18} /></button></div></article>;
}
