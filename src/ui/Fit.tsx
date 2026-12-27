import type { RefitRow } from '../engine/refit';
import { PARTS } from '../engine/parts';
import type { PartId } from '../engine/recipe';

const WORD: Record<RefitRow['verdict'], string> = { pinches: 'does not go on', tight: 'tight', fine: 'fits', loose: 'rattles' };
const p = (x: number) => { const v = Math.round((x - 1) * 100); return v === 0 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v)}%`; };
/** Width, depth and length change per piece, and what one-number scaling would have done. */
export function FitTable({ rows, by, pick, on }: { rows: RefitRow[]; by: string; pick?: (id: PartId) => void; on?: PartId | null }) {
  const bad = rows.filter((r) => r.verdict !== 'fine').length;
  return (
    <>
      <p className="note">{bad ? `${by}'s files scaled by your height would leave ${bad} of ${rows.length} pieces wrong. The last column shows the air per side you would have had.` : `Your build is close to ${by}'s, so plain scaling would nearly work too.`}</p>
      <table className="fit"><thead><tr><th scope="col">Piece</th><th scope="col">Width</th><th scope="col">Depth</th><th scope="col">Length</th><th scope="col">If only scaled</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className={on === r.id ? 'on' : ''}><th scope="row">{pick ? <button className="link" onClick={() => pick(r.id)}>{PARTS[r.id].label}</button> : PARTS[r.id].label}</th><td>{p(r.w)}</td><td>{p(r.d)}</td><td>{p(r.l)}</td><td className={`v-${r.verdict}`}>{r.naive < 0 ? '−' : ''}{Math.abs(Math.round(r.naive))} mm<small>{WORD[r.verdict]}</small></td></tr>)}</tbody></table>
    </>
  );
}
