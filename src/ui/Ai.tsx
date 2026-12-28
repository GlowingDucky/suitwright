import { useEffect, useRef, useState } from 'react';
import { addPictures, askText, change, dropPicture, look, paste, pick, start, stop, useAi, type Version } from '../ai/designer';
import { AI_PIECES } from '../ai/lines';
import { LIMITS } from '../ai/connect';
import { PARTS } from '../engine/parts';
import { isOn } from '../engine/recipe';
import { tall, useApp } from '../store';
import type { Stage } from '../three/stage';
import { StageView } from '../three/StageView';
import { picture } from '../three/thumbs';
import { Busy, copy, Icon, Seg } from './bits';
import { Moves } from './Moves';
import { go } from './route';

const IDEAS = ['Lighthouse keeper in a storm', 'Beekeeper knight, honeycomb', 'Cave climber, worn orange', 'Orchid queen in porcelain'];
const TWEAKS: [string, string][] = [['Look at it and improve it', ''], ['More face in the helmet', 'Give the helmet a stronger face: clearer eyes, brow and jaw, with real volume.'], ['Calmer', 'Make it calmer: fewer and larger shapes, more empty surface, keep the idea.'], ['Heavier shoulders', 'Make the shoulders bigger and more striking, and let the upper arms follow.'], ['Other colours', 'Keep every shape. Choose a new set of colours that tells the same story better.']];

