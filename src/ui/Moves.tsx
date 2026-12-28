import { type RefObject, useEffect, useRef, useState } from 'react';
import { CLIPS } from '../engine/anim';
import type { Stage } from '../three/stage';
import { useApp } from '../store';
import { Icon, saveFile } from './bits';

/** The move menu on a 3D view: play one, put the suit on again, or save a clip to post. */
export function Moves({ stage, name, onPlay }: { stage: RefObject<Stage | null>; name: string; onPlay?: () => void }) {
  const [open, setOpen] = useState(false), [on, setOn] = useState<string | null>(null), [film, setFilm] = useState(false), last = useRef('pump'), box = useRef<HTMLDivElement>(null), say = useApp((s) => s.say);
  useEffect(() => { const s = stage.current; if (s) s.onMove = setOn; return () => { if (s) s.onMove = undefined; }; }, [open]);
  useEffect(() => { if (!open) return; const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && (e.target as HTMLElement).tagName !== 'CANVAS') setOpen(false); }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; addEventListener('pointerdown', f); addEventListener('keydown', k); return () => { removeEventListener('pointerdown', f); removeEventListener('keydown', k); }; }, [open]);
  const play = (id: string) => { onPlay?.(); if (on === id) { stage.current?.play('idle'); return; } last.current = id; const s = stage.current; if (s) { s.onMove = setOn; s.play(id); } };
  const save = async () => { setFilm(true); const r = await stage.current?.film(last.current).catch((e) => { console.error(e); return null; }); setFilm(false); if (!r) { say('This browser cannot record video'); return; } say((await saveFile(`${name} ${CLIPS.find((c) => c.id === last.current)!.name}.${r.ext}`, new Uint8Array(await r.blob.arrayBuffer()), r.blob.type)) ? 'Clip saved' : 'The clip was not saved'); };
  return (
    <div className="moves-menu" ref={box}>
      {open && <div className="moves-pop" role="menu" aria-label="Moves">
        <button role="menuitem" className="wide" onClick={() => { onPlay?.(); stage.current?.play('idle'); stage.current?.suitUp(); }}><b>Suit up</b><span>Every plate flies on</span></button>
        {CLIPS.filter((c) => c.id !== 'idle').map((c) => <button key={c.id} role="menuitem" aria-pressed={on === c.id} onClick={() => play(c.id)}><b>{c.name}</b><span>{c.about}</span></button>)}
        <button role="menuitem" className="wide film" disabled={film} onClick={() => void save()}><Icon n="camera" s={18} />{film ? 'Filming' : `Save "${CLIPS.find((c) => c.id === last.current)!.name}" as a video`}</button>
      </div>}
      <button className="moves-open" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}><Icon n="bolt" s={20} />Moves</button>
    </div>
  );
}
