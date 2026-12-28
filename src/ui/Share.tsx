import { useEffect, useState } from 'react';
import type { Body } from '../engine/measures';
import { encodeRecipe, type Recipe } from '../engine/recipe';
import { refsOf } from '../engine/import';
import { online, publish } from '../api';
import type { Design } from '../data/community';
import { shareCard } from '../three/thumbs';
import { tall, uid, useApp } from '../store';
import { Busy, Check, copy, Dialog, Icon, saveFile } from './bits';
import { go } from './route';

export function ShareDialog({ recipe, body, by, close, own }: { recipe: Recipe; body: Body; by: string; close: () => void; own?: boolean }) {
  const app = useApp(), [img, setImg] = useState(''), code = encodeRecipe(recipe), base = location.protocol.startsWith('http') ? location.href.split('#')[0] : '', link = __SINGLE__ ? `r-${code}` : `${base}#r-${code}`; // a preview has no address of its own, so it shares the code
  const [name, setName] = useState(recipe.name), [maker, setMaker] = useState(app.maker), [story, setStory] = useState(''), [tags, setTags] = useState(''), [mine, setMine] = useState(true), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const t = setTimeout(() => void shareCard(body, recipe, by || app.maker, tall(body.m.height, app.units)).then(setImg, () => setImg('x')), 60); return () => clearTimeout(t); }, []);
  const send = async () => {
    if (!maker.trim()) { setErr('Fill in your maker name first.'); return; }
    setBusy(true); setErr('');
    const r = { ...recipe, name: name.trim() || recipe.name };
    const d: Design = { id: uid(), name: r.name, by: maker.trim(), body: { ...body, name: maker.trim(), scan: undefined }, sharesBody: mine, story: story.trim(), tags: tags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 6), recipe: r, created: new Date().toISOString(), likes: 0, remixes: 0, builds: 0, week: { likes: 0, remixes: 0, builds: 0 }, remixOf: app.origin?.id, mine: true };
    try { if (online) d.id = await publish(d); app.set({ mine: [d, ...app.mine], maker: maker.trim() }); app.edit({ name: r.name }); app.say(online ? 'Shared with the community' : 'Added to your suits on this device'); close(); go(`suit-${d.id}`); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const native = typeof navigator.share === 'function';
  return (
    <Dialog title={`Share ${recipe.name}`} onClose={close} wide>
      <div className="share">
        <div className="share-pic">{img && img !== 'x' ? <img src={img} alt={`Picture of ${recipe.name}`} /> : img ? <p className="note">The picture could not be drawn.</p> : <Busy>Drawing the picture</Busy>}</div>
        <div>
          <h3>Send a link</h3>
          <p className="note">The whole suit is in the link, {code.length} characters. Whoever opens it gets it rebuilt on their own body. Your measurements are not in it.{refsOf(recipe).length > 0 && ' Nor are your model files: only their names, how they sit and your colours. The other person needs their own copy.'}</p>
          <div className="row"><button className="btn main" onClick={async () => app.say((await copy(link)) ? (__SINGLE__ ? 'Code copied. Paste it under the gear icon.' : 'Link copied') : 'Copying was blocked. Select the code below instead.')}><Icon n="copy" />{__SINGLE__ ? 'Copy code' : 'Copy link'}</button>
            {native && <button className="btn" onClick={() => void navigator.share({ title: recipe.name, url: link }).catch(() => undefined)}><Icon n="share" />Send</button>}
            {img.startsWith('data:') && <button className="btn" onClick={() => void saveFile(`${recipe.name}.png`, img, 'image/png')}><Icon n="down" />Picture</button>}</div>
          <label className="field">Share code<input id="share-code" readOnly value={`r-${code}`} onFocus={(e) => e.target.select()} /></label>
          {own && <><h3>Put it in the community</h3>
            <div className="two"><label className="field">Suit name<input id="s-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label><label className="field">Your maker name<input id="s-maker" value={maker} maxLength={40} onChange={(e) => setMaker(e.target.value)} /></label></div>
            <label className="field">What should people know?<textarea id="s-story" rows={3} maxLength={600} value={story} onChange={(e) => setStory(e.target.value)} placeholder="Who is this character? What was hard to print?" /></label>
            <label className="field">Tags, separated by commas<input id="s-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="fantasy, light, summer" /></label>
            <Check on={mine} onChange={setMine}>Share my proportions, so people with the same build can find it. Otherwise only my height is shown.</Check>
            {err && <p className="alert"><Icon n="warn" />{err}</p>}
            <button className="btn main full" disabled={busy} onClick={() => void send()}>{online ? 'Share with everyone' : 'Add to my suits'}</button>
            {!online && <p className="note">No community server is connected yet, so it stays on this device. The link above works for anyone.</p>}</>}
        </div>
      </div>
    </Dialog>
  );
}
