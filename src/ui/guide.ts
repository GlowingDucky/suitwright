import type { Body } from '../engine/measures';
import { rigFor } from '../engine/body';
import { type CutPart, JOINTS } from '../engine/cut';
import type { Estimate } from '../engine/estimate';
import { esc } from '../engine/export';
import { shopping, sideName, straps, WEAR_ORDER } from '../engine/fasten';
import { activeParts, PARTS } from '../engine/parts';
import type { Recipe } from '../engine/recipe';
import { type PrintPlan, whose } from '../store';

export function csv(cut: CutPart[], est: Map<string, Estimate>, who: (c: string) => string) {
  const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  return [['Code', 'Piece', 'Side', 'Printed by', 'Width mm', 'Depth mm', 'Height mm', 'Grams', 'Hours'].map(q).join(','), ...cut.flatMap((c) => c.pieces.map((p) => [p.code, PARTS[p.part].label, sideName(p.side), who(p.part), ...p.size.map((x) => Math.round(x)), Math.round(est.get(p.code)?.grams ?? 0), (est.get(p.code)?.hours ?? 0).toFixed(1)].map(q).join(',')))].join('\r\n');
}

/** The printable booklet that travels in the download. */
export function guideHtml(o: { recipe: Recipe; body: Body; cut: CutPart[]; plan: PrintPlan; est: Map<string, Estimate>; image?: string; material: string }): string {
  const { recipe: r, cut, plan, est } = o, rig = rigFor(o.body), on = new Set(activeParts(r)), J = JOINTS[plan.joint];
  const how: Record<string, string> = {
    key: 'Dry-fit the two pieces, then press a bow-tie key into the pocket from the inside. If it sits right, take it out, put glue on the seam and the key, and press it back.', pin: 'Push a pin into each hole on one side, put glue on the seam and close it. Hold it with painter\u2019s tape on the outside until it sets.',
    magnet: 'Before gluing, stack two magnets and mark the faces that touch with a pen. The marks must face each other across the seam. Glue them in flush.', bolt: 'Press the heat-set inserts into the 4.1 mm holes with a soldering iron at about 220 \u00b0C. Then screw through from the other side. Hand-tight is enough.', glue: 'Tape the outside of the seam closed, turn it over and glue from the inside.',
  };
  const seams = cut.flatMap((c) => c.seams);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(r.name)} build guide</title><style>
body{font:16px/1.5 system-ui,sans-serif;color:#10302c;max-width:800px;margin:0 auto;padding:32px 20px}h1{font-size:40px;line-height:1.05;margin:0 0 8px}h2{font-size:24px;margin:40px 0 8px;break-after:avoid}img{width:100%;max-height:620px;object-fit:contain;background:#12564f}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:6px 8px 6px 0;border-bottom:1px solid #d3dfd9;vertical-align:top}.t{background:#f4d35e;padding:1px 8px;font-weight:700;white-space:nowrap}li{margin:6px 0}tr{break-inside:avoid}@media print{body{padding:0}}</style>
<h1>${esc(r.name)}</h1><p>Fitted to ${esc(whose(o.body))}, ${Math.round(o.body.m.height / 10)} cm. ${cut.reduce((a, c) => a + c.pieces.length, 0)} pieces, walls ${r.wall} mm, padding ${r.pad} mm, ${esc(o.material)}, joined with ${J.label.toLowerCase()}.</p>${o.image ? `<img src="${o.image}" alt="The finished suit">` : ''}
<h2>Before you print everything</h2><ol><li>Print one forearm first and wear it for ten minutes with your undersuit on. Too tight or loose? Change the padding in the studio, not the scale in your slicer. Scaling in the slicer also scales the joints.</li><li>Print at 100%. Each file already lies the way it should. Slicer: ${plan.set.walls} walls, ${Math.round(plan.set.infill * 100)}% infill, ${plan.set.layer} mm layers, tree supports, 5 mm brim.</li></ol>
<h2>Shopping list</h2><table>${shopping(rig, r, cut, plan.joint).map((s) => `<tr><th>${esc(s.name)}</th><td>${esc(s.qty)}</td><td>${esc(s.why)}</td></tr>`).join('')}</table>
<h2>Pieces</h2><p>${plan.label ? 'The code is engraved on the inside of each piece. ' : ''}Tick them off as they come off the bed.</p><table><tr><th>Code</th><th>Piece</th><th>On the bed</th><th>Weight</th><th>Time</th><th>Done</th></tr>${cut.flatMap((c) => c.pieces.map((p) => { const e = est.get(p.code); return `<tr><td><span class="t">${p.code}</span></td><td>${PARTS[p.part].label} ${sideName(p.side)}</td><td>${p.size.map((x) => Math.round(x)).join(' \u00d7 ')} mm</td><td>${e ? Math.round(e.grams) : ''} g</td><td>${e ? e.hours.toFixed(1) : ''} h</td><td>\u2610</td></tr>`; })).join('')}</table>
${seams.length ? `<h2>Join the plates</h2><p>${how[plan.joint]}</p><table><tr><th>Seam</th><th>Joints</th></tr>${seams.map((s) => `<tr><td><span class="t">${s.a}</span> to <span class="t">${s.b}</span></td><td>${s.joints}</td></tr>`).join('')}</table>` : ''}
<h2>Smooth and paint</h2><ol><li>Fill the seams, then sand at 120 and 220 grit. Sand wet to keep the dust down, and wear a mask.</li><li>Two coats of filler primer, sanding at 220 in between.</li><li>Colours: plates ${r.colors.primary}, panels ${r.colors.secondary}, edges ${r.colors.trim}, lights ${r.colors.glow}. Mask along the relief edges.</li>${r.wear > 0.05 ? `<li>Wear and tear (${Math.round(r.wear * 100)}%): dab silver acrylic on the raised edges with a torn piece of sponge, almost dry${r.wear > 0.35 ? ', and drag a few scratches with a fine brush' : ''}. Then brush thinned dark brown paint into the corners and wipe it off the flat areas before it dries.</li>` : ''}<li>Clear coat outdoors or with a respirator. Let it cure for two days before you wear it.</li></ol>
<h2>Straps</h2><table><tr><th>Piece</th><th>How many</th><th>Width</th><th>Cut to</th></tr>${straps(rig, r).map((s) => `<tr><td>${PARTS[s.id].label}: ${esc(s.what)}</td><td>${s.pieces * s.perPiece}</td><td>${s.width} mm</td><td>${s.length} mm</td></tr>`).join('')}</table>
<h2>Put it on in this order</h2><ol>${WEAR_ORDER.filter((p) => on.has(p) && p !== 'visor' && p !== 'crest').map((p) => `<li><b>${PARTS[p].label}.</b> ${esc(PARTS[p].worn)}</li>`).join('')}</ol>
<h2>On the day</h2><p>Take a repair bag: thick CA glue, two spare buckles, webbing, tape, paint for chips. Drink more than you think. Do not leave PLA in a hot car. A helmet limits what you see and hear, so walk with a friend. This is a costume and gives no protection.</p></html>`;
}
