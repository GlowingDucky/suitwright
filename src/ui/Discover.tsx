import { useEffect, useMemo, useRef, useState } from 'react';
import { type Design, popularScore, type SortId, SORTS, trendScore } from '../data/community';
import { online } from '../api';
import { compareFit, likeness } from '../engine/refit';
import { type Frame, reestimate } from '../engine/measures';
import { PARTS } from '../engine/parts';
import { STYLES, type StyleId } from '../engine/recipe';
import { cm, tall, useApp } from '../store';
import type { Stage } from '../three/stage';
import { StageView } from '../three/StageView';
import { Icon, Rule, Seg, Tape } from './bits';
import { Moves } from './Moves';
import { go } from './route';
import { useDesigns, usePicture } from './useData';

const pct = (x: number) => `${x >= 1 ? '+' : '−'}${Math.abs(Math.round((x - 1) * 100))}%`;

export function Card({ d }: { d: Design }) {
  const { liked, toggle, units } = useApp(), ref = useRef<HTMLElement>(null), [seen, setSeen] = useState(false), src = usePicture(d.id, d.body, d.recipe, seen), on = liked.includes(d.id);
  useEffect(() => { const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); o.disconnect(); } }, { rootMargin: '300px' }); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return (
    <article className="card" ref={ref}>
      <a href={`#suit-${d.id}`} aria-label={`${d.name}, made by ${d.by} at ${tall(d.body.m.height, units)}`}>
        <div className="card-pic">{src ? <img src={src} alt="" loading="lazy" /> : <span className="card-wait" />}</div>
        <Tape className="card-name">{d.name}</Tape>
      </a>
      <div className="card-foot">
        <span>{d.by}, {tall(d.body.m.height, units)}</span>
        <button className="like" aria-pressed={on} aria-label={`Like ${d.name}`} onClick={() => toggle('liked', d.id)}><Icon n="heart" s={18} fill={on} />{d.likes + (on ? 1 : 0)}</button>
      </div>
      {d.builds > 0 && <p className="card-builds">Built {d.builds} {d.builds === 1 ? 'time' : 'times'}{d.remixes ? `, remixed ${d.remixes}` : ''}</p>}
    </article>
  );
}

const FRAMES: Record<Frame, string> = { broad: 'Broad shoulders', even: 'Even', curved: 'Fuller hips' };

function Hero({ picks }: { picks: Design[] }) {
  const { setBody, open, units } = useApp(), body = useApp((s) => s.body()), [i, setI] = useState(0), d = picks[i] ?? picks[0], [spin, setSpin] = useState(0.7), stage = useRef<Stage | null>(null);
  const rows = useMemo(() => compareFit(d.body, body, d.recipe), [d, body]), chest = rows.find((r) => r.id === 'chest')!, leg = rows.find((r) => r.id === 'shin') ?? rows[rows.length - 1], bad = rows.filter((r) => r.verdict !== 'fine').length;
  return (
    <section className="hero">
      <StageView ref={stage} className="hero-stage" body={body} recipe={d.recipe} alive entrance={d.id} spin={spin} label={`${d.name} fitted to your height`} angle={20} shift={0.17}>
        <div className="hero-picks" role="group" aria-label="Try another suit">{picks.map((p, k) => <HeroPick key={p.id} d={p} on={k === i} pick={() => { setI(k); setSpin(0.7); }} />)}</div>
        <div className="hero-moves"><Moves stage={stage} name={d.name} onPlay={() => setSpin(0)} /></div>
      </StageView>
      <div className="hero-copy">
        <h1>Armour made to your measurements</h1>
        <p className="lead">Pick a suit. Suitwright rebuilds it on your body, cuts it to fit your printer and shows you how it all goes together.</p>
        <div className="hero-panel">
          <Rule big label="Your height" value={body.m.height} min={1400} max={2100} step={10} show={tall(body.m.height, units)} onChange={(v) => { setSpin(0); setBody(reestimate(body, { height: v, weight: Math.round((body.weight / (body.m.height / 1000) ** 2) * (v / 1000) ** 2) })); }} />
          <Seg label="Your build" value={body.frame} options={FRAMES} onChange={(frame) => setBody(reestimate(body, { frame }))} />
          <p className="hero-fit" aria-live="polite">
            {d.by} made <b>{d.name}</b> at {tall(d.body.m.height, units)}. On you the chest changes {pct(chest.w)} in width and {pct(chest.d)} in depth, the shins {pct(leg.l)} in length. The walls stay {d.recipe.wall} mm.
            {bad > 0 && <> Scaled by height alone, {bad} of {rows.length} pieces would pinch or rattle.</>}
          </p>
        </div>
        <div className="row"><button className="btn main" onClick={() => go('body')}><Icon n="body" />Measure my body</button><button className="btn on-mat" onClick={() => go('create-ai')}><Icon n="spark" />Design with AI</button><button className="btn on-mat" onClick={() => { open(d.recipe, { id: d.id, name: d.name, by: d.by, body: d.body }); go('studio'); }}><Icon n="studio" />Open in studio</button></div>
      </div>
    </section>
  );
}
function HeroPick({ d, on, pick }: { d: Design; on: boolean; pick: () => void }) { const src = usePicture(d.id, d.body, d.recipe); return <button aria-pressed={on} aria-label={d.name} title={d.name} onClick={pick}>{src && <img src={src} alt="" />}</button>; }