/** Idea in, armour out. Used on the Create page and on the AI page itself. */
export function Prompt({ again, onStart }: { again?: boolean; onStart?: () => void }) {
  const { ai, words, follow, pictures, only, busy } = useAi(), [bad, setBad] = useState(false), [some, setSome] = useState(only.length > 0), pic = pictures.length > 0, empty = !words.trim() && !pic;
  useEffect(look, []);
  const load = async (l: File[]) => { if (l.length) setBad(!(await addPictures(l))); }, images = (l: FileList) => [...l].filter((q) => q.type.startsWith('image/'));
  const send = () => { if (empty || busy || !ai || (some && !only.length)) return; onStart?.(); start(); };
  return (
    <form className="ask" onSubmit={(e) => { e.preventDefault(); send(); }} onPaste={(e) => { const l = images(e.clipboardData.files); if (l.length) { e.preventDefault(); void load(l); } }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const l = images(e.dataTransfer.files); if (l.length) { e.preventDefault(); void load(l); } }}>
      <label className="field" htmlFor="ai-words">What should it look like?</label>
      <textarea id="ai-words" rows={3} maxLength={LIMITS.words} value={words} placeholder="Who wears it, what is it made of, what mood does it have?" onChange={(e) => useAi.setState({ words: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
      {empty && <div className="chipset" aria-label="Ideas">{IDEAS.map((t) => <button type="button" key={t} className="btn small" onClick={() => useAi.setState({ words: t })}>{t}</button>)}</div>}
      {ai !== null && !(ai && !ai.pictures) && <>
        <div className="reel">{pictures.map((q, i) => <span key={q.url}><img src={q.url} alt={`Your picture ${i + 1}`} /><button type="button" className="x" aria-label={`Remove picture ${i + 1}`} onClick={() => dropPicture(q.url)}><Icon n="close" s={14} /></button></span>)}{pictures.length < 4 && <label className={pic ? 'more' : 'btn'}><Icon n="pic" />{pic ? <span>Add</span> : 'Add pictures'}<input type="file" multiple hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { void load([...(e.target.files ?? [])]); e.target.value = ''; }} /></label>}</div>
        {pic && <div><Seg label="What to do with the pictures" value={follow} options={{ mood: 'Take the mood', close: 'Follow my design' }} onChange={(v) => useAi.setState({ follow: v })} /><p className="note">{follow === 'mood' ? 'Colours, material and feeling. The armour itself is new.' : 'For a sketch or design of your own, also from several sides. The AI keeps to its shapes and colours.'}</p></div>}</>}
      <Seg label="How much of it" value={some ? 'some' : 'all'} options={{ all: 'Full suit', some: 'Only some pieces' }} onChange={(v) => { setSome(v === 'some'); if (v === 'all') useAi.setState({ only: [] }); }} />
      {some && <div className="chipset" role="group" aria-label="Pieces to design">{AI_PIECES.map((p) => <button type="button" key={p} className="btn small" aria-pressed={only.includes(p)} onClick={() => useAi.setState({ only: only.includes(p) ? only.filter((q) => q !== p) : [...only, p] })}>{PARTS[p].label}</button>)}</div>}
      {bad && <p className="alert"><Icon n="warn" />This picture cannot be opened. Use a JPG, PNG or WebP.</p>}
      {ai === null ? <ByHand empty={empty} onStart={onStart} /> : <>
        <button className="btn main big" disabled={empty || !!busy || !ai || (some && !only.length)}><Icon n="spark" />{again ? 'Design another set' : 'Design my armour'}</button>
        <p className="note">{ai?.via === 'server' ? 'Your words and picture go through this site to Claude. Suitwright does not keep them.' : 'Your words and picture go to Claude and count towards your own Claude plan. The first time, Claude asks if that is all right.'} It designs something new. For the real depth of a sculpture, <a href="#create-sculpt">sculpt from pictures</a>.</p></>}
    </form>
  );
}

/** Without a connection it still works, by way of whatever AI chat somebody already uses. */
function ByHand({ empty, onStart }: { empty: boolean; onStart?: () => void }) {
  const [text, setText] = useState(''), say = useApp((s) => s.say), pic = useAi((s) => s.pictures.length > 0), box = useRef<HTMLTextAreaElement>(null), [show, setShow] = useState('');
  return (
    <div className="byhand"><h3>Use your own AI chat</h3><p className="note">This copy of Suitwright has no AI connected, so you carry the question over yourself. It takes two copies and pastes.</p>
      <ol><li><button type="button" className="btn small" disabled={empty} onClick={async () => { const t = askText(); if (await copy(t)) say('Question copied'); else { setShow(t); setTimeout(() => box.current?.select(), 50); } }}><Icon n="copy" s={16} />Copy the question</button>{show && <textarea ref={box} readOnly rows={3} value={show} aria-label="The question" />}</li><li>Paste it in your AI chat{pic ? ' and add your pictures there' : ''}.</li><li><label className="field" htmlFor="ai-answer">Paste the whole answer here</label><textarea id="ai-answer" rows={3} value={text} onChange={(e) => setText(e.target.value)} /><button type="button" className="btn main" disabled={!text.includes('{')} onClick={() => { onStart?.(); paste(text); }}>Build it</button></li></ol>
    </div>
  );
}

export function AiPage() {
  const { ai, busy, last, versions, at, done, error, draft } = useAi(), app = useApp(), { recipe, units } = app, body = useApp((s) => s.body()), stage = useRef<Stage | null>(null), [words, setWords] = useState(''), [more, setMore] = useState(false);
  const mine = draft !== '' && app.draftId === draft, have = mine && versions.length > 0, wanted = useAi((s) => s.only), missing = AI_PIECES.filter((p) => !isOn(recipe, p) && (!wanted.length || wanted.includes(p))), on = AI_PIECES.filter((p) => isOn(recipe, p)).length, told = !!done?.note;
  useEffect(look, []);
  useEffect(() => { if (last && busy) { const t = setTimeout(() => stage.current?.suitUp(last.id), 70); return () => clearTimeout(t); } }, [last?.n]);
  const was = useRef(busy); useEffect(() => { if (was.current?.kind === 'new' && !busy && have) stage.current?.play('fitcheck'); was.current = busy; }, [busy]);
  const status = !busy ? '' : !busy.writing ? (busy.kind === 'new' ? 'Thinking about your idea' : 'Looking at the suit') : busy.kind === 'new' ? `${PARTS[busy.pieces[busy.pieces.length - 1]].label} is on, ${busy.pieces.length} ${busy.pieces.length === 1 ? 'piece' : 'pieces'} so far` : `${PARTS[busy.pieces[busy.pieces.length - 1]].label} changed`;
  return (
    <section className="split ai">
      <StageView ref={stage} body={body} recipe={busy || have ? recipe : null} alive label={have ? `${recipe.name} on ${body.name}` : `The body the armour is made for, ${body.name}`} focus={null}>
        {busy && <div className="how-to" aria-hidden="true"><b>{recipe.name === 'New design' ? 'Designing' : recipe.name}</b> {status}</div>}
        {have && !busy && <div className="stage-bar"><Moves stage={stage} name={recipe.name} /></div>}
      </StageView>
      <div className="panel">
        <a className="link" href="#create">All ways to create</a>
        <h1 className="panel-h1">{busy || have ? recipe.name : 'Describe your armour'}</h1>
        <p className="by">Fitted to {body.name === 'Me' ? 'you' : body.name}, {tall(body.m.height, units)}. <a href="#body">Change body</a></p>
        {busy && <><Busy>{status}</Busy><p className="note">{busy.writing ? 'You can turn the suit while it is being made.' : 'This can take a minute. The first plate appears as soon as it is drawn.'}</p><button className="btn" onClick={stop}>Stop</button></>}
        {error && <p className="alert"><Icon n="warn" />{error.text}{error.kept && error.code !== 'said' ? ' What arrived is on the suit.' : ''}</p>}
        {!busy && have && ai && at === versions[versions.length - 1].id && missing.length > 0 && !told && <button className="btn main" onClick={() => change(`These pieces were never drawn: ${missing.join(', ')}. Draw them now, in the same idea, and switch them on. Leave the rest as it is.`, 'Missing pieces')}>Draw the {missing.length === 1 ? 'missing piece' : `${missing.length} missing pieces`}</button>}
        {!busy && have && <>
          {done?.note && <p className="ai-note">{done.note}</p>}
          {done && done.sew.length > 0 && <><h2>To sew or buy</h2><ul className="sew">{done.sew.map((s) => <li key={s}>{s}</li>)}</ul></>}
          {ai && <><h2>Change it with words</h2>
            <form className="ask" onSubmit={(e) => { e.preventDefault(); if (words.trim()) { change(words); setWords(''); } }}><textarea aria-label="What should change" rows={2} maxLength={LIMITS.words} value={words} placeholder="Sharper knees, a copper belt, no horns" onChange={(e) => setWords(e.target.value)} />
              <button className="btn main" disabled={!words.trim()}>Change it</button>
              <div className="chipset">{TWEAKS.map(([t, w]) => <button type="button" key={t} className="btn small" onClick={() => change(w, t)}>{t}</button>)}</div></form></>}
          {versions.length > 1 && <><h2>Versions</h2><ul className="versions">{versions.map((v) => <Thumb key={v.id} v={v} on={v.id === at} />)}</ul></>}
          <h2>Take it further</h2><p className="note">{on} kinds of plate, and every shape on them can still be moved, resized or removed.</p>
          <div className="row"><button className="btn" onClick={() => go('studio-draw')}><Icon n="studio" />Edit the shapes</button><button className="btn" onClick={() => go('studio-colour')}>Colours</button><button className="btn" onClick={() => go('print')}><Icon n="print" />Price and print</button></div>
          <details className="fill" open={more} onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}><summary>Start over with another idea</summary>{more && <Prompt again onStart={() => setMore(false)} />}</details>
        </>}
        {!busy && !have && <Prompt />}
      </div>
    </section>
  );
}

function Thumb({ v, on }: { v: Version; on: boolean }) {
  const body = useApp((s) => s.body()), [src, setSrc] = useState('');
  useEffect(() => { let live = true; void picture('ai' + v.id, body, v.recipe, 200, 320).then((u) => live && setSrc(u)); return () => { live = false; }; }, [v.id]);
  return <li><button aria-pressed={on} onClick={() => pick(v)}>{src ? <img src={src} alt="" /> : <span />}<b>{v.label}</b></button></li>;
}
