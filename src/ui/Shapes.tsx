import { useMemo } from 'react';
import { makeShapes, stopMaking, toMake, useMaking } from '../sculpt/carve';
import { useFiles } from '../files';
import { useApp } from '../store';
import { Busy, Icon } from './bits';

/** Pieces of a character are drawn as their maker made them. For the printer they first need a closed shape with a wall. */
export function Shapes() {
  const recipe = useApp((s) => s.recipe), body = useApp((s) => s.body()), tick = useFiles((s) => s.tick), m = useMaking(), n = useMemo(() => toMake(recipe, body).length, [recipe, body, tick]);
  if (!n && !m.error) return null;
  return <div className="alert soft shapes"><Icon n="cube" /><div>{m.of ? <><Busy>{m.what}, {m.at} of {m.of}</Busy><progress max={m.of} value={m.at - 1} /><button className="btn small" onClick={stopMaking}>Stop after this piece</button></> : n > 0 && <><p><b>{n} {n === 1 ? 'piece has' : 'pieces have'} no print shape yet.</b> The screen shows the original model. For printing it is closed, hollowed, trimmed so you can move, opened where you could not get in, and given strap anchors. A full suit takes a few minutes, best on a computer.</p><button className="btn small main" onClick={() => void makeShapes()}>Make the print {n === 1 ? 'shape' : 'shapes'}</button></>}{m.error && !m.of && <p>{m.error}</p>}</div></div>;
}