export function Discover() {
  const { list, error } = useDesigns(), me = useApp((s) => s.body()), saved = useApp((s) => s.saved), mine = useApp((s) => s.mine), [sort, setSort] = useState<SortId>('trending'), [style, setStyle] = useState<StyleId | 'all'>('all'), [q, setQ] = useState('');
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    let l = list.filter((d) => (style === 'all' || d.recipe.style === style) && (!t || [d.name, d.by, d.story, ...d.tags, STYLES[d.recipe.style].label].join(' ').toLowerCase().includes(t)));
    if (sort === 'saved') l = l.filter((d) => saved.includes(d.id)); if (sort === 'mine') l = l.filter((d) => mine.includes(d));
    const by: Record<SortId, (d: Design) => number> = { trending: (d) => trendScore(d), popular: popularScore, new: (d) => +new Date(d.created), alike: (d) => likeness(d.body, me), saved: popularScore, mine: (d) => +new Date(d.created) };
    return l.sort((a, b) => by[sort](b) - by[sort](a));
  }, [list, style, q, sort, me, saved, mine]);
  const picks = useMemo(() => [...list].sort((a, b) => trendScore(b) - trendScore(a)).slice(0, 5), [list]);
  return (
    <>
      {picks.length > 0 && <Hero picks={picks} />}
      <section className="feed wrap" id="suits">
        <div className="feed-head"><h2>Find a suit to start from</h2>{!online && <p className="note">The suits are real and buildable. Their makers and counts are examples until a community server is connected.</p>}</div>
        <div className="feed-tools"><Seg label="Sort suits" value={sort} options={SORTS} onChange={setSort} /><input type="search" id="q" aria-label="Search suits" placeholder="Search by name, maker or tag" value={q} onChange={(e) => setQ(e.target.value)} />
          <select id="style" aria-label="Style" value={style} onChange={(e) => setStyle(e.target.value as StyleId)}><option value="all">All styles</option>{Object.entries(STYLES).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select></div>
        {error && <p className="alert"><Icon n="warn" />The community did not load: {error}</p>}
        {sort === 'alike' && <p className="note">Closest first to your proportions: {cm(me.m.chest, useApp.getState().units)} chest, {cm(me.m.waist, useApp.getState().units)} waist, {cm(me.m.hip, useApp.getState().units)} hips at {tall(me.m.height, useApp.getState().units)}.</p>}
        {shown.length ? <div className="cards">{shown.map((d) => <Card key={d.id} d={d} />)}</div> : <div className="empty"><p>{sort === 'saved' ? 'Nothing saved yet. Open a suit and choose Save.' : sort === 'mine' ? 'You have not shared a suit yet. Open the studio and choose Share.' : 'No suit matches. Try another word or style.'}</p></div>}
      </section>
      <How />
    </>
  );
}

const HOW = import.meta.glob('../assets/how/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const pic = (n: string) => Object.entries(HOW).find(([k]) => k.endsWith(`/${n}.jpg`))?.[1];
function How() {
  const S: [string, string, string, string, string][] = [
    ['fit', 'It is rebuilt, not stretched', 'A normal file is a finished shape, so scaling it also scales the walls, magnets and strap slots. Here a suit is a recipe. Width, depth and length change per piece, and a 6 mm magnet hole stays 6 mm.', 'Measure my body', 'body'],
    ['cut', 'Big pieces are cut to your bed', `Give your printer and every plate is split into as few parts as possible. Each one lies flat with the least support, and carries its own code on the inside, like ${PARTS.chest.code}-2.`, 'See the cuts', 'studio-cut'],
    ['inside', 'The joints are built in', 'Bow-tie keys, pins, magnets or bolts are modelled into the inside of the wall, so pieces line up by themselves and the outside stays clean.', 'Choose a joint', 'studio-cut'],
    ['move', 'You can check that you can sit', 'Suitwright bends elbows, knees and hips until two plates collide and tells you the angle. If you cannot reach your mouth, it trims the pieces that are in the way.', 'Test movement', 'studio-move'],
  ];
  return <section className="how"><div className="wrap"><h2>What happens after you pick one</h2>{S.map(([id, h, t, a, to]) => <div className="how-row" key={id}><div className="how-pic">{pic(id) && <img src={pic(id)} alt="" loading="lazy" />}</div><div><h3>{h}</h3><p>{t}</p><a className="link" href={`#${to}`}>{a}</a></div></div>)}</div></section>;
}
