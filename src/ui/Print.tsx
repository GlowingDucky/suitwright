import { useMemo, useState } from 'react';
import { ask } from '../engine/client';
import { type Estimate, estimatePiece, type FinishId, FINISHES, quote, schedule, sum } from '../engine/estimate';
import { type Item, kitZip, spare } from '../engine/export';
import { loops, shopping, sideName } from '../engine/fasten';
import { rigFor } from '../engine/body';
import { PARTS } from '../engine/parts';
import { MATERIALS, printerOf } from '../engine/printers';
import { settingFor, whyFor } from '../engine/setting';
import { cfg, type PartId } from '../engine/recipe';
import { online, requestPrint } from '../api';
import { shareCard } from '../three/thumbs';
import { hrs, kg, money, type Stage4, tall, useApp, whose } from '../store';
import { Busy, copy, Icon, Rule, saveFile, Seg } from './bits';
import { csv, guideHtml } from './guide';
import { useBuild } from './Check';
import { PrinterPicker } from './Studio';
import { Shapes } from './Shapes';
import { useCutting } from './useCut';
import { usePartners } from './useData';

const STAGES = ['To print', 'Printed', 'Painted', 'Fitted'] as const;
const DAY = 864e5;

export function Print() {
  const app = useApp(), { recipe, plan, setPlan, printers, rates, units } = app, body = useApp((s) => s.body()), shops = usePartners(), { cuts, ids, busy, left, total, error, pieces } = useCutting();
  const mat = MATERIALS.find((m) => m.id === plan.material) ?? MATERIALS[0], big = useMemo(() => printers.map(printerOf).sort((a, b) => b.bed[0] * b.bed[1] * b.bed[2] - a.bed[0] * a.bed[1] * a.bed[2])[0], [printers]), machines = printers.reduce((a, p) => a + p.count, 0);
  const [zipping, setZip] = useState(''), [openPart, setOpen] = useState<PartId | null>(null), [note, setNote] = useState('');
  const setOf = (id: PartId) => settingFor(id, plan.set, plan.each !== false);
  const est = useMemo(() => new Map<string, Estimate>(pieces.map((p) => [p.code, estimatePiece(p, big, mat, setOf(p.part), rates)])), [pieces, big, mat, plan.set, plan.each, rates]);
  const shopOf = (id: PartId) => shops.find((s) => s.id === plan.assign[id]), homeP = pieces.filter((p) => !shopOf(p.part)), home = sum(homeP.map((p) => est.get(p.code)!)), all = sum([...est.values()]);
  const used = shops.filter((s) => ids.some((id) => plan.assign[id] === s.id)), quotes = used.map((s) => ({ s, q: quote(s, pieces.filter((p) => plan.assign[p.part] === s.id), mat, plan.set, plan.finish) }));
  const outside = quotes.reduce((a, x) => a + x.q.total, 0), days = schedule(homeP.map((p) => est.get(p.code)!.hours), machines), area = pieces.reduce((a, p) => a + p.area, 0) / 2 / 1e6;
  const M = (v: number) => money(v, rates.currency), assign = (l: PartId[], to: string) => setPlan({ assign: { ...plan.assign, ...Object.fromEntries(l.map((p) => [p, to])) } });
  const target = used[0]?.id ?? shops[0]?.id ?? '', cutsOf = (id: PartId) => cuts.filter((c) => c.part === id), count = (id: PartId) => cutsOf(id).reduce((a, c) => a + c.pieces.length, 0) / (PARTS[id].lr && !cfg(recipe, id).one ? 2 : 1);
  const doneN = pieces.filter((p) => (plan.done[p.code] ?? 0) >= 1).length;

  // Planning back from the event: post-processing is the part people forget.
  const paintDays = Math.ceil((area * 7) / 2 + 3), printDays = Math.max(days, ...quotes.map((x) => x.q.days)), need = Math.ceil(printDays) + paintDays + 2, due = plan.due ? new Date(plan.due + 'T12:00') : null, slack = due ? Math.floor((+due - Date.now()) / DAY) - need : 0;

  const download = async (only?: string) => {
    setZip('Drawing the cover');
    try {
      const inShop = (p: PartId) => (only ? plan.assign[p] === only : true), sel = cuts.filter((c) => inShop(c.part)), joints = sel.reduce((a, c) => a + c.joints, 0), extras: Item[] = [];
      const image = await shareCard(body, recipe, app.maker, tall(body.m.height, units)).catch(() => undefined);
      if ((plan.joint === 'key' || plan.joint === 'pin') && joints) { const r = (await ask({ t: 'joint', kind: plan.joint, tol: plan.tol }).done)[0]; if (r && 'solid' in r) extras.push(spare(`${plan.joint === 'key' ? 'Bow-tie key' : 'Pin'} - print ${joints + 2}`, r.solid)); }
      const [n25, n40] = plan.anchors !== false ? [0, 0] : loops(rigFor(body), { ...recipe, parts: Object.fromEntries(Object.entries(recipe.parts).map(([k, c]) => [k, inShop(k as PartId) ? c : { ...c, file: undefined }])) });
      for (const [n, w] of [[n25, 25], [n40, 40]] as const) if (n) { const r = (await ask({ t: 'joint', kind: w === 25 ? 'loop25' : 'loop40', tol: plan.tol }).done)[0]; if (r && 'solid' in r) extras.push(spare(`Strap loop ${w} mm - print ${n}`, r.solid)); }
      setZip('Packing the files'); await new Promise((r) => setTimeout(r, 30));
      const colors = [recipe.colors.primary, recipe.colors.secondary, recipe.colors.trim, recipe.colors.glow];
      const zip = kitZip({ title: recipe.name, cut: sel, colors, extras, guide: guideHtml({ recipe, body, cut: sel, plan, est, image, material: mat.name, checks: useBuild.getState().checks }), csv: csv(sel, est, (p) => shopOf(p as PartId)?.name ?? 'Me'), set: (p) => setOf(p.part), folder: (p) => `STL/${PARTS[p.part].group}/${PARTS[p.part].label}${p.side === 'C' ? '' : ` ${sideName(p.side)}`}` });
      const ok = await saveFile(`${recipe.name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Suit'}${only ? ' print order' : ' kit'}.zip`, zip, 'application/zip');
      app.say(ok ? 'Kit downloaded' : 'The kit was not saved');
    } catch (e) { app.say(`The kit could not be made: ${(e as Error).message}`); }
    setZip('');
  };
  const brief = (id: string) => { const s = shops.find((x) => x.id === id)!, q = quotes.find((x) => x.s.id === id)!.q, l = pieces.filter((p) => plan.assign[p.part] === id); return `Print request: ${recipe.name}\n\n${l.length} pieces in ${mat.name}, ${FINISHES[plan.finish].toLowerCase()}. ${plan.set.layer} mm layers.\nAbout ${kg(q.grams)} and ${hrs(q.hours)} of printing. Largest piece ${Math.max(...l.map((p) => Math.max(...p.size))).toFixed(0)} mm.\nPlease print at 100% scale, in the orientation of the files. They contain fitted joints.\n\n${l.map((p) => `${p.code}  ${p.size.map((x) => Math.round(x)).join(' x ')} mm, ${setOf(p.part).walls} walls, ${Math.round(setOf(p.part).infill * 100)}% infill`).join('\n')}\n${note ? `\n${note}\n` : ''}\nCould you confirm price and delivery date${s.sample ? '' : `, ${s.name}`}?`; };

  return (
    <section className="wrap print">
      <header className="print-head"><div><h1>Print {recipe.name}</h1><p className="lead">Fitted to {whose(body)}, {tall(body.m.height, units)}. <a href="#studio-cut">Change how it is cut</a></p></div>
        <div className="totals" aria-live="polite">{busy ? <Busy>Cutting plate {total - left + 1} of {total}</Busy> : <><div className="sum"><b>{M(home.total + outside)}</b><span>{outside ? `${M(home.total)} at home, ${M(outside)} sent out` : 'if you print it all yourself'}</span></div><div><b>{kg(all.grams)}</b><span>{pieces.length} pieces</span></div><div><b>{hrs(all.hours)}</b><span>{homeP.length ? `${Math.max(1, Math.ceil(days))} days on ${machines} ${machines === 1 ? 'printer' : 'printers'}` : 'nothing to print at home'}</span></div></>}</div></header>
      {error && <p className="alert"><Icon n="warn" />{error}</p>}
      <Shapes />
      <div className="print-grid">
        <div>
          <h2>Who prints what</h2>
          <div className="row"><button className="btn small" onClick={() => assign(ids, '')}>All at home</button><button className="btn small" disabled={!target || busy} onClick={() => assign(ids.filter((p) => p !== 'crest' && count(p) > 1), target)}>Send out what needs seams</button><button className="btn small" disabled={!target} onClick={() => assign(ids, target)}>Send everything out</button></div>
          <ul className="plist">{ids.map((id) => { const l = cutsOf(id).flatMap((c) => c.pieces), e = sum(l.map((p) => est.get(p.code)!)), s = shopOf(id), ready = l.filter((p) => (plan.done[p.code] ?? 0) >= 1).length; return (
            <li key={id} className={openPart === id ? 'open' : ''}>
              <button className="pname" aria-expanded={openPart === id} onClick={() => setOpen(openPart === id ? null : id)}><b>{PARTS[id].label}{!PARTS[id].lr ? '' : cfg(recipe, id).one ? `, ${cfg(recipe, id).one === 'L' ? 'left' : 'right'} only` : ', pair'}</b><span>{l.length ? `${l.length} ${l.length === 1 ? 'piece' : 'pieces'}, ${kg(e.grams)}, ${hrs(e.hours)}${ready ? `, ${ready} printed` : ''}` : 'cutting'}</span></button>
              <span className="pcost">{s ? '' : l.length ? M(e.total) : ''}</span>
              <select aria-label={`Who prints the ${PARTS[id].label.toLowerCase()}`} id={`as-${id}`} value={s ? s.id : ''} onChange={(ev) => assign([id], ev.target.value)}><option value="">Me</option>{shops.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              {openPart === id && <div className="pieces"><p className="note">{whyFor(id)}</p>{l.map((p) => { const st = plan.done[p.code] ?? 0; return <div key={p.code}><span className="tape">{p.code}</span><span>{p.size.map((x) => Math.round(x)).join(' × ')} mm, {kg(est.get(p.code)!.grams)}, {hrs(est.get(p.code)!.hours)}{p.fits ? '' : ', does not fit'}. {setOf(p.part).walls} walls, {Math.round(setOf(p.part).infill * 100)}% infill</span><select aria-label={`Progress of ${p.code}`} value={st} onChange={(ev) => setPlan({ done: { ...plan.done, [p.code]: +ev.target.value as Stage4 } })}>{STAGES.map((t, i) => <option key={t} value={i}>{t}</option>)}</select></div>; })}</div>}
            </li>); })}</ul>
          {doneN > 0 && <div className="meter"><b>{doneN} of {pieces.length} pieces printed</b><span style={{ width: `${(doneN / pieces.length) * 100}%` }} /></div>}
          <h2>Shopping list</h2>
          <table className="fit shop"><tbody>{shopping(rigFor(body), recipe, cuts, plan.joint, plan.anchors !== false).map((s) => <tr key={s.name}><th scope="row">{s.name}<small>{s.why}</small></th><td>{s.qty}</td></tr>)}</tbody></table>
        </div>
        <aside>
          <button className="btn main full" disabled={busy || !!zipping || !pieces.length} onClick={() => void download()}><Icon n="down" />{zipping || 'Download the build kit'}</button>
          {ids.some((p) => recipe.parts[p]?.file?.from) && <p className="note"><a href="#studio-check">Check it first</a>: can you get in, move, see and carry it?</p>}
          <p className="note">STL per piece, one 3MF with colours and settings, the joints, a parts list and a build guide you can print. Everything is at real size and lies ready on the bed.</p>
          {quotes.map(({ s, q }) => <div className="quote" key={s.id}><h3>{s.name}</h3><p className="note">{s.place}, {s.country}. {s.sample ? 'Example shop, nothing is sent.' : ''}</p>{ids.some((p) => plan.assign[p] === s.id && recipe.parts[p]?.file) && <p className="note">Includes files you brought. Check that their licence lets a shop print them for you.</p>}{q.problem && <p className="alert"><Icon n="warn" />{q.problem}</p>}
            <dl><div><dt>Printing, {q.pieces} pieces</dt><dd>{M(q.print)}</dd></div><div><dt>Setup</dt><dd>{M(q.setup)}</dd></div>{q.finishing > 0 && <div><dt>{FINISHES[plan.finish]}</dt><dd>{M(q.finishing)}</dd></div>}{q.topUp > 0 && <div><dt>Up to the minimum order</dt><dd>{M(q.topUp)}</dd></div>}<div><dt>Shipping</dt><dd>{M(q.shipping)}</dd></div><div className="tot"><dt>Estimate</dt><dd>{M(q.total)}</dd></div></dl><p>About {q.days} days.</p>
            <div className="row"><button className="btn small" onClick={async () => app.say((await copy(brief(s.id))) ? 'Request copied' : 'Copying was blocked')}><Icon n="copy" s={18} />Copy request</button><button className="btn small" disabled={busy || !!zipping} onClick={() => void download(s.id)}><Icon n="down" s={18} />Files for them</button>{online && !s.sample && !s.mine && <button className="btn small" onClick={() => void requestPrint({ partner: s.id, title: recipe.name, parts: ids.filter((p) => plan.assign[p] === s.id), codes: pieces.filter((p) => plan.assign[p.part] === s.id).map((p) => p.code), quote: q, note }).then(() => app.say('Request sent'), (e: Error) => app.say(e.message))}>Send request</button>}</div></div>)}
          {quotes.length > 0 && <><Seg wrap label="Finish" value={plan.finish} options={FINISHES as Record<FinishId, string>} onChange={(finish) => setPlan({ finish })} /><label className="field">Note for the shop<textarea id="p-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label></>}
          {!quotes.length && <p className="note">Too big, or no time? Set a piece to a print shop in the list, or <a href="#shops">compare shops</a>.</p>}
          <h2>When do you need it?</h2>
          <label className="field">Date of the event<input id="due" type="date" value={plan.due} onChange={(e) => setPlan({ due: e.target.value })} /></label>
          {!busy && <p className={due ? (slack < 0 ? 'alert' : 'okay') : 'note'}>{due ? (slack < 0 ? <><Icon n="warn" />{-slack} {slack === -1 ? 'day' : 'days'} short. {homeP.length && days > 4 ? 'Send the biggest plates out or borrow a second printer.' : 'Make fewer pieces: try "Weekend build" in the studio.'}</> : slack === 0 ? <><Icon n="check" />Start today.</> : <><Icon n="check" />Start printing by {new Date(+due - need * DAY).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}.</>) : null} Counted: {Math.ceil(printDays)} {Math.ceil(printDays) === 1 ? 'day' : 'days'} printing, {paintDays} for sanding and paint at two hours a day, 2 to test.</p>}
          <h2>Material</h2>
          <div className="styles" role="group" aria-label="Material">{MATERIALS.map((m) => <button key={m.id} aria-pressed={m.id === mat.id} onClick={() => setPlan({ material: m.id })}><b>{m.name}</b><span>{m.note}</span></button>)}</div>
          <label className="check"><input type="checkbox" id="each" checked={plan.each !== false} onChange={(e) => setPlan({ each: e.target.checked })} /><span>Walls and infill per piece, by what it has to take</span></label>{plan.each !== false && <p className="note">Knees and boots get more, helmet and shoulders stay light. The 3MF carries these settings for PrusaSlicer. For other slicers they are in the build guide. The sliders below are what every piece gets at least.</p>}
          <Rule label="Infill" min={5} max={40} major={5} value={Math.round(plan.set.infill * 100)} show={`${Math.round(plan.set.infill * 100)}%`} onChange={(v) => setPlan({ set: { ...plan.set, infill: v / 100 } })} /><Rule label="Walls" min={2} max={6} major={1} value={plan.set.walls} show={String(plan.set.walls)} onChange={(walls) => setPlan({ set: { ...plan.set, walls } })} />
          <Seg label="Layer height" value={String(plan.set.layer)} options={[['0.2', '0.2 mm, less sanding'], ['0.28', '0.28 mm, faster']]} onChange={(v) => setPlan({ set: { ...plan.set, layer: +v as 0.2 | 0.28 } })} />
          <h2>Printers</h2><PrinterPicker />
          <p className="note">Estimates come from the real volume and surface of every piece, tree supports included. Ordinary grid supports take two to three times as much plastic. Fine relief prints slower, so trust your slicer for the hours. Filament at {M(mat.perKg)} per kg, power at {M(rates.kwh)} per kWh. <a href="#workshop">Change prices</a></p>
        </aside>
      </div>
    </section>
  );
}
