import { useMemo, useRef, useState } from 'react';
import { compareFit } from '../engine/refit';
import { activeParts, PARTS } from '../engine/parts';
import { STYLES } from '../engine/recipe';
import type { PoseId } from '../engine/body';
import { setLike } from '../api';
import { tall, useApp } from '../store';
import type { Stage } from '../three/stage';
import { StageView } from '../three/StageView';
import { Icon, Seg } from './bits';
import { Card } from './Discover';
import { FitTable } from './Fit';
import { Moves } from './Moves';
import { go } from './route';
import { useDesigns } from './useData';
import { ShareDialog } from './Share';

export function SuitPage({ id }: { id: string }) {
  const { list } = useDesigns(), me = useApp((s) => s.body()), { liked, saved, toggle, open, units } = useApp(), [who, setWho] = useState<'me' | 'maker'>('me'), [pose, setPose] = useState<PoseId | 'live'>('live'), stage = useRef<Stage | null>(null), [share, setShare] = useState(false);
  const d = list.find((x) => x.id === id), rows = useMemo(() => (d ? compareFit(d.body, me, d.recipe) : []), [d, me]);
  if (!d) return <section className="wrap empty"><h2>{list.length ? 'This suit is not here any more' : 'Loading the suit'}</h2>{list.length > 0 && <a className="btn main" href="#discover">Back to all suits</a>}</section>;
  const origin = { id: d.id, name: d.name, by: d.by, body: d.body }, parent = list.find((x) => x.id === d.remixOf), kids = list.filter((x) => x.remixOf === d.id), like = liked.includes(d.id), keep = saved.includes(d.id), parts = activeParts(d.recipe);
  return (
    <>
      <section className="split">
        <StageView ref={stage} body={who === 'me' ? me : d.body} recipe={d.recipe} pose={pose === 'live' ? undefined : pose} alive entrance={d.id} spin={0.6} label={d.name}>
          <div className="stage-bar"><Seg label="Whose body" value={who} options={{ me: `On me, ${tall(me.m.height, units)}`, maker: `On ${d.by}, ${tall(d.body.m.height, units)}` }} onChange={setWho} /><Seg label="Pose" value={pose} options={[['live', 'Alive'], ['hero', 'Pose'], ['sit', 'Sit'], ['reach', 'Reach']]} onChange={(v) => { setPose(v); if (v === 'live') stage.current?.play('idle'); }} /><Moves stage={stage} name={d.name} onPlay={() => setPose('live')} /></div>
        </StageView>
        <div className="panel suit">
          <h1>{d.name}</h1>
          <p className="by">By {d.by}{d.sample ? ' (example maker)' : ''}. {STYLES[d.recipe.style].label} style, {parts.reduce((a, p) => a + (PARTS[p].lr && !d.recipe.parts[p]?.one ? 2 : 1), 0)} plates.{parent && <> Remixed from <a href={`#suit-${parent.id}`}>{parent.name}</a>.</>}</p>
          <p className="story">{d.story}</p>
          <button className="btn main full" onClick={() => { open(d.recipe, origin); go('studio'); }}><Icon n="studio" />Make it mine</button>
          <div className="row three"><button className="btn" aria-pressed={like} onClick={() => { toggle('liked', d.id); void setLike(d.id, !like).catch(() => undefined); }}><Icon n="heart" fill={like} />{d.likes + (like ? 1 : 0)}</button><button className="btn" aria-pressed={keep} onClick={() => toggle('saved', d.id)}><Icon n="save" fill={keep} />{keep ? 'Saved' : 'Save'}</button><button className="btn" onClick={() => setShare(true)}><Icon n="share" />Share</button></div>
          <h2>How it changes for you</h2>
          <FitTable rows={rows} by={d.by} />
          {kids.length > 0 && <><h2>Remixes</h2><div className="cards two">{kids.map((k) => <Card key={k.id} d={k} />)}</div></>}
        </div>
      </section>
      {share && <ShareDialog recipe={d.recipe} body={d.body} by={d.by} close={() => setShare(false)} />}
    </>
  );
}
